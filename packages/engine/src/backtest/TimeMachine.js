/**
 * Intraday Time Machine Engine (Ported & Extended from day-trader-skill/trader-timemachine)
 * Pure, I/O-free, deterministic (seeded Mulberry32 PRNG).
 *
 * Replays the remainder of a trading session N times (default 10,000) by bootstrapping
 * intraday bar return ratios (open, high, low, close) / prevClose from historical sessions,
 * using conservative stop-first ordering inside every simulated bar.
 */

function createSeededRng(seed = 19) {
  let a = seed >>> 0;
  return function nextFloat() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pctSorted(arr, q) {
  if (!arr || arr.length === 0) return 0;
  const idx = Math.min(arr.length - 1, Math.max(0, Math.floor(q * arr.length)));
  return arr[idx];
}

export class TimeMachine {
  /**
   * Builds normalized bar ratio pools from historical candles.
   * Segments bars by UTC/NY day if multi-day intraday data is passed, or synthetic chunks for 24/7 assets.
   * @param {Array<object>} bars Oldest-first historical bars (e.g. 5m bars)
   * @param {{ sessionBars?: number }} [opts]
   */
  static buildReturnPool(bars, opts = {}) {
    const sessionBars = opts.sessionBars || 78; // 78 * 5m = 6.5h session
    if (!Array.isArray(bars) || bars.length < 30) {
      throw new Error('Insufficient historical bars for Time Machine pool (min 30 bars required)');
    }

    // Group into fixed sessions/chunks of at least 20 bars
    const daysMap = new Map();
    for (const b of bars) {
      const dateKey = new Date(b.timestamp).toISOString().split('T')[0];
      if (!daysMap.has(dateKey)) daysMap.set(dateKey, []);
      daysMap.get(dateKey).push(b);
    }

    let sessions = Array.from(daysMap.entries())
      .map(([date, list]) => ({ date, bars: list.sort((a, b) => a.timestamp - b.timestamp) }))
      .filter(s => s.bars.length >= 20);

    // Fallback chunking if a single session has hundreds of continuous bars
    if (sessions.length < 3) {
      sessions = [];
      const chunkLen = Math.min(sessionBars, Math.max(24, Math.floor(bars.length / 8)));
      for (let i = 0; i + chunkLen <= bars.length; i += chunkLen) {
        sessions.push({
          date: `chunk-${sessions.length + 1}`,
          bars: bars.slice(i, i + chunkLen)
        });
      }
    }

    const maxSlot = Math.max(...sessions.map(s => s.bars.length));
    const pool = Array.from({ length: maxSlot }, () => []);

    for (const sess of sessions) {
      for (let i = 1; i < sess.bars.length; i++) {
        const pc = sess.bars[i - 1].close;
        if (!pc || pc <= 0) continue;
        pool[i].push({
          o: sess.bars[i].open / pc,
          h: sess.bars[i].high / pc,
          l: sess.bars[i].low / pc,
          c: sess.bars[i].close / pc
        });
      }
    }

    // Backfill sparse slots from neighbor slots so every slot is sampleable
    const allSamples = pool.flat();
    for (let i = 0; i < pool.length; i++) {
      if (pool[i].length === 0) {
        pool[i] = allSamples;
      }
    }

    return {
      sessionsCount: sessions.length,
      slotCount: maxSlot,
      pool,
      sessions
    };
  }

  /**
   * Computes verdict text comparing target share of resolved trades vs break-even threshold 1 / (1 + R).
   */
  static computeVerdict(pTarget, pStop, pNeither, targetR, avgR) {
    if (pTarget + pStop <= 0) {
      return {
        headline: 'No replay reached target or stop before cutoff — closing distribution dominates.',
        edgeStatus: 'NEUTRAL',
        breakEvenShare: Number((1 / (1 + targetR)).toFixed(4)),
        targetShareOfResolved: 0,
        gapPctPoints: 0
      };
    }

    const share = pTarget / (pTarget + pStop);
    const even = 1 / (1 + targetR);
    const gap = share - even; // > 0 favorable, < 0 unfavorable
    const absGap = Math.abs(gap);

    let headline = '';
    let edgeStatus = 'NEUTRAL';

    if (absGap < 0.05) {
      headline = Math.abs(targetR - 1.0) < 0.05
        ? 'Close to a coin flip against break-even threshold.'
        : 'Close to statistical break-even expectancy.';
      edgeStatus = 'COIN_FLIP';
    } else if (absGap < 0.15) {
      headline = gap > 0
        ? `Leans toward the target (+${(gap * 100).toFixed(1)} pts above break-even).`
        : `Leans toward the stop (${(gap * 100).toFixed(1)} pts below break-even).`;
      edgeStatus = gap > 0 ? 'POSITIVE_LEAN' : 'NEGATIVE_LEAN';
    } else {
      headline = gap > 0
        ? `Strongly toward the target (+${(gap * 100).toFixed(1)} pts above break-even).`
        : `Strongly toward the stop (${(gap * 100).toFixed(1)} pts below break-even).`;
      edgeStatus = gap > 0 ? 'STRONG_EDGE' : 'UNFAVORABLE';
    }

    return {
      headline,
      edgeStatus,
      breakEvenShare: Number(even.toFixed(4)),
      targetShareOfResolved: Number(share.toFixed(4)),
      gapPctPoints: Number((gap * 100).toFixed(1)),
      highNeitherWarning: pNeither > 0.4,
      avgRMismatch: (gap > 0 && avgR < 0) || (gap < 0 && avgR > 0)
    };
  }

  /**
   * Executes N (default 10,000) bootstrapped forward session paths + optional historical ORB replay.
   * @param {{
   *   bars: Array<object>,
   *   entry: number,
   *   stop: number,
   *   target: number,
   *   side?: 'buy' | 'sell',
   *   replays?: number,
   *   barsRemaining?: number,
   *   window?: number,
   *   seed?: number,
   *   precision?: number
   * }} params
   */
  static run({
    bars,
    entry,
    stop,
    target,
    side = 'buy',
    replays = 10000,
    barsRemaining = 36,
    window = 2,
    seed = 19,
    precision = 2
  }) {
    if (!(entry > 0 && stop > 0 && target > 0)) {
      throw new Error('Time Machine requires positive entry, stop, and target prices');
    }
    const isLong = side.toLowerCase() === 'buy' || side.toUpperCase() === 'BULLISH';
    if (isLong && !(stop < entry && entry < target)) {
      throw new Error('Long trade requires stop < entry < target');
    }
    if (!isLong && !(target < entry && entry < stop)) {
      throw new Error('Short trade requires target < entry < stop');
    }

    const { sessionsCount, slotCount, pool, sessions } = this.buildReturnPool(bars);
    const steps = Math.min(Math.max(4, barsRemaining), Math.max(8, slotCount - 2));
    const startSlot = Math.max(1, slotCount - steps - 1);

    const risk = isLong ? (entry - stop) : (stop - entry);
    const targetR = Number((((isLong ? (target - entry) : (entry - target))) / risk).toFixed(2));

    const rng = createSeededRng(seed);
    const samplePathsCount = 40;
    const bandPathsCount = Math.min(replays, 2000);

    let targetHits = 0;
    let stopHits = 0;
    let neitherHits = 0;
    let greenCount = 0;
    let totalR = 0;

    const finalCloses = new Float64Array(replays);
    const samplePaths = [];
    const bandPaths = [];

    for (let n = 0; n < replays; n++) {
      let p = entry;
      let outcome = null;
      const keepSample = n < samplePathsCount;
      const keepBand = n < bandPathsCount;
      const path = (keepSample || keepBand) ? [Number(p.toFixed(precision))] : null;

      for (let s = 1; s <= steps; s++) {
        const nominalSlot = Math.min(slotCount - 1, Math.max(1, startSlot + s));
        const jitter = window > 0 ? Math.floor(rng() * (2 * window + 1)) - window : 0;
        const chosenSlot = Math.min(slotCount - 1, Math.max(1, nominalSlot + jitter));
        const slotPool = pool[chosenSlot];
        const barRatio = slotPool[Math.floor(rng() * slotPool.length)];

        const hi = p * barRatio.h;
        const lo = p * barRatio.l;
        const cl = p * barRatio.c;

        if (outcome === null) {
          if (isLong) {
            // Stop checked BEFORE target (conservative assumption on ambiguous intrabar)
            if (lo <= stop) outcome = 'stop';
            else if (hi >= target) outcome = 'target';
          } else {
            if (hi >= stop) outcome = 'stop';
            else if (lo <= target) outcome = 'target';
          }
        }

        p = cl;
        if (path) path.push(Number(p.toFixed(precision)));
      }

      if (outcome === 'target') {
        targetHits++;
        greenCount++;
        totalR += targetR;
      } else if (outcome === 'stop') {
        stopHits++;
        totalR -= 1.0;
      } else {
        neitherHits++;
        const isGreenClose = isLong ? (p > entry) : (p < entry);
        if (isGreenClose) greenCount++;
        const closeR = (isLong ? (p - entry) : (entry - p)) / risk;
        totalR += closeR;
      }

      finalCloses[n] = p;
      if (keepSample) samplePaths.push(path);
      if (keepBand) bandPaths.push(path);
    }

    const sortedCloses = Array.from(finalCloses).sort((a, b) => a - b);
    const p5Close = Number(pctSorted(sortedCloses, 0.05).toFixed(precision));
    const medianClose = Number(pctSorted(sortedCloses, 0.50).toFixed(precision));
    const p95Close = Number(pctSorted(sortedCloses, 0.95).toFixed(precision));

    // Fan chart quantile bands across each forward bar step (5%, 25%, 50%, 75%, 95%)
    const bands = [];
    for (let stepIdx = 0; stepIdx <= steps; stepIdx++) {
      const col = bandPaths.map(bp => bp[stepIdx]).sort((a, b) => a - b);
      bands.push({
        barOffset: stepIdx,
        p5: Number(pctSorted(col, 0.05).toFixed(precision)),
        p25: Number(pctSorted(col, 0.25).toFixed(precision)),
        p50: Number(pctSorted(col, 0.50).toFixed(precision)),
        p75: Number(pctSorted(col, 0.75).toFixed(precision)),
        p95: Number(pctSorted(col, 0.95).toFixed(precision))
      });
    }

    // 20-bin histogram between 1st and 99th percentile
    const hLo = pctSorted(sortedCloses, 0.01);
    const hHi = pctSorted(sortedCloses, 0.99);
    const binCount = 20;
    const binWidth = (hHi - hLo) / binCount || 1;
    const bins = Array.from({ length: binCount }, (_, idx) => ({
      from: Number((hLo + idx * binWidth).toFixed(precision)),
      to: Number((hLo + (idx + 1) * binWidth).toFixed(precision)),
      count: 0
    }));

    for (const val of sortedCloses) {
      const idx = Math.floor((val - hLo) / binWidth);
      if (idx >= 0 && idx < binCount) bins[idx].count++;
    }

    const pTarget = Number((targetHits / replays).toFixed(4));
    const pStop = Number((stopHits / replays).toFixed(4));
    const pNeither = Number((neitherHits / replays).toFixed(4));
    const pGreen = Number((greenCount / replays).toFixed(4));
    const avgR = Number((totalR / replays).toFixed(3));

    const verdict = this.computeVerdict(pTarget, pStop, pNeither, targetR, avgR);

    // Past-session empirical ORB check across stored sessions
    const historicalReplay = this.replayPastSessionsORB(sessions, { targetR, isLong, precision });

    return {
      meta: {
        replays,
        seed,
        barsForward: steps,
        sessionsInPool: sessionsCount,
        side: isLong ? 'buy' : 'sell',
        entry: Number(entry.toFixed(precision)),
        stop: Number(stop.toFixed(precision)),
        target: Number(target.toFixed(precision)),
        targetR
      },
      probabilities: {
        targetFirst: pTarget,
        stopFirst: pStop,
        neitherAtCutoff: pNeither,
        finishedGreen: pGreen
      },
      outcomes: {
        avgR,
        p5Close,
        medianClose,
        p95Close
      },
      verdict,
      bands,
      samplePaths: samplePaths.slice(0, 15),
      histogram: bins,
      historicalReplay,
      disclaimer: 'Bootstrapped from recent session return ratios — reality check only, not predictive certainty.'
    };
  }

  /**
   * Re-runs an opening-range breakout rule across historical sessions in memory.
   */
  static replayPastSessionsORB(sessions, { orBars = 3, targetR = 1.5, isLong = true, precision = 2 } = {}) {
    const trades = [];
    for (const sess of sessions) {
      if (sess.bars.length <= orBars + 2) continue;
      const orSlice = sess.bars.slice(0, orBars);
      const orHigh = Math.max(...orSlice.map(b => b.high));
      const orLow = Math.min(...orSlice.map(b => b.low));
      const orMid = (orHigh + orLow) / 2;

      const triggerIdx = sess.bars.findIndex((b, idx) => idx >= orBars && (isLong ? b.close > orHigh : b.close < orLow));
      if (triggerIdx === -1) continue;

      const entry = sess.bars[triggerIdx].close;
      const stop = isLong ? orMid : orMid;
      const risk = isLong ? (entry - stop) : (stop - entry);
      if (risk <= 0) continue;

      const target = isLong ? entry + targetR * risk : entry - targetR * risk;
      let outcome = 'close';

      for (let i = triggerIdx + 1; i < sess.bars.length; i++) {
        const b = sess.bars[i];
        if (isLong) {
          if (b.low <= stop) { outcome = 'stop'; break; }
          if (b.high >= target) { outcome = 'target'; break; }
        } else {
          if (b.high >= stop) { outcome = 'stop'; break; }
          if (b.low <= target) { outcome = 'target'; break; }
        }
      }

      const lastClose = sess.bars[sess.bars.length - 1].close;
      const rVal = outcome === 'target' ? targetR : outcome === 'stop' ? -1.0 : ((isLong ? lastClose - entry : entry - lastClose) / risk);

      trades.push({
        date: sess.date,
        entry: Number(entry.toFixed(precision)),
        stop: Number(stop.toFixed(precision)),
        target: Number(target.toFixed(precision)),
        outcome,
        rMultiple: Number(rVal.toFixed(2))
      });
    }

    const targets = trades.filter(t => t.outcome === 'target').length;
    const stops = trades.filter(t => t.outcome === 'stop').length;
    const avgHistR = trades.length > 0 ? Number((trades.reduce((s, t) => s + t.rMultiple, 0) / trades.length).toFixed(3)) : 0;

    return {
      sessionsEvaluated: sessions.length,
      triggeredCount: trades.length,
      targetHits: targets,
      stopHits: stops,
      unfinishedCount: trades.length - targets - stops,
      avgR: avgHistR,
      recentTrades: trades.slice(-10)
    };
  }
}
