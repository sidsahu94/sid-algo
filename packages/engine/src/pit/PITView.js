/**
 * Point-In-Time (PIT) View
 * Enforces structural prevention of look-ahead bias by providing an immutable,
 * strictly filtered window of bars available at timestamp asOf.
 */

export class PITView {
  /**
   * @param {Array<object>} series - Chronologically sorted array of candles
   * @param {number} asOf - Point-in-time timestamp limit
   */
  constructor(series = [], asOf = Infinity) {
    this.asOf = asOf;

    // Filter bars strictly closed at or before asOf
    const visible = [];
    for (let i = 0; i < series.length; i++) {
      const bar = series[i];
      const closeTime = bar.closeTime !== undefined ? bar.closeTime : bar.timestamp;
      if (closeTime <= asOf) {
        visible.push(Object.freeze({ ...bar }));
      } else {
        // Since series is chronologically sorted, subsequent bars are in the future
        break;
      }
    }

    this._bars = Object.freeze(visible);
  }

  /**
   * Total number of visible closed bars.
   * @returns {number}
   */
  get length() {
    return this._bars.length;
  }

  /**
   * Bar at specific index (0 = oldest, length - 1 = newest).
   * @param {number} index
   * @returns {object|null}
   */
  bar(index) {
    if (index < 0 || index >= this._bars.length) return null;
    return this._bars[index];
  }

  /**
   * Most recent closed bar in the view.
   * @returns {object|null}
   */
  last() {
    return this._bars.length > 0 ? this._bars[this._bars.length - 1] : null;
  }

  /**
   * Slices the visible bars.
   * @param {number} [start]
   * @param {number} [end]
   * @returns {Array<object>}
   */
  slice(start, end) {
    return this._bars.slice(start, end);
  }

  /**
   * Returns all visible bars.
   * @returns {ReadonlyArray<object>}
   */
  getBars() {
    return this._bars;
  }

  /**
   * Safely retrieves higher-timeframe closed bar without leaking an unclosed bar.
   * @param {Array<object>} htfSeries
   * @returns {object|null}
   */
  getHTFClosedBar(htfSeries) {
    if (!htfSeries || htfSeries.length === 0) return null;
    let lastClosed = null;
    for (let i = 0; i < htfSeries.length; i++) {
      const bar = htfSeries[i];
      const closeTime = bar.closeTime !== undefined ? bar.closeTime : bar.timestamp;
      if (closeTime <= this.asOf) {
        lastClosed = bar;
      } else {
        break;
      }
    }
    return lastClosed ? Object.freeze({ ...lastClosed }) : null;
  }
}