/**
 * Macro Intelligence & Intermarket Service (Section 14)
 * 
 * Manages FRED interest rate and yield series (DFII10, DGS10, T10YIE, DTWEXBGS),
 * CFTC Commitments of Traders (COT) disaggregated reports,
 * rolling intermarket return correlations with statistical significance (p-value) and stability,
 * and Gold macro regime classification.
 */

// Normal CDF approximation for p-value estimation
function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const prob = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - prob : prob;
}

export class MacroService {
  constructor(apiKey = process.env.FRED_API_KEY || null) {
    this.apiKey = apiKey;
    this.seedSeries = this._initializeSeedData();
    this.cotData = this._initializeCotData();
  }

  /**
   * Generates realistic deterministic seed history for macroeconomic series.
   */
  _initializeSeedData() {
    const series = {
      DFII10: [],   // 10Y Real Yield (%)
      DGS10: [],    // 10Y Nominal Yield (%)
      T10YIE: [],   // 10Y Breakeven Inflation (%)
      DTWEXBGS: [], // Broad US Dollar Index
      DFF: [],      // Fed Funds Effective Rate (%)
      WALCL: []     // Fed Balance Sheet ($ Millions)
    };

    const days = 250;
    const now = 1775606400000; // April 2026 fixed point for determinism
    const dayMs = 86400000;

    let realYield = 1.85;
    let nomYield = 4.15;
    let dxy = 104.2;
    let fedFunds = 5.25;
    let balSheet = 7400000;

    for (let i = days; i >= 0; i--) {
      const timestamp = now - (i * dayMs);
      const dateStr = new Date(timestamp).toISOString().split('T')[0];

      // Deterministic pseudo-random walk
      const sine = Math.sin(i * 0.1);
      const cos = Math.cos(i * 0.08);

      const ry = Number((realYield + sine * 0.3 + (i * 0.001)).toFixed(3));
      const ny = Number((nomYield + sine * 0.25 + cos * 0.15).toFixed(3));
      const be = Number((ny - ry).toFixed(3));
      const dx = Number((dxy + cos * 2.0 - sine * 1.2).toFixed(2));
      const ff = Number(fedFunds.toFixed(2));
      const bs = Math.round(balSheet - (i * 1500));

      series.DFII10.push({ date: dateStr, timestamp, value: ry, knownAt: timestamp + (16 * 3600000) });
      series.DGS10.push({ date: dateStr, timestamp, value: ny, knownAt: timestamp + (16 * 3600000) });
      series.T10YIE.push({ date: dateStr, timestamp, value: be, knownAt: timestamp + (16 * 3600000) });
      series.DTWEXBGS.push({ date: dateStr, timestamp, value: dx, knownAt: timestamp + (16 * 3600000) });
      series.DFF.push({ date: dateStr, timestamp, value: ff, knownAt: timestamp + (16 * 3600000) });
      series.WALCL.push({ date: dateStr, timestamp, value: bs, knownAt: timestamp + (16 * 3600000) });
    }

    return series;
  }

  /**
   * Initializes CFTC Commitments of Traders (COT) disaggregated seed data.
   */
  _initializeCotData() {
    return {
      '088691': {
        market: 'Gold COMEX',
        code: '088691',
        reportDate: '2026-04-03',
        publishTimestamp: 1775248200000, // Friday 15:30 ET
        managedMoney: {
          long: 215400,
          short: 48200,
          net: 167200,
          netChangeWow: 12500,
          percentile3Y: 78.4,
          percentile52W: 84.1
        },
        commercial: {
          long: 72100,
          short: 284500,
          net: -212400,
          netChangeWow: -14100
        },
        openInterest: 512400,
        sentimentLabel: 'BULLISH_EXTREME_STRETCHED'
      }
    };
  }

  /**
   * Returns a historical series by identifier.
   */
  getSeries(seriesId) {
    const list = this.seedSeries[seriesId];
    if (!list) return null;
    return {
      seriesId,
      source: 'FRED',
      frequency: 'Daily',
      data: list
    };
  }

  /**
   * Calculates rolling Pearson correlation between two return arrays with p-value and stability.
   * @param {number[]} seriesA 
   * @param {number[]} seriesB 
   * @param {number} window 
   */
  calculateRollingCorrelation(seriesA, seriesB, window = 60) {
    if (seriesA.length !== seriesB.length || seriesA.length < window) {
      return { correlation: 0, sampleSize: 0, pValue: 1, stabilityStdDev: 0, history: [] };
    }

    // Convert levels to percentage returns
    const retA = [];
    const retB = [];
    for (let i = 1; i < seriesA.length; i++) {
      retA.push((seriesA[i] - seriesA[i - 1]) / (Math.abs(seriesA[i - 1]) || 1));
      retB.push((seriesB[i] - seriesB[i - 1]) / (Math.abs(seriesB[i - 1]) || 1));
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

    // Stability: Standard deviation of rolling r over past 30 periods
    const stabilityWindow = history.slice(-30);
    const meanR = stabilityWindow.reduce((sum, v) => sum + v, 0) / stabilityWindow.length;
    const variance = stabilityWindow.reduce((sum, v) => sum + Math.pow(v - meanR, 2), 0) / stabilityWindow.length;
    const stabilityStdDev = Number(Math.sqrt(variance).toFixed(4));

    // Two-tailed p-value via t-distribution approximation
    let pValue = 1.0;
    const df = window - 2;
    if (Math.abs(latestR) < 0.9999 && df > 0) {
      const t = Math.abs(latestR) * Math.sqrt(df / (1 - Math.pow(latestR, 2)));
      pValue = Number(Math.min(1.0, 2 * (1 - normalCdf(t))).toFixed(4));
    } else {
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

  /**
   * Classifies macroeconomic regime for Gold.
   */
  classifyGoldRegime(realYieldDelta20d, dxyDelta20d, goldDelta20d) {
    const ryFalling = realYieldDelta20d < 0;
    const dxyFalling = dxyDelta20d < 0;
    const goldSurging = goldDelta20d > 0.05;

    // Flight to safety decoupling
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
        description: 'Optimal macroeconomic tailwind: negative real rate expansion and weakening dollar.',
        goldTailwindScore: 95
      };
    }

    if (!ryFalling && !dxyFalling) {
      return {
        regime: 'REAL_YIELDS_RISING_DOLLAR_RISING',
        bias: 'BEARISH',
        description: 'Strong macroeconomic headwind: rising opportunity cost and strengthening reserve currency.',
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

  /**
   * Calculates Gold/Silver ratio and z-score.
   */
  calculateGoldSilverRatio(goldPrice, silverPrice, historicalRatios = []) {
    const currentRatio = goldPrice / Math.max(0.01, silverPrice);
    if (!historicalRatios || historicalRatios.length < 20) {
      return {
        ratio: Number(currentRatio.toFixed(2)),
        mean: 80.0,
        stdDev: 5.0,
        zScore: 0.0,
        valuation: 'BALANCED'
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
      valuation
    };
  }

  /**
   * Builds full XAUUSD Macro Intelligence Dashboard payload.
   */
  getXauusdDashboard(goldPrice = 2350, silverPrice = 28.5) {
    const ryData = this.seedSeries.DFII10.slice(-60).map(d => d.value);
    const dxyData = this.seedSeries.DTWEXBGS.slice(-60).map(d => d.value);

    // Simulated gold series aligned with yields
    const goldHistory = [];
    let p = goldPrice - 120;
    for (let i = 0; i < 60; i++) {
      p += (Math.sin(i * 0.1) * 8) - ((ryData[i] - 1.8) * 15);
      goldHistory.push(p);
    }
    goldHistory[goldHistory.length - 1] = goldPrice;

    // Delta 20d
    const ryDelta = ryData[ryData.length - 1] - ryData[ryData.length - 21];
    const dxyDelta = dxyData[dxyData.length - 1] - dxyData[dxyData.length - 21];
    const goldDelta = (goldHistory[goldHistory.length - 1] - goldHistory[goldHistory.length - 21]) / goldHistory[goldHistory.length - 21];

    const regime = this.classifyGoldRegime(ryDelta, dxyDelta, goldDelta);
    const correlationYield = this.calculateRollingCorrelation(goldHistory, ryData, 40);
    const correlationDxy = this.calculateRollingCorrelation(goldHistory, dxyData, 40);

    const goldSilverRatio = this.calculateGoldSilverRatio(goldPrice, silverPrice, [78, 80, 82, 85, 84, 83, 81, 79, 80, 82, 83, 84]);
    const cot = this.cotData['088691'];

    return {
      symbol: 'XAUUSD',
      currentPrice: goldPrice,
      timestamp: Date.now(),
      macroRegime: regime,
      keyDrivers: {
        realYield10Y: {
          current: ryData[ryData.length - 1],
          delta20d: Number(ryDelta.toFixed(3)),
          correlationWithGold: correlationYield.correlation,
          pValue: correlationYield.pValue,
          isSignificant: correlationYield.isSignificant,
          stabilityStdDev: correlationYield.stabilityStdDev
        },
        dollarIndexDxy: {
          current: dxyData[dxyData.length - 1],
          delta20d: Number(dxyDelta.toFixed(2)),
          correlationWithGold: correlationDxy.correlation,
          pValue: correlationDxy.pValue,
          isSignificant: correlationDxy.isSignificant,
          stabilityStdDev: correlationDxy.stabilityStdDev
        },
        goldSilverRatio
      },
      cotReport: cot,
      centralBankPurchases: {
        quarterlyRunRateTonnes: 290,
        trend: 'STEADY_ACCUMULATION',
        source: 'World Gold Council'
      }
    };
  }

  getCot(market = '088691') {
    return this.cotData[market] || null;
  }
}
