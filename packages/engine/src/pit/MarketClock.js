/**
 * MarketClock supplies asOf to the analysis engine.
 * Architectural rule: Engine code may NEVER call Date.now().
 */

export class MarketClock {
  /**
   * @param {number} initialTimestamp - Milliseconds epoch UTC
   */
  constructor(initialTimestamp = 0) {
    if (typeof initialTimestamp !== 'number' || isNaN(initialTimestamp)) {
      throw new TypeError('MarketClock requires numeric timestamp');
    }
    this._asOf = initialTimestamp;
  }

  /**
   * Get current simulated or observed market timestamp.
   * @returns {number}
   */
  get asOf() {
    return this._asOf;
  }

  /**
   * Advance or set clock explicitly.
   * @param {number} timestamp
   */
  setAsOf(timestamp) {
    if (typeof timestamp !== 'number' || isNaN(timestamp) || timestamp < this._asOf) {
      throw new Error(`MarketClock cannot move backwards: new=${timestamp}, current=${this._asOf}`);
    }
    this._asOf = timestamp;
  }

  /**
   * Advance clock by milliseconds.
   * @param {number} ms
   */
  advance(ms) {
    if (ms < 0) throw new Error('Cannot advance clock by negative duration');
    this._asOf += ms;
  }
}
