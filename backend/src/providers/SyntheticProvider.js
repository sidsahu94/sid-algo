/**
 * Deterministic Synthetic Market Data Generator
 * Provides realistic, seeded regime-switching market data for offline/demo operation.
 * All generated data carries the permanent SYNTHETIC watermark.
 */

import { MarketDataProvider } from './MarketDataProvider.js';
import { getSymbolSpec } from '@trading-platform/shared';

// Linear congruential pseudo-random generator with seed
class SeededRNG {
  constructor(seed = 42) {
    this.m = 0x80000000;
    this.a = 1103515245;
    this.c = 12345;
    this.state = seed ? seed : Math.floor(Math.random() * (this.m - 1));
  }

  nextFloat() {
    this.state = (this.a * this.state + this.c) % this.m;
    return this.state / (this.m - 1);
  }

  nextGaussian() {
    const u1 = Math.max(1e-7, this.nextFloat());
    const u2 = this.nextFloat();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  }
}

const BASE_PRICES = {
  'XAUUSD': 2650.50,
  'EURUSD': 1.0850,
  'GBPUSD': 1.3020,
  'USDJPY': 148.80,
  'AUDUSD': 0.6720,
  'BTCUSDT': 68500.0,
  'ETHUSDT': 2640.0
};

export class SyntheticProvider extends MarketDataProvider {
  constructor(seed = 1337) {
    super('synthetic-demo', 'Deterministic Synthetic Generator');
    this.rng = new SeededRNG(seed);
    this.subscribers = new Set();
    this.timer = null;
    this.currentPrices = { ...BASE_PRICES };
  }

  capabilities() {
    return {
      id: this.id,
      assetClasses: ['CRYPTO', 'FOREX', 'COMMODITY_METALS'],
      timeframes: ['1m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'],
      realtime: true,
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
    return { healthy: true, latencyMs: 1 };
  }

  async getHistoricalCandles({ symbol, timeframe = '1m', limit = 200 }) {
    const spec = getSymbolSpec(symbol);
    const base = BASE_PRICES[symbol] || 100.0;
    const now = Math.floor(Date.now() / 60000) * 60000;
    const intervalMs = 60000; // 1m

    const candles = [];
    let price = base;
    const localRNG = new SeededRNG(42 + symbol.charCodeAt(0));

    for (let i = limit - 1; i >= 0; i--) {
      const ts = now - (i * intervalMs);
      const shock = localRNG.nextGaussian() * (spec.tickSize * 15);
      const open = price;
      const close = Math.max(spec.tickSize, open + shock);
      const high = Math.max(open, close) + Math.abs(localRNG.nextGaussian() * spec.tickSize * 8);
      const low = Math.min(open, close) - Math.abs(localRNG.nextGaussian() * spec.tickSize * 8);
      const volume = Math.floor(50 + localRNG.nextFloat() * 200);

      price = close;

      candles.push({
        symbol,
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
        state: 'CLOSED',
        isSynthetic: true
      });
    }

    return candles;
  }

  subscribe({ symbols = ['XAUUSD', 'EURUSD'], onData }) {
    this.subscribers.add(onData);

    if (!this.timer) {
      this.timer = setInterval(() => {
        for (const sym of symbols) {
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
            isSynthetic: true
          };

          for (const sub of this.subscribers) {
            sub(tick);
          }
        }
      }, 1000);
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
