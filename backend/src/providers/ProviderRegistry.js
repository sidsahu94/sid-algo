/**
 * Provider Registry and Routing Manager
 * Routes Crypto to Bybit Spot (or Binance secondary), Equities/FX/Gold to OANDA (if configured) -> Yahoo Finance.
 * Never fabricates silent fake candles when live feeds fail unless explicitly opted in (ENABLE_SYNTHETIC_FALLBACK=true).
 */

import { BybitProvider } from './BybitProvider.js';
import { YahooProvider } from './YahooProvider.js';
import { BinanceProvider } from './BinanceProvider.js';
import { CoinbaseProvider } from './CoinbaseProvider.js';
import { SwissquoteProvider } from './SwissquoteProvider.js';
import { SyntheticProvider } from './SyntheticProvider.js';
import { OandaProvider } from './OandaProvider.js';

class ProviderRegistry {
  constructor() {
    this.providers = new Map();
    this.bybit = new BybitProvider();
    this.yahoo = new YahooProvider();
    this.binance = new BinanceProvider();
    this.coinbase = new CoinbaseProvider();
    this.swissquote = new SwissquoteProvider();
    this.synthetic = new SyntheticProvider(1337);
    this.oanda = new OandaProvider();

    this.register(this.bybit);
    this.register(this.yahoo);
    this.register(this.binance);
    this.register(this.coinbase);
    this.register(this.swissquote);
    if (process.env.ZERO_MOCK_MODE !== 'true') {
      this.register(this.synthetic);
    }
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
    if (sym === 'XRPUSD') return 'XRPUSDT';
    return sym;
  }

  isCryptoSymbol(symbol) {
    const sym = this.normalizeSymbol(symbol);
    return sym.endsWith('USDT') || sym.endsWith('USDC') || ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD'].includes(sym);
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

    if ((!bars || bars.length === 0) && this.isCryptoSymbol(sym) && primary !== this.coinbase) {
      bars = await this.coinbase.getHistoricalCandles({ symbol: sym, timeframe, limit });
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

    let alignedBars = (bars || []).map(b => (b.symbol !== sym ? { ...b, symbol: sym } : b));

    // Align Yahoo futures proxies (GC=F -> XAUUSD, SI=F -> XAGUSD) to real-time Spot Swissquote basis
    if ((sym === 'XAUUSD' || sym === 'XAGUSD') && alignedBars.length > 0 && alignedBars[alignedBars.length - 1].feed === 'yahoo-finance') {
      const spotQuote = await this.swissquote.fetchLatestQuote(sym).catch(() => null);
      const lastClose = Number(alignedBars[alignedBars.length - 1].close);
      if (spotQuote && Number.isFinite(spotQuote.price) && spotQuote.price > 0 && Number.isFinite(lastClose) && lastClose > 0) {
        const basis = spotQuote.price - lastClose;
        const relDiff = Math.abs(basis / spotQuote.price);
        if (relDiff > 0.0004 && relDiff < 0.05) {
          const roundP = (v) => Number((Number(v) + basis).toFixed(5));
          alignedBars = alignedBars.map(b => ({
            ...b,
            open: roundP(b.open),
            high: roundP(b.high),
            low: roundP(b.low),
            close: roundP(b.close),
            feed: 'swissquote-spot-aligned',
            basisAdjustedFrom: 'yahoo-finance'
          }));
        }
      }
    }

    return alignedBars;
  }

  syncWatchlistSubscription(symbol, action = 'add') {
    const sym = this.normalizeSymbol(symbol);
    if (!sym) return;
    const isCrypto = sym.endsWith('USDT') || sym.endsWith('USDC');

    if (action === 'add') {
      if (isCrypto) {
        this.bybit.subscribeSymbols([sym]);
        this.binance.subscribeSymbols([sym]);
        this.coinbase.subscribeSymbols([sym]);
      } else {
        if (this.swissquote.supportsSymbol(sym)) {
          this.swissquote.subscribeSymbols([sym]);
        }
        this.yahoo.subscribeSymbols([sym]);
      }
    } else if (action === 'remove') {
      this.bybit.unsubscribeSymbols([sym]);
      this.binance.unsubscribeSymbols([sym]);
      this.coinbase.unsubscribeSymbols([sym]);
      this.swissquote.unsubscribeSymbols([sym]);
      this.yahoo.unsubscribeSymbols([sym]);
    }
  }
}

export const providerRegistry = new ProviderRegistry();