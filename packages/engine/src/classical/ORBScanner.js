/**
 * Classical Day-Trader Scanner & Exit Planner (Ported from day-trader-skill)
 * Pure point-in-time analysis for:
 * - Opening Range Breakout (ORB): strict completed candle close beyond OR High/Low + volume confirmation
 * - Daily Setups: 20d breakout, Bull Flag, MA20 Reclaim, RSI(14) Oversold & Bounce
 * - Exit Plan Builder: or-mid, or-low, atr:K, pct:X, structural levels + R-multiple targets
 */

import { calculateSMA } from '../indicators/SMA.js';
import { calculateRSI } from '../indicators/RSI.js';
import { calculateATR } from '../indicators/ATR.js';

export const ORBScanner = {
  /**
   * Computes Opening Range Breakout status for an intraday candle series.
   * For US equities: Opening range = first N minutes after 09:30 NY.
   * For 24/7 assets (Crypto/FX): Rolling session open or first N bars of current UTC/NY day.
   *
   * @param {Array<object>} bars Closed/forming bars oldest first
   * @param {{ orBars?: number, minVolumeX?: number, side?: 'both'|'buy'|'sell' }} [opts]
   */
  analyzeORB(bars, opts = {}) {
    const orBars = opts.orBars || 3; // e.g., first 3 x 5m bars = 15m opening range
    const minVolumeX = opts.minVolumeX || 0;

    if (!Array.isArray(bars) || bars.length < orBars + 2) {
      return {
        status: 'INSUFFICIENT_DATA',
        orHigh: null,
        orLow: null,
        orMid: null,
        triggered: false,
        direction: 'neutral'
      };
    }

    // Group latest day/session bars (up to last 78 bars or current UTC date)
    const lastBar = bars[bars.length - 1];
    const latestDate = new Date(lastBar.timestamp).toISOString().split('T')[0];
    let sessionBars = bars.filter(b => new Date(b.timestamp).toISOString().split('T')[0] === latestDate);

    // If current UTC day just rolled over with fewer than orBars+2 bars, use prior rolling session window of 30 bars
    if (sessionBars.length < orBars + 2) {
      sessionBars = bars.slice(-Math.min(bars.length, 48));
    }

    const orSlice = sessionBars.slice(0, orBars);
    const orHigh = Math.max(...orSlice.map(b => b.high));
    const orLow = Math.min(...orSlice.map(b => b.low));
    const orMid = (orHigh + orLow) / 2;
    const orAvgVol = orSlice.reduce((s, b) => s + (b.volume || 0), 0) / orBars;

    // Look only at completed bars after the opening range
    const closedAfterOR = sessionBars.slice(orBars).filter(b => b.state !== 'FORMING');

    let triggerBar = null;
    let direction = 'neutral';
    let volumeRatio = 0;

    for (const b of closedAfterOR) {
      const volX = orAvgVol > 0 ? (b.volume || 0) / orAvgVol : 1;
      if (b.close > orHigh && volX >= minVolumeX) {
        triggerBar = b;
        direction = 'bull';
        volumeRatio = Number(volX.toFixed(2));
        break;
      }
      if (b.close < orLow && volX >= minVolumeX) {
        triggerBar = b;
        direction = 'bear';
        volumeRatio = Number(volX.toFixed(2));
        break;
      }
    }

    const pctFromORHigh = ((lastBar.close - orHigh) / orHigh) * 100;
    const pctFromORLow = ((lastBar.close - orLow) / orLow) * 100;

    return {
      status: triggerBar ? 'TRIGGERED' : 'WAITING',
      triggered: Boolean(triggerBar),
      direction,
      orBars,
      orHigh: Number(orHigh.toFixed(6)),
      orLow: Number(orLow.toFixed(6)),
      orMid: Number(orMid.toFixed(6)),
      orRangePct: Number((((orHigh - orLow) / orMid) * 100).toFixed(2)),
      triggerPrice: triggerBar ? triggerBar.close : null,
      triggerTime: triggerBar ? triggerBar.closeTime || triggerBar.timestamp : null,
      volumeRatio,
      pctFromORHigh: Number(pctFromORHigh.toFixed(2)),
      pctFromORLow: Number(pctFromORLow.toFixed(2))
    };
  },

  /**
   * Scans completed bars for daily/swing setups (from day-trader-skill/trader-scanner):
   * - breakout_20d: Close above highest close of previous 20 bars
   * - bull_flag: Prior 10-bar advance >= 10% followed by tight <= 5% consolidation in last 5 bars
   * - reclaim_ma20: Previous close <= SMA(20), current close > SMA(20)
   * - oversold: RSI(14) < 30
   * - oversold_bounce: Previous RSI(14) < 30 and current bar closed higher
   */
  scanSetups(bars) {
    if (!Array.isArray(bars) || bars.length < 25) return [];

    // Use only closed bars (exclude trailing FORMING bar)
    const closed = bars.filter(b => b.state !== 'FORMING');
    if (closed.length < 22) return [];

    const closes = closed.map(b => b.close);
    const sma20 = calculateSMA(closes, 20);
    const rsi14 = calculateRSI(closes, 14);
    const lastIdx = closed.length - 1;
    const prevIdx = lastIdx - 1;

    const lastClose = closes[lastIdx];
    const prevClose = closes[prevIdx];
    const setups = [];

    // 1. 20-bar Closing High Breakout
    if (closed.length >= 21) {
      const prior20Max = Math.max(...closes.slice(lastIdx - 20, lastIdx));
      if (lastClose > prior20Max) {
        const breakoutPct = ((lastClose - prior20Max) / prior20Max) * 100;
        setups.push({
          id: 'breakout_20d',
          label: '20-Period Closing Breakout',
          direction: 'bull',
          strength: Math.min(1.0, 0.65 + breakoutPct * 0.05),
          detail: `Close ${lastClose.toFixed(2)} cleared prior 20-bar high ${prior20Max.toFixed(2)} (+${breakoutPct.toFixed(2)}%)`
        });
      }
    }

    // 2. Bull Flag
    if (closed.length >= 15) {
      const flagpoleSlice = closes.slice(lastIdx - 15, lastIdx - 5);
      const poleLow = Math.min(...flagpoleSlice);
      const poleHigh = Math.max(...flagpoleSlice);
      const poleAdvancePct = poleLow > 0 ? ((poleHigh - poleLow) / poleLow) * 100 : 0;

      const flagSlice = closes.slice(lastIdx - 5, lastIdx + 1);
      const flagLow = Math.min(...flagSlice);
      const flagHigh = Math.max(...flagSlice);
      const flagRangePct = flagLow > 0 ? ((flagHigh - flagLow) / flagLow) * 100 : 100;

      if (poleAdvancePct >= 6.0 && flagRangePct <= 5.0) {
        setups.push({
          id: 'bull_flag',
          label: 'Bull Flag Consolidation',
          direction: 'bull',
          strength: 0.78,
          detail: `Prior advance +${poleAdvancePct.toFixed(1)}% holding tight ${flagRangePct.toFixed(1)}% flag range`
        });
      }
    }

    // 3. Reclaim MA20 / Reject MA20
    const maNow = sma20[lastIdx];
    const maPrev = sma20[prevIdx];
    if (maNow !== null && maPrev !== null) {
      if (prevClose <= maPrev && lastClose > maNow) {
        setups.push({
          id: 'reclaim_ma20',
          label: 'Reclaimed 20-Period SMA',
          direction: 'bull',
          strength: 0.7,
          detail: `Closed above SMA(20) at ${maNow.toFixed(2)}`
        });
      } else if (prevClose >= maPrev && lastClose < maNow) {
        setups.push({
          id: 'lost_ma20',
          label: 'Lost 20-Period SMA',
          direction: 'bear',
          strength: 0.68,
          detail: `Closed below SMA(20) at ${maNow.toFixed(2)}`
        });
      }
    }

    // 4. RSI(14) Oversold / Oversold Bounce / Overbought Rejection
    const rsiNow = rsi14[lastIdx];
    const rsiPrev = rsi14[prevIdx];
    if (rsiNow !== null) {
      if (rsiNow < 30) {
        setups.push({
          id: 'oversold',
          label: `RSI Oversold (${rsiNow.toFixed(1)})`,
          direction: 'bull',
          strength: 0.65,
          detail: `RSI(14) compressed below 30 (${rsiNow.toFixed(1)})`
        });
      } else if (rsiPrev !== null && rsiPrev < 30 && lastClose > prevClose) {
        setups.push({
          id: 'oversold_bounce',
          label: 'Oversold Bounce Recovery',
          direction: 'bull',
          strength: 0.76,
          detail: `Rebounded from RSI ${rsiPrev.toFixed(1)} to ${rsiNow.toFixed(1)}`
        });
      } else if (rsiNow > 75) {
        setups.push({
          id: 'overbought',
          label: `RSI Stretched (${rsiNow.toFixed(1)})`,
          direction: 'bear',
          strength: 0.62,
          detail: `RSI(14) overextended above 75 (${rsiNow.toFixed(1)})`
        });
      }
    }

    return setups;
  },

  /**
   * Computes precision Exit Plan (stop, target, risk distance, RRR) before entry.
   * Mirrors trader-exit/exit.py: rejects noise stops (< 0.05% of price).
   */
  buildExitPlan({
    entry,
    direction = 'bull',
    stopRule = 'atr:1.5',
    targetR = 2.0,
    atr = null,
    orHigh = null,
    orLow = null,
    structuralStop = null,
    precision = 2
  }) {
    if (!entry || entry <= 0) return { valid: false, reason: 'Invalid entry price' };
    const isLong = direction === 'bull' || direction === 'buy';

    let rawStop = null;
    let stopSource = stopRule;

    if (stopRule === 'or_mid' && orHigh != null && orLow != null) {
      rawStop = (orHigh + orLow) / 2;
    } else if (stopRule === 'or_low' && orLow != null && isLong) {
      rawStop = orLow;
    } else if (stopRule === 'or_high' && orHigh != null && !isLong) {
      rawStop = orHigh;
    } else if (stopRule === 'structure' && structuralStop != null) {
      rawStop = structuralStop;
    } else if (stopRule.startsWith('price:')) {
      rawStop = parseFloat(stopRule.split(':')[1]);
    } else if (stopRule.startsWith('atr:') && atr > 0) {
      const k = parseFloat(stopRule.split(':')[1]) || 1.5;
      rawStop = isLong ? (entry - k * atr) : (entry + k * atr);
    } else if (stopRule.startsWith('pct:')) {
      const pct = parseFloat(stopRule.split(':')[1]) || 1.0;
      rawStop = isLong ? entry * (1 - pct / 100) : entry * (1 + pct / 100);
    } else if (atr > 0) {
      rawStop = isLong ? (entry - 1.5 * atr) : (entry + 1.5 * atr);
      stopSource = 'atr:1.5';
    } else {
      rawStop = isLong ? entry * 0.99 : entry * 1.01;
      stopSource = 'pct:1.0';
    }

    // Round conservatively away from entry
    const factor = Math.pow(10, precision);
    const stopLoss = isLong
      ? Math.floor(rawStop * factor) / factor
      : Math.ceil(rawStop * factor) / factor;

    const riskPerUnit = isLong ? (entry - stopLoss) : (stopLoss - entry);
    if (riskPerUnit <= 0) {
      return { valid: false, reason: 'Stop placed on wrong side of entry' };
    }

    const riskPct = (riskPerUnit / entry) * 100;
    if (riskPct < 0.05) {
      return { valid: false, reason: `Risk ${riskPct.toFixed(3)}% is under 0.05% spread noise floor` };
    }

    const target1 = Number((isLong ? (entry + 1.0 * riskPerUnit) : (entry - 1.0 * riskPerUnit)).toFixed(precision));
    const takeProfit = Number((isLong ? (entry + targetR * riskPerUnit) : (entry - targetR * riskPerUnit)).toFixed(precision));
    const target3 = Number((isLong ? (entry + 3.0 * riskPerUnit) : (entry - 3.0 * riskPerUnit)).toFixed(precision));

    return {
      valid: true,
      side: isLong ? 'BUY' : 'SELL',
      entry: Number(entry.toFixed(precision)),
      stopLoss,
      stopSource,
      riskPerUnit: Number(riskPerUnit.toFixed(precision)),
      riskPct: Number(riskPct.toFixed(2)),
      takeProfit,
      targets: { t1_1R: target1, t2_main: takeProfit, t3_3R: target3 },
      targetR
    };
  }
};
