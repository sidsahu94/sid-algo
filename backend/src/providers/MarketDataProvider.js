/**
 * Market Data Provider Interface
 * Section 4.1 Specification
 */

export class MarketDataProvider {
  constructor(id, name) {
    this.id = id;
    this.name = name;
  }

  /**
   * Declares provider capabilities.
   * @returns {{
   *   id: string,
   *   assetClasses: string[],
   *   timeframes: string[],
   *   realtime: boolean,
   *   delayMinutes: number,
   *   volumeType: 'real'|'tick'|'none',
   *   hasBidAsk: boolean,
   *   hasTrades: boolean,
   *   streaming: 'ws'|'poll'|'none',
   *   maxHistoryBars: number,
   *   rateLimit: { requests: number, perMs: number },
   *   symbolMap: Record<string, string>
   * }}
   */
  capabilities() {
    throw new Error('capabilities() must be implemented by subclass');
  }

  /**
   * Fetches historical closed candles via REST.
   * @param {{ symbol: string, timeframe: string, from?: number, to?: number, limit?: number }} params
   * @returns {Promise<Array<object>>}
   */
  async getHistoricalCandles(params) {
    throw new Error('getHistoricalCandles() must be implemented by subclass');
  }

  /**
   * Subscribes to live streaming events.
   * @param {{ symbols: string[], channels: string[], onData: (event: object) => void, onError?: (err: Error) => void }} opts
   */
  subscribe(opts) {
    throw new Error('subscribe() must be implemented by subclass');
  }

  /**
   * Fetches provider's official server time for clock-drift measurement.
   * @returns {Promise<number>} UTC epoch ms
   */
  async getServerTime() {
    return Date.now();
  }

  /**
   * Health check to detect connectivity issues.
   * @returns {Promise<{ healthy: boolean, latencyMs: number, error?: string }>}
   */
  async healthCheck() {
    return { healthy: true, latencyMs: 0 };
  }
}
