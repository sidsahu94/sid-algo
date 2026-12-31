import { calculateRMA } from './RMA.js';
import { calculateTrueRange } from './ATR.js';

/**
 * Average Directional Index (ADX) with +DI and -DI.
 * @param {Array<object>} candles
 * @param {number} [period=14]
 * @returns {Array<{ adx: number|null, plusDI: number|null, minusDI: number|null }>}
 */
export function calculateADX(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length < period * 2) {
    return new Array(candles ? candles.length : 0).fill({
      adx: null, plusDI: null, minusDI: null
    });
  }

  const tr = calculateTrueRange(candles);
  const plusDM = new Array(candles.length).fill(0);
  const minusDM = new Array(candles.length).fill(0);

  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;

    if (upMove > downMove && upMove > 0) {
      plusDM[i] = upMove;
    }
    if (downMove > upMove && downMove > 0) {
      minusDM[i] = downMove;
    }
  }

  const smoothTR = calculateRMA(tr.slice(1), period);
  const smoothPlusDM = calculateRMA(plusDM.slice(1), period);
  const smoothMinusDM = calculateRMA(minusDM.slice(1), period);

  const plusDI = new Array(candles.length).fill(null);
  const minusDI = new Array(candles.length).fill(null);
  const dx = new Array(candles.length).fill(null);

  for (let i = 0; i < smoothTR.length; i++) {
    const origIdx = i + 1;
    const trVal = smoothTR[i];
    if (trVal !== null && trVal > 0) {
      const pdi = (smoothPlusDM[i] / trVal) * 100;
      const mdi = (smoothMinusDM[i] / trVal) * 100;
      plusDI[origIdx] = pdi;
      minusDI[origIdx] = mdi;
      const diSum = pdi + mdi;
      dx[origIdx] = diSum > 0 ? (Math.abs(pdi - mdi) / diSum) * 100 : 0;
    }
  }

  // Smooth DX to get ADX
  const validDx = dx.filter(v => v !== null);
  const smoothADX = calculateRMA(validDx, period);

  const results = new Array(candles.length);
  let validIdx = 0;

  for (let i = 0; i < candles.length; i++) {
    if (dx[i] === null) {
      results[i] = { adx: null, plusDI: null, minusDI: null };
    } else {
      results[i] = {
        adx: smoothADX[validIdx],
        plusDI: plusDI[i],
        minusDI: minusDI[i]
      };
      validIdx++;
    }
  }

  return results;
}

/**
 * High-level ADX indicator with trend diagnostics.
 * @param {Array<object>} candles
 * @returns {Array<object>}
 */
export function adxIndicator(candles, period = 14) {
  if (!Array.isArray(candles)) return [];
  const adxSeries = calculateADX(candles, period);

  return candles.map((c, i) => {
    const item = adxSeries[i];
    let trend = 'ranging';
    let signal = 'hold';

    if (item.adx !== null) {
      if (item.adx >= 25) {
        trend = item.plusDI > item.minusDI ? 'strong_bullish_trend' : 'strong_bearish_trend';
      } else {
        trend = 'ranging_or_weak';
      }
    }

    return {
      value: item,
      signal,
      trend,
      timestamp: c.timestamp,
      warmupComplete: item.adx !== null
    };
  });
}
