/**
 * Provider Registry and Routing Manager
 * Routes Crypto to Bybit Spot (fast live WS/REST), Equities/FX/Gold to Yahoo Finance,
 * and falls back gracefully to SyntheticProvider if live feeds are offline.
 */

import { BybitProvider } from './BybitProvider.js';
import { YahooProvider } from './YahooProvider.js';
import { BinanceProvider } from './BinanceProvider.js';
import { SyntheticProvider } from './SyntheticProvider.js';
import { OandaProvider } from './OandaProvider.js';

class ProviderRegistry {
  constructor() {
    this.providers = new Map();
    this.bybit = new BybitProvider();
    this.yahoo = new YahooProvider();
    this.binance = new BinanceProvider();
    this.synthetic = new SyntheticProvider(1337);
    this.oanda = new OandaProvider();

    this.register(this.bybit);
    this.register(this.yahoo);
    this.register(this.binance);
    this.register(this.synthetic);
    this.register(this.oanda);
  }

  register(provider) {
    this.providers.set(provider.id, provider);
  }

  get(id) {
    return this.providers.get(id);
  }

  getAll() {
    return Array.from(this.providers.values());
  }

  /**
   * Resolves the primary provider for a given symbol.
   * @param {string} symbol
   * @returns {import('./MarketDataProvider.js').MarketDataProvider}
   */
  resolveProvider(symbol) {
    const sym = (symbol || '').toUpperCase().replace(/[/_-]/g, '');
    if (sym.endsWith('USDT') || sym.endsWith('USDC')) {
      return this.bybit;
    }
    if (this.oanda.isConfigured && ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'].includes(sym)) {
      return this.oanda;
    }
    return this.yahoo;
  }

  /**
   * Fetches historical candles with automatic failover (Primary -> Yahoo -> Synthetic).
   */
  async fetchHistoricalWithFailover({ symbol, timeframe = '1m', limit = 200, customRange = null }) {
    const primary = this.resolveProvider(symbol);
    let bars = await primary.getHistoricalCandles({ symbol, timeframe, limit, customRange });

    // If Bybit failed/timed out or doesn't list a crypto ticker, try Yahoo (BTC-USD etc.)
    if ((!bars || bars.length === 0) && primary !== this.yahoo) {
      bars = await this.yahoo.getHistoricalCandles({ symbol, timeframe, limit, customRange });
    }

    // Final deterministic offline fallback
    if (!bars || bars.length === 0) {
      bars = await this.synthetic.getHistoricalCandles({ symbol, timeframe, limit });
    }

    return bars;
  }
}

export const providerRegistry = new ProviderRegistry();
