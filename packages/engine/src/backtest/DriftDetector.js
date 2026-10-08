/**
 * Forward Paper Trading & Live-vs-Backtest Drift Detector (Section 9.6)
 * 
 * Compares forward live/paper trading return distribution against benchmark backtest returns
 * using two complementary statistical tests:
 * 1. Two-sample Welch/Z-test on expectancy with p-value and confidence intervals
 * 2. CUSUM (Cumulative Sum Control Chart) sequential test for change-point detection
 */

function normalCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const prob = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x > 0 ? 1 - prob : prob;
}

export class DriftDetector {
  /**
   * Evaluates forward paper trading results against backtest baseline.
   * @param {number[]} backtestReturns Array of historical trade returns (e.g. in R or %)
   * @param {number[]} forwardReturns Array of forward/live trade returns
   * @param {Object} options Configuration options
   */
  static analyzeDrift(backtestReturns = [], forwardReturns = [], options = {}) {
    if (backtestReturns.length < 10) {
      throw new Error('Insufficient backtest trades to establish baseline distribution (min 10 required)');
    }
    if (forwardReturns.length === 0) {
      return {
        status: 'INSUFFICIENT_FORWARD_DATA',
        forwardTrades: 0,
        driftDetected: false,
        recommendation: 'CONTINUE_OBSERVING'
      };
    }

    // 1. Backtest baseline statistics
    const n0 = backtestReturns.length;
    const mu0 = backtestReturns.reduce((s, v) => s + v, 0) / n0;
    const var0 = backtestReturns.reduce((s, v) => s + Math.pow(v - mu0, 2), 0) / (n0 - 1);
    const sigma0 = Math.sqrt(var0) || 1e-4;

    // 2. Forward trade statistics
    const n1 = forwardReturns.length;
    const mu1 = forwardReturns.reduce((s, v) => s + v, 0) / n1;
    const var1 = n1 > 1 ? forwardReturns.reduce((s, v) => s + Math.pow(v - mu1, 2), 0) / (n1 - 1) : var0;
    const sigma1 = Math.sqrt(var1) || 1e-4;

    // 3. Statistical Z-Score of mean return degradation
    const se = Math.sqrt((var0 / n0) + (var1 / n1));
    const zScore = (mu1 - mu0) / se;
    // One-tailed p-value for negative drift (underperformance)
    const pValue = normalCdf(zScore);

    // 4. Sequential CUSUM (Cumulative Sum) tracking
    const k = 0.5 * sigma0; // Reference value / allowance
    const h = (options.thresholdMultiplier || 3.5) * sigma0; // Decision threshold

    let s = 0;
    const cusumSeries = [];
    let cusumAlarm = false;
    let alarmIndex = -1;

    for (let i = 0; i < n1; i++) {
      // Downward CUSUM: tracks drop below expected mean mu0
      s = Math.max(0, s + (mu0 - forwardReturns[i] - k));
      cusumSeries.push(Number(s.toFixed(4)));

      if (s > h && !cusumAlarm) {
        cusumAlarm = true;
        alarmIndex = i;
      }
    }

    // 5. Regime vs Alpha Decay check
    const volatilityRatio = sigma1 / sigma0;
    const isRegimeShift = volatilityRatio > 1.8;

    // 6. Classification & Recommendation
    let status = 'HEALTHY_TRACKING';
    let recommendation = 'ALLOW_TRADING';
    let driftDetected = false;

    if (pValue < 0.01 && cusumAlarm) {
      status = 'SEVERE_ALPHA_DECAY';
      recommendation = 'HALT_TRADING_MANDATORY';
      driftDetected = true;
    } else if (pValue < 0.05 || cusumAlarm) {
      status = isRegimeShift ? 'REGIME_SHIFT_VOLATILITY_EXPANSION' : 'STATISTICAL_DRIFT_WARNING';
      recommendation = isRegimeShift ? 'REDUCE_POSITION_SIZING_50_PERCENT' : 'CAUTION_INVESTIGATE_EDGE';
      driftDetected = true;
    }

    return {
      status,
      driftDetected,
      recommendation,
      backtestBaseline: {
        tradesCount: n0,
        expectancy: Number(mu0.toFixed(4)),
        stdDev: Number(sigma0.toFixed(4))
      },
      forwardPerformance: {
        tradesCount: n1,
        expectancy: Number(mu1.toFixed(4)),
        stdDev: Number(sigma1.toFixed(4)),
        volatilityRatio: Number(volatilityRatio.toFixed(2))
      },
      statistics: {
        zScore: Number(zScore.toFixed(3)),
        pValue: Number(pValue.toFixed(4)),
        cusumValue: Number(s.toFixed(4)),
        cusumThreshold: Number(h.toFixed(4)),
        cusumAlarmTriggered: cusumAlarm,
        alarmBarIndex: alarmIndex
      },
      alertMessage: driftDetected ?
        `Strategy expectancy has drifted below backtest baseline (Z=${zScore.toFixed(2)}, p=${pValue.toFixed(4)}). Recommendation: ${recommendation}.` :
        'Forward trading remains statistically consistent with backtest expectations.'
    };
  }
}
