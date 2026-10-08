/**
 * Ichimoku Kinko Hyo
 * Section 5.3 Point-In-Time Rules:
 * The forward-projected cloud is for visual plotting only.
 * The Chikou Span (lagging close) is strictly forbidden as a present-time signal.
 */

function midpoint(candles, startIdx, endIdx) {
  let highest = -Infinity;
  let lowest = Infinity;
  for (let i = startIdx; i <= endIdx; i++) {
    if (candles[i].high > highest) highest = candles[i].high;
    if (candles[i].low < lowest) lowest = candles[i].low;
  }
  return (highest + lowest) / 2;
}

export function calculateIchimoku(candles, tenkanPeriod = 9, kijunPeriod = 26, senkouBPeriod = 52) {
  if (!Array.isArray(candles) || candles.length < senkouBPeriod) {
    return new Array(candles ? candles.length : 0).fill({
      tenkan: null, kijun: null, spanA: null, spanB: null, chikou: null
    });
  }

  const results = new Array(candles.length);

  for (let i = 0; i < candles.length; i++) {
    const tenkan = i >= tenkanPeriod - 1 ? midpoint(candles, i - tenkanPeriod + 1, i) : null;
    const kijun = i >= kijunPeriod - 1 ? midpoint(candles, i - kijunPeriod + 1, i) : null;

    const spanA = (tenkan !== null && kijun !== null) ? (tenkan + kijun) / 2 : null;
    const spanB = i >= senkouBPeriod - 1 ? midpoint(candles, i - senkouBPeriod + 1, i) : null;

    // Chikou is close of current bar, historically plotted 26 periods behind
    const chikou = candles[i].close;

    results[i] = {
      tenkan,
      kijun,
      spanA,
      spanB,
      chikou
    };
  }

  return results;
}
