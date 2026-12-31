/**
 * Wilder's Smoothing Moving Average (RMA)
 * Standard smoothing required for RSI, ATR, and ADX.
 * @param {Array<number>} values
 * @param {number} period
 * @returns {Array<number|null>}
 */
export function calculateRMA(values, period) {
  if (!Array.isArray(values) || period <= 0 || values.length < period) {
    return new Array(values ? values.length : 0).fill(null);
  }

  const result = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }

  result[period - 1] = sum / period;

  for (let i = period; i < values.length; i++) {
    result[i] = (result[i - 1] * (period - 1) + values[i]) / period;
  }

  return result;
}
