/**
 * Macro Intelligence & Intermarket Service
 * Fetches REAL public macroeconomic series from St. Louis Fed (FRED CSV / API),
 * CFTC Commitments of Traders (publicreporting.cftc.gov), and Yahoo Finance daily Gold/Silver (GC=F / SI=F)
 * for genuine date-aligned rolling correlations and macro regime classification.
 */

function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const prob = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - prob : prob;
}

const FRED_SERIES_IDS = ['DFII10', 'DGS10', 'T10YIE', 'DTWEXBGS', 'DFF', 'WALCL'];

export class MacroService {
  constructor(apiKey = process.env.FRED_API_KEY || null) {
    this.apiKey = apiKey;
    const strictZeroMock = process.env.NODE_ENV === 'production' || process.env.ZERO_MOCK_MODE === 'true';
    this.series = strictZeroMock
      ? { DFII10: [], DGS10: [], T10YIE: [], DTWEXBGS: [], DFF: [], WALCL: [] }
      : this._initializeOfflineSeedData();
    const initialTag = strictZeroMock ? 'UNSYNCED' : 'BOOTSTRAP';
    this.seriesSource = {
      DFII10: initialTag,
      DGS10: initialTag,
      T10YIE: initialTag,
      DTWEXBGS: initialTag,
      DFF: initialTag,
      WALCL: initialTag
    };
    this.goldDaily = [];   // [{ date, close }]
    this.silverDaily = []; // [{ date, close }]
    this.cotData = strictZeroMock ? {} : this._initializeCotFallback();
    this.fearAndGreed = null;
    this.lastLiveRefresh = 0;
  }

  _initializeOfflineSeedData() {
    const series = { DFII10: [], DGS10: [], T10YIE: [], DTWEXBGS: [], DFF: [], WALCL: [] };
    const days = 180;
    const now = 1775606400000;
    const dayMs = 86400000;

    for (let i = days; i >= 0; i--) {
      const timestamp = now - (i * dayMs);
      const dateStr = new Date(timestamp).toISOString().split('T')[0];
      const ry = Number((1.85 + Math.sin(i * 0.1) * 0.25).toFixed(3));
      const ny = Number((4.15 + Math.sin(i * 0.1) * 0.20).toFixed(3));
      const be = Number((ny - ry).toFixed(3));
      const dx = Number((104.2 + Math.cos(i * 0.08) * 1.8).toFixed(2));
      series.DFII10.push({ date: dateStr, timestamp, value: ry, knownAt: timestamp + 57600000 });
      series.DGS10.push({ date: dateStr, timestamp, value: ny, knownAt: timestamp + 57600000 });
      series.T10YIE.push({ date: dateStr, timestamp, value: be, knownAt: timestamp + 57600000 });
      series.DTWEXBGS.push({ date: dateStr, timestamp, value: dx, knownAt: timestamp + 57600000 });
      series.DFF.push({ date: dateStr, timestamp, value: 4.5, knownAt: timestamp + 57600000 });
      series.WALCL.push({ date: dateStr, timestamp, value: 6800000 - i * 1200, knownAt: timestamp + 57600000 });
    }
    return series;
  }

  _initializeCotFallback() {
    return {
      '088691': {
        market: 'Gold COMEX',
        code: '088691',
        source: 'CFTC_BOOTSTRAP',
        isLive: false,
        reportDate: 'N/A',
        publishTimestamp: 0,
        managedMoney: { long: 0, short: 0, net: 1, netChangeWow: 0, percentile52W: 50 },
        commercial: { long: 0, short: 0, net: 0, netChangeWow: 0 },
        openInterest: 0,
        sentimentLabel: 'AWAITING_CFTC_SYNC'
      }
    };
  }

  /**
   * Refreshes all live public FRED macro series, CFTC Gold COT, and Yahoo daily Gold/Silver bars.
   */
  async refreshLiveData(yahooProvider = null) {
    const tasks = [];

    for (const id of FRED_SERIES_IDS) {
      tasks.push(this._fetchFredSeries(id));
    }
    tasks.push(this._fetchLiveCftcCot('088691'));
    tasks.push(this._fetchFearAndGreed());

    let goldUpdated = false;
    let silverUpdated = false;
    if (yahooProvider) {
      tasks.push((async () => {
        const [gBars, sBars] = await Promise.all([
          yahooProvider.getHistoricalCandles({ symbol: 'XAUUSD', timeframe: '1D', limit: 250 }),
          yahooProvider.getHistoricalCandles({ symbol: 'XAGUSD', timeframe: '1D', limit: 250 })
        ]);
        if (gBars.length > 20) {
          goldUpdated = true;
          this.goldDaily = gBars.map(b => ({
            date: new Date(b.timestamp).toISOString().slice(0, 10),
            timestamp: b.timestamp,
            close: b.close
          }));
        }
        if (sBars.length > 20) {
          silverUpdated = true;
          this.silverDaily = sBars.map(b => ({
            date: new Date(b.timestamp).toISOString().slice(0, 10),
            timestamp: b.timestamp,
            close: b.close
          }));
        }
      })());
    }

    const beforeFredLive = FRED_SERIES_IDS.filter(id => this.seriesSource[id] !== 'BOOTSTRAP' && this.seriesSource[id] !== 'UNSYNCED').length;
    const prevCotTs = this.cotData['088691']?.publishTimestamp || 0;
    await Promise.allSettled(tasks);
    const afterFredLive = FRED_SERIES_IDS.filter(id => this.seriesSource[id] !== 'BOOTSTRAP' && this.seriesSource[id] !== 'UNSYNCED').length;
    const afterCotTs = this.cotData['088691']?.publishTimestamp || 0;
    if (goldUpdated || silverUpdated || afterFredLive > beforeFredLive || afterCotTs > prevCotTs || this.fearAndGreed?.source === 'ALTERNATIVE_ME_LIVE') {
      this.lastLiveRefresh = Date.now();
    }
    return {
      lastLiveRefresh: this.lastLiveRefresh,
      sources: this.seriesSource,
      cotLive: Boolean(this.cotData['088691']?.isLive),
      goldDailyBars: this.goldDaily.length,
      silverDailyBars: this.silverDaily.length
    };
  }

  async _fetchFredSeries(seriesId) {
    try {
      // Public St. Louis Fed FRED CSV works with zero key; if FRED_API_KEY exists we can also fetch official JSON
      if (this.apiKey) {
        const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}&api_key=${this.apiKey}&file_type=json&sort_order=desc&limit=300`;
        const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
        if (res.ok) {
          const json = await res.json();
          const parsed = (json.observations || [])
            .filter(o => o.value !== '.' && Number.isFinite(Number(o.value)))
            .map(o => {
              const ts = Date.parse(`${o.date}T16:00:00Z`);
              return { date: o.date, timestamp: ts, value: Number(o.value), knownAt: ts };
            })
            .reverse();
          if (parsed.length > 30) {
            this.series[seriesId] = parsed;
            this.seriesSource[seriesId] = 'FRED_API_LIVE';
            return;
          }
        }
      }

      const csvUrl = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}`;
      const res = await fetch(csvUrl, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const text = await res.text();
      const lines = text.trim().split('\n');
      const tail = lines.slice(Math.max(1, lines.length - 320));
      const parsed = [];
      for (const line of tail) {
        const [date, valStr] = line.split(',');
        const cleanVal = (valStr || '').trim();
        if (!cleanVal || cleanVal === '.') continue;
        const val = Number(cleanVal);
        if (!date || !Number.isFinite(val)) continue;
        const ts = Date.parse(`${date.trim()}T16:00:00Z`);
        if (Number.isFinite(ts)) {
          parsed.push({ date: date.trim(), timestamp: ts, value: val, knownAt: ts });
        }
      }
      if (parsed.length > 30) {
        this.series[seriesId] = parsed;
        this.seriesSource[seriesId] = 'FRED_PUBLIC_LIVE';
      }
    } catch {
      // Preserve prior series safely on transient network error
    }
  }

  async _fetchLiveCftcCot(code = '088691') {
    try {
      const url = `https://publicreporting.cftc.gov/resource/72hh-3qpy.json?cftc_contract_market_code=${code}&%24order=report_date_as_yyyy_mm_dd+DESC&%24limit=52`;
      const res = await fetch(url, { signal: AbortSignal.timeout(7000) });
      if (!res.ok) return;
      const rows = await res.json();
      if (!Array.isArray(rows) || rows.length === 0) return;

      const latest = rows[0];
      const prev = rows[1] || latest;
      const mmLong = Number(latest.m_money_positions_long_all || 0);
      const mmShort = Number(latest.m_money_positions_short_all || 0);
      const mmNet = mmLong - mmShort;
      const prevMmNet = Number(prev.m_money_positions_long_all || 0) - Number(prev.m_money_positions_short_all || 0);

      const commLong = Number(latest.prod_merc_positions_long || 0);
      const commShort = Number(latest.prod_merc_positions_short || 0);
      const commNet = commLong - commShort;
      const prevCommNet = Number(prev.prod_merc_positions_long || 0) - Number(prev.prod_merc_positions_short || 0);

      const nets = rows.map(r => Number(r.m_money_positions_long_all || 0) - Number(r.m_money_positions_short_all || 0));
      const minNet = Math.min(...nets);
      const maxNet = Math.max(...nets);
      const pct52 = maxNet > minNet ? Number((((mmNet - minNet) / (maxNet - minNet)) * 100).toFixed(1)) : 50;

      const reportDate = (latest.report_date_as_yyyy_mm_dd || '').slice(0, 10);
      let sentimentLabel = 'BALANCED_POSITIONING';
      if (pct52 >= 80) sentimentLabel = 'BULLISH_EXTREME_STRETCHED';
      else if (pct52 >= 60) sentimentLabel = 'NET_LONG_BULLISH';
      else if (pct52 <= 20) sentimentLabel = 'CONTRARIAN_OVERSOLD';

      this.cotData[code] = {
        market: 'Gold COMEX',
        code,
        source: 'CFTC_DISAGGREGATED_LIVE',
        isLive: true,
        reportDate,
        publishTimestamp: Date.parse(`${reportDate}T20:30:00Z`) || Date.now(),
        managedMoney: {
          long: mmLong,
          short: mmShort,
          net: mmNet,
          netChangeWow: mmNet - prevMmNet,
          percentile52W: pct52
        },
        commercial: {
          long: commLong,
          short: commShort,
          net: commNet,
          netChangeWow: commNet - prevCommNet
        },
        openInterest: Number(latest.open_interest_all || 0),
        sentimentLabel
      };
    } catch {
      // Preserve bootstrap if CFTC endpoint unreachable
    }
  }

  async _fetchFearAndGreed() {
    try {
      const res = await fetch('https://api.alternative.me/fng/?limit=7', { signal: AbortSignal.timeout(5000) });
      if (!res.ok) return;
      const json = await res.json();
      const rows = json?.data || [];
      if (rows.length > 0) {
        this.fearAndGreed = {
          value: Number(rows[0].value),
          classification: rows[0].value_classification,
          timestamp: Number(rows[0].timestamp) * 1000,
          history: rows.map(r => ({ value: Number(r.value), label: r.value_classification, ts: Number(r.timestamp) * 1000 })),
          source: 'ALTERNATIVE_ME_LIVE'
        };
      }
    } catch {
      // Non-fatal
    }
  }

  getSeries(seriesId) {
    const list = this.series[seriesId];
    if (!list) return null;
    const source = this.seriesSource[seriesId] || 'BOOTSTRAP';
    return {
      seriesId,
      source,
      isLive: source !== 'BOOTSTRAP',
      frequency: 'Daily',
      data: list
    };
  }

  calculateRollingCorrelation(seriesA, seriesB, window = 60, { diffB = false } = {}) {
    if (!Array.isArray(seriesA) || !Array.isArray(seriesB) || seriesA.length !== seriesB.length || seriesA.length < window) {
      return { correlation: 0, sampleSize: 0, pValue: 1, stabilityStdDev: 0, isSignificant: false, history: [] };
    }

    const retA = [];
    const retB = [];
    for (let i = 1; i < seriesA.length; i++) {
      retA.push((seriesA[i] - seriesA[i - 1]) / (Math.max(Math.abs(seriesA[i - 1]), 0.01)));
      if (diffB) {
        retB.push(seriesB[i] - seriesB[i - 1]);
      } else {
        retB.push((seriesB[i] - seriesB[i - 1]) / (Math.max(Math.abs(seriesB[i - 1]), 0.01)));
      }
    }

    const n = retA.length;
    const history = [];

    for (let i = window; i <= n; i++) {
      const sliceA = retA.slice(i - window, i);
      const sliceB = retB.slice(i - window, i);
      const meanA = sliceA.reduce((sum, v) => sum + v, 0) / window;
      const meanB = sliceB.reduce((sum, v) => sum + v, 0) / window;

      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let j = 0; j < window; j++) {
        const da = sliceA[j] - meanA;
        const db = sliceB[j] - meanB;
        num += da * db;
        denA += da * da;
        denB += db * db;
      }
      const r = (denA > 0 && denB > 0) ? num / Math.sqrt(denA * denB) : 0;
      history.push(Number(r.toFixed(4)));
    }

    const latestR = history[history.length - 1] || 0;
    const stabilityWindow = history.slice(-30);
    const meanR = stabilityWindow.reduce((sum, v) => sum + v, 0) / Math.max(1, stabilityWindow.length);
    const variance = stabilityWindow.reduce((sum, v) => sum + Math.pow(v - meanR, 2), 0) / Math.max(1, stabilityWindow.length);
    const stabilityStdDev = Number(Math.sqrt(variance).toFixed(4));

    let pValue = 1.0;
    const df = window - 2;
    if (Math.abs(latestR) < 0.9999 && df > 0) {
      const t = Math.abs(latestR) * Math.sqrt(df / (1 - Math.pow(latestR, 2)));
      pValue = Number(Math.min(1.0, 2 * (1 - normalCdf(t))).toFixed(4));
    } else if (Math.abs(latestR) >= 0.9999) {
      pValue = 0.0001;
    }

    return {
      correlation: latestR,
      sampleSize: window,
      pValue,
      stabilityStdDev,
      isSignificant: pValue < 0.05,
      history
    };
  }

  _alignSeriesByDate(macroList, assetList) {
    const assetMap = new Map(assetList.map(a => [a.date, a.close]));
    const alignedMacro = [];
    const alignedAsset = [];
    for (const m of macroList) {
      const assetVal = assetMap.get(m.date);
      if (assetVal !== undefined && Number.isFinite(m.value) && Number.isFinite(assetVal)) {
        alignedMacro.push(m.value);
        alignedAsset.push(assetVal);
      }
    }
    return { alignedMacro, alignedAsset };
  }

  getCorrelations(goldSeriesOverride = null) {
    const ryList = this.series.DFII10 || [];
    const dxyList = this.series.DTWEXBGS || [];
    const goldList = (Array.isArray(goldSeriesOverride) && goldSeriesOverride.length >= 25)
      ? goldSeriesOverride
      : this.goldDaily;

    if (!goldList || goldList.length < 35) {
      return {
        available: false,
        reason: 'Live XAUUSD daily series not yet hydrated',
        xauusd_vs_real_yields: { correlation: 0, sampleSize: 0, pValue: 1, stabilityStdDev: 0, isSignificant: false, history: [] },
        xauusd_vs_dxy: { correlation: 0, sampleSize: 0, pValue: 1, stabilityStdDev: 0, isSignificant: false, history: [] }
      };
    }

    const ryAligned = this._alignSeriesByDate(ryList, goldList);
    const dxyAligned = this._alignSeriesByDate(dxyList, goldList);
    const winRy = Math.min(40, Math.max(15, ryAligned.alignedAsset.length - 5));
    const winDxy = Math.min(40, Math.max(15, dxyAligned.alignedAsset.length - 5));

    return {
      available: true,
      source: `XAUUSD (Yahoo) vs FRED (${this.seriesSource.DFII10})`,
      xauusd_vs_real_yields: this.calculateRollingCorrelation(ryAligned.alignedAsset, ryAligned.alignedMacro, winRy, { diffB: true }),
      xauusd_vs_dxy: this.calculateRollingCorrelation(dxyAligned.alignedAsset, dxyAligned.alignedMacro, winDxy, { diffB: false })
    };
  }

  classifyGoldRegime(realYieldDelta20d, dxyDelta20d, goldDelta20d) {
    const ryFalling = realYieldDelta20d < 0;
    const dxyFalling = dxyDelta20d < 0;
    const goldSurging = goldDelta20d > 0.05;

    if (!ryFalling && !dxyFalling && goldSurging) {
      return {
        regime: 'RISK_OFF_FLIGHT_TO_SAFETY',
        bias: 'BULLISH',
        description: 'Gold decoupling positively from yields and USD amidst geopolitical or systemic risk.',
        goldTailwindScore: 85
      };
    }
    if (ryFalling && dxyFalling) {
      return {
        regime: 'REAL_YIELDS_FALLING_DOLLAR_FALLING',
        bias: 'BULLISH',
        description: 'Macro tailwind: falling real yields and weaker dollar support precious metals.',
        goldTailwindScore: 95
      };
    }
    if (!ryFalling && !dxyFalling) {
      return {
        regime: 'REAL_YIELDS_RISING_DOLLAR_RISING',
        bias: 'BEARISH',
        description: 'Macro headwind: rising real yields and firmer USD increase opportunity cost.',
        goldTailwindScore: 15
      };
    }
    if (!ryFalling && dxyFalling) {
      return {
        regime: 'REAL_YIELDS_RISING_DOLLAR_FALLING',
        bias: 'NEUTRAL',
        description: 'Mixed cross-currents: dollar weakness supports while rising yields constrain gains.',
        goldTailwindScore: 50
      };
    }
    return {
      regime: 'REAL_YIELDS_FALLING_DOLLAR_RISING',
      bias: 'NEUTRAL',
      description: 'Mixed cross-currents: declining yields support while stronger dollar provides resistance.',
      goldTailwindScore: 55
    };
  }

  calculateGoldSilverRatio(goldPrice, silverPrice, historicalRatios = []) {
    const currentRatio = goldPrice / Math.max(0.01, silverPrice);
    if (!historicalRatios || historicalRatios.length < 20) {
      return {
        ratio: Number(currentRatio.toFixed(2)),
        mean: Number(currentRatio.toFixed(2)),
        stdDev: 0,
        zScore: 0,
        sampleSize: historicalRatios?.length || 0,
        valuation: 'INSUFFICIENT_RATIO_HISTORY'
      };
    }

    const mean = historicalRatios.reduce((s, v) => s + v, 0) / historicalRatios.length;
    const variance = historicalRatios.reduce((s, v) => s + Math.pow(v - mean, 2), 0) / historicalRatios.length;
    const stdDev = Math.sqrt(variance) || 1.0;
    const zScore = (currentRatio - mean) / stdDev;

    let valuation = 'BALANCED';
    if (zScore > 1.8) valuation = 'GOLD_EXTREMELY_OVERVALUED_VS_SILVER';
    else if (zScore < -1.8) valuation = 'SILVER_EXTREMELY_OVERVALUED_VS_GOLD';

    return {
      ratio: Number(currentRatio.toFixed(2)),
      mean: Number(mean.toFixed(2)),
      stdDev: Number(stdDev.toFixed(2)),
      zScore: Number(zScore.toFixed(2)),
      sampleSize: historicalRatios.length,
      valuation
    };
  }

  getXauusdDashboard(goldPrice = null, silverPrice = null) {
    const ryList = this.series.DFII10 || [];
    const dxyList = this.series.DTWEXBGS || [];
    const ryData = ryList.slice(-60).map(d => d.value);
    const dxyData = dxyList.slice(-60).map(d => d.value);

    const strictZeroMock = process.env.NODE_ENV === 'production' || process.env.ZERO_MOCK_MODE === 'true';
    const effectiveSilver = Number.isFinite(Number(silverPrice)) && Number(silverPrice) > 0
      ? Number(silverPrice)
      : (this.silverDaily.length > 0 ? this.silverDaily[this.silverDaily.length - 1].close : (strictZeroMock ? null : 30.0));
    const effectiveGold = Number.isFinite(Number(goldPrice)) && Number(goldPrice) > 0
      ? Number(goldPrice)
      : (this.goldDaily.length > 0 ? this.goldDaily[this.goldDaily.length - 1].close : (strictZeroMock ? null : 2650));

    const ryDelta = ryData.length > 21 ? ryData[ryData.length - 1] - ryData[ryData.length - 21] : 0;
    const dxyDelta = dxyData.length > 21 ? dxyData[dxyData.length - 1] - dxyData[dxyData.length - 21] : 0;
    const goldDelta = this.goldDaily.length > 21
      ? (this.goldDaily[this.goldDaily.length - 1].close - this.goldDaily[this.goldDaily.length - 21].close) / this.goldDaily[this.goldDaily.length - 21].close
      : 0;

    const regime = this.classifyGoldRegime(ryDelta, dxyDelta, goldDelta);
    const correlations = this.getCorrelations();

    // Build genuine historical Gold/Silver ratios aligned by date
    const silverByDate = new Map(this.silverDaily.map(s => [s.date, s.close]));
    const realRatios = [];
    for (const g of this.goldDaily) {
      const s = silverByDate.get(g.date);
      if (s && s > 0) realRatios.push(g.close / s);
    }
    const goldSilverRatio = (effectiveGold && effectiveSilver)
      ? this.calculateGoldSilverRatio(effectiveGold, effectiveSilver, realRatios)
      : { available: false, ratio: null, mean: null, stdDev: 0, zScore: 0, sampleSize: 0, valuation: 'UNAVAILABLE_OFFLINE' };
    const cot = this.cotData['088691'] || { source: 'UNSYNCED', isLive: false, managedMoney: { long: 0, short: 0, net: 0 } };

    return {
      symbol: 'XAUUSD',
      currentPrice: effectiveGold,
      silverPrice: effectiveSilver,
      timestamp: Date.now(),
      dataSources: {
        yieldsAndDollar: this.seriesSource.DFII10,
        metals: this.goldDaily.length > 20 ? 'YAHOO_GC_SI_LIVE' : 'BOOTSTRAP',
        cot: cot.source
      },
      macroRegime: regime,
      keyDrivers: {
        realYield10Y: {
          current: ryData[ryData.length - 1] ?? null,
          delta20d: Number(ryDelta.toFixed(3)),
          correlationWithGold: correlations.xauusd_vs_real_yields.correlation,
          pValue: correlations.xauusd_vs_real_yields.pValue,
          isSignificant: correlations.xauusd_vs_real_yields.isSignificant,
          stabilityStdDev: correlations.xauusd_vs_real_yields.stabilityStdDev
        },
        dollarIndexDxy: {
          current: dxyData[dxyData.length - 1] ?? null,
          delta20d: Number(dxyDelta.toFixed(2)),
          correlationWithGold: correlations.xauusd_vs_dxy.correlation,
          pValue: correlations.xauusd_vs_dxy.pValue,
          isSignificant: correlations.xauusd_vs_dxy.isSignificant,
          stabilityStdDev: correlations.xauusd_vs_dxy.stabilityStdDev
        },
        goldSilverRatio
      },
      cotReport: cot,
      fearAndGreed: this.fearAndGreed
    };
  }

  getCot(market = '088691') {
    return this.cotData[market] || null;
  }
}
