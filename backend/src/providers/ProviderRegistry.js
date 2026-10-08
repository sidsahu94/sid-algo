/**
 * Provider Registry and Routing Manager
 */

import { BinanceProvider } from './BinanceProvider.js';
import { SyntheticProvider } from './SyntheticProvider.js';
import { OandaProvider } from './OandaProvider.js';

class ProviderRegistry {
  constructor() {
    this.providers = new Map();
    this.binance = new BinanceProvider();
    this.synthetic = new SyntheticProvider(1337);
    this.oanda = new OandaProvider();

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
    const sym = symbol.toUpperCase().replace(/[/_-]/g, '');
    if (sym === 'BTCUSDT' || sym === 'ETHUSDT') {
      return this.binance;
    }
    if (this.oanda.isConfigured) {
      return this.oanda;
    }
    return this.synthetic;
  }
}

export const providerRegistry = new ProviderRegistry();
