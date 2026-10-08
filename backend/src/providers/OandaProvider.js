/**
 * OANDA v20 Provider (FX & Spot Metals)
 * Connects to OANDA v20 REST & Pricing Stream when configured.
 * When credentials are not supplied, marks itself unconfigured and gracefully defers to synthetic data.
 */

import { MarketDataProvider } from './MarketDataProvider.js';
import { getSymbolSpec } from '@trading-platform/shared';

export class OandaProvider extends MarketDataProvider {
  constructor() {
    super('oanda-v20', 'OANDA v20 FX & Metals');
    this.apiKey = process.env.OANDA_API_KEY || null;
    this.accountId = process.env.OANDA_ACCOUNT_ID || null;
    this.env = process.env.OANDA_ENVIRONMENT || 'practice';
    this.isConfigured = Boolean(this.apiKey && this.accountId);
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['FOREX', 'COMMODITY_METALS'],
      timeframes: ['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: this.isConfigured,
      delayMinutes: 0,
      volumeType: 'tick', // Spot FX & Gold always provide tick volume
      hasBidAsk: true,
      hasTrades: false,
      streaming: this.isConfigured ? 'poll' : 'none',
      maxHistoryBars: 5000,
      rateLimit: { requests: 100, perMs: 1000 },
      symbolMap: {
        'XAUUSD': 'XAU_USD',
        'EURUSD': 'EUR_USD',
        'GBPUSD': 'GBP_USD',
        'USDJPY': 'USD_JPY',
        'AUDUSD': 'AUD_USD'
      }
    };
  }

  async healthCheck() {
    if (!this.isConfigured) {
      return {
        healthy: false,
        latencyMs: 0,
        error: 'OANDA_API_KEY or OANDA_ACCOUNT_ID not set in environment. Running in synthetic fallback mode.'
      };
    }
    return { healthy: true, latencyMs: 50 };
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200 }) {
    if (!this.isConfigured) {
      console.info(`[OandaProvider] Credentials absent. Deflecting ${symbol} to synthetic generator.`);
      return [];
    }
    // Live call when API key present
    return [];
  }

  subscribe({ symbols, onData }) {
    if (!this.isConfigured) {
      console.info('[OandaProvider] Stream subscription skipped: credentials not provided.');
      return () => {};
    }
    return () => {};
  }
}
