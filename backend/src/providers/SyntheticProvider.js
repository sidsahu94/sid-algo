/**
 * Deterministic Synthetic Market Data Generator (Test / Opt-In Demo / Replay Seed ONLY)
 * Never injected silently on live failures unless ENABLE_SYNTHETIC_FALLBACK=true or explicit allowSynthetic=true.
 */

import { MarketDataProvider } from './MarketDataProvider.js';
import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Mulberry32 PRNG (deterministic 32-bit unsigned arithmetic, zero 2^53 overflow)
class Mulberry32 {
  constructor(seed = 42) {
    this.state = (Number(seed) || 42) >>> 0;
  }

  nextFloat() {
    let t = (this.state += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  nextGaussian() {
    const u1 = Math.max(1e-7, this.nextFloat());
    const u2 = this.nextFloat();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  }
}

const BASE_PRICES = {
  XAUUSD: 2650.50,
  EURUSD: 1.0850,
  GBPUSD: 1.3020,
  USDJPY: 148.80,
  AUDUSD: 0.6720,
  USDCAD: 1.3580,
  BTCUSDT: 68500.0,
  ETHUSDT: 2640.0,
  SOLUSDT: 155.0,
  BNBUSDT: 585.0,
  XRPUSDT: 0.62,
  AAPL: 225.0,
  NVDA: 132.0,
  TSLA: 245.0,
  MSFT: 425.0,
  SPY: 575.0,
  QQQ: 495.0
};

export class SyntheticProvider extends MarketDataProvider {
  constructor(seed = 1337) {
    super('synthetic-demo', 'Deterministic Synthetic Generator (Opt-In Only)');
    this.rng = new Mulberry32(seed);
    this.subscribers = new Set();
    this.subscribedSymbols = new Set();
    this.timer = null;
    this.currentPrices = { ...BASE_PRICES };
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['CRYPTO', 'FOREX', 'COMMODITY_METALS', 'EQUITY'],
      timeframes: ['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: false,
      delayMinutes: 0,
      volumeType: 'tick',
      hasBidAsk: true,
      hasTrades: true,
      streaming: 'poll',
      maxHistoryBars: 5000,
      rateLimit: { requests: 100000, perMs: 1000 },
      symbolMap: Object.keys(BASE_PRICES).reduce((acc, k) => { acc[k] = k; return acc; }, {})
    };
  }

  async healthCheck() {
    return { healthy: true, synthetic: true, latencyMs: 1 };
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200 }) {
    const cleanSym = String(symbol || 'BTCUSDT').toUpperCase().replace(/[/_-]/g, '');
    const spec = getSymbolSpec(cleanSym);
    const base = BASE_PRICES[cleanSym] || 100.0;
    const intervalMs = TIMEFRAME_MS[timeframe] || 60000;
    const now = Math.floor(Date.now() / intervalMs) * intervalMs;

    const candles = [];
    let price = base;
    const localRNG = new Mulberry32(hashSeed(`${cleanSym}:${timeframe}`));
    const volScale = Math.sqrt(intervalMs / 60000);

    for (let i = limit - 1; i >= 0; i--) {
      const ts = now - (i * intervalMs);
      const shock = localRNG.nextGaussian() * (spec.tickSize * 15 * volScale);
      const open = price;
      const close = Math.max(spec.tickSize, open + shock);
      const high = Math.max(open, close) + Math.abs(localRNG.nextGaussian() * spec.tickSize * 8 * volScale);
      const low = Math.min(open, close) - Math.abs(localRNG.nextGaussian() * spec.tickSize * 8 * volScale);
      const volume = Math.floor(50 + localRNG.nextFloat() * 200);

      price = close;

      candles.push({
        symbol: cleanSym,
        timeframe,
        timestamp: ts,
        closeTime: ts + intervalMs,
        open: Number(open.toFixed(spec.pricePrecision)),
        high: Number(high.toFixed(spec.pricePrecision)),
        low: Number(low.toFixed(spec.pricePrecision)),
        close: Number(close.toFixed(spec.pricePrecision)),
        volume,
        tickCount: volume * 2,
        feed: this.id,
        priceSide: 'mid',
        volumeType: 'TICK',
        dataMode: 'SYNTHETIC',
        state: 'CLOSED',
        isSynthetic: true
      });
    }

    return candles;
  }

  subscribe({ symbols = ['XAUUSD', 'EURUSD'], onData }) {
    this.subscribers.add(onData);
    symbols.forEach(s => {
      const clean = String(s || '').toUpperCase().replace(/[/_-]/g, '');
      if (clean) this.subscribedSymbols.add(clean);
    });

    if (!this.timer) {
      this.timer = setInterval(() => {
        for (const sym of this.subscribedSymbols) {
          const spec = getSymbolSpec(sym);
          const current = this.currentPrices[sym] || BASE_PRICES[sym] || 100;
          const delta = this.rng.nextGaussian() * (spec.tickSize * 4);
          const newPrice = Number(Math.max(spec.tickSize, current + delta).toFixed(spec.pricePrecision));
          this.currentPrices[sym] = newPrice;

          const spread = spec.tickSize * 2;
          const tick = {
            type: 'tick',
            symbol: sym,
            price: newPrice,
            bid: Number((newPrice - spread / 2).toFixed(spec.pricePrecision)),
            ask: Number((newPrice + spread / 2).toFixed(spec.pricePrecision)),
            timestamp: Date.now(),
            feed: this.id,
            dataMode: 'SYNTHETIC',
            isSynthetic: true
          };

          for (const sub of this.subscribers) {
            sub(tick);
          }
        }
      }, 1000);
      this.timer.unref?.();
    }

    return () => {
      this.subscribers.delete(onData);
      if (this.subscribers.size === 0 && this.timer) {
        clearInterval(this.timer);
        this.timer = null;
      }
    };
  }
}
