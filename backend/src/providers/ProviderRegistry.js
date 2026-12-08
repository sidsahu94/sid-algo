/**
 * Provider Registry and Routing Manager
 * Routes Crypto to Bybit Spot (or Binance secondary), Equities/FX/Gold to OANDA (if configured) -> Yahoo Finance.
 * Never fabricates silent fake candles when live feeds fail unless explicitly opted in (ENABLE_SYNTHETIC_FALLBACK=true).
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

  normalizeSymbol(symbol) {
    const sym = String(symbol || '').toUpperCase().replace(/[/_-]/g, '').trim();
    if (sym === 'BTCUSD') return 'BTCUSDT';
    if (sym === 'ETHUSD') return 'ETHUSDT';
    if (sym === 'SOLUSD') return 'SOLUSDT';
    return sym;
  }

  isCryptoSymbol(symbol) {
    const sym = this.normalizeSymbol(symbol);
    return sym.endsWith('USDT') || sym.endsWith('USDC') || sym === 'BTCUSD' || sym === 'ETHUSD';
  }

  resolveProvider(symbol) {
    const sym = this.normalizeSymbol(symbol);
    if (sym.endsWith('USDT') || sym.endsWith('USDC')) {
      return this.bybit;
    }
    if (this.oanda.isConfigured && ['XAUUSD', 'XAGUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD'].includes(sym)) {
      return this.oanda;
    }
    return this.yahoo;
  }

  /**
   * Fetches historical candles using real providers only by default.
   * Failover chain: Primary -> (Binance if crypto) -> Yahoo.
   * Only falls back to SyntheticProvider when allowSynthetic=true or ENABLE_SYNTHETIC_FALLBACK=true.
   */
  async fetchHistoricalWithFailover({ symbol, timeframe = '1m', limit = 200, customRange = null, allowSynthetic = false }) {
    const rawSym = String(symbol || '').toUpperCase().replace(/[/_-]/g, '').trim();
    const sym = this.normalizeSymbol(rawSym);
    const primary = this.resolveProvider(sym);
    let bars = await primary.getHistoricalCandles({ symbol: sym, timeframe, limit, customRange });

    if ((!bars || bars.length === 0) && this.isCryptoSymbol(sym) && primary !== this.binance && process.env.BINANCE_ENABLED !== 'false') {
      bars = await this.binance.getHistoricalCandles({ symbol: sym, timeframe, limit, customRange });
    }

    if ((!bars || bars.length === 0) && this.isCryptoSymbol(sym) && primary !== this.yahoo) {
      bars = await this.yahoo.getHistoricalCandles({ symbol: sym, timeframe, limit, customRange });
    }

    if ((!bars || bars.length === 0) && primary === this.oanda) {
      bars = await this.yahoo.getHistoricalCandles({ symbol: sym, timeframe, limit, customRange });
    }

    if ((!bars || bars.length === 0) && (allowSynthetic || process.env.ENABLE_SYNTHETIC_FALLBACK === 'true')) {
      bars = await this.synthetic.getHistoricalCandles({ symbol: sym, timeframe, limit });
    }

    return (bars || []).map(b => (b.symbol !== rawSym ? { ...b, symbol: rawSym } : b));
  }

  syncWatchlistSubscription(symbol, action = 'add') {
    const sym = this.normalizeSymbol(symbol);
    if (!sym) return;
    const isCrypto = sym.endsWith('USDT') || sym.endsWith('USDC');

    if (action === 'add') {
      if (isCrypto) {
        this.bybit.subscribeSymbols([sym]);
      } else {
        this.yahoo.subscribeSymbols([sym]);
      }
    } else if (action === 'remove') {
      this.bybit.unsubscribeSymbols([sym]);
      this.yahoo.unsubscribeSymbols([sym]);
    }
  }
}

export const providerRegistry = new ProviderRegistry();
