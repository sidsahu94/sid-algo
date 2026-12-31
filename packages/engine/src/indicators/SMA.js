/**
 * Simple Moving Average (SMA)
 * @param {Array<number>} values
 * @param {number} period
 * @returns {Array<number|null>}
 */
export function calculateSMA(values, period) {
  if (!Array.isArray(values) || period <= 0) return [];
  const result = new Array(values.length).fill(null);
  let sum = 0;

  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }

  return result;
}
