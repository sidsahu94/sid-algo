import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SYMBOL_SPECS, TIMEFRAME_MS } from '@trading-platform/shared';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Deterministic Mulberry32 PRNG (fixed seed -> byte-identical fixtures across machines)
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SYMBOL_PROFILES = {
  BTCUSDT: { startPrice: 64200, volPct: 0.0035, prec: 2, seed: 101 },
  ETHUSDT: { startPrice: 3180, volPct: 0.0042, prec: 2, seed: 202 },
  SOLUSDT: { startPrice: 148.5, volPct: 0.0055, prec: 2, seed: 303 },
  XRPUSDT: { startPrice: 0.585, volPct: 0.0048, prec: 4, seed: 404 },
  EURUSD: { startPrice: 1.0842, volPct: 0.0007, prec: 5, seed: 505 },
  GBPUSD: { startPrice: 1.2695, volPct: 0.0008, prec: 5, seed: 606 },
  XAUUSD: { startPrice: 2740.0, volPct: 0.0018, prec: 2, seed: 707 }
};

export function generateDeterministicCandles(symbol, count = 160, timeframe = '5m') {
  const prof = SYMBOL_PROFILES[symbol] || { startPrice: 100, volPct: 0.002, prec: 2, seed: 999 };
  const rand = mulberry32(prof.seed);
  const stepMs = TIMEFRAME_MS[timeframe] || 300000;
  // Anchor in mid-month UTC (Wednesday 2026-01-14 08:00 UTC) for deterministic killzone/ORB alignment
  const startTs = Date.UTC(2026, 0, 14, 8, 0, 0);
  const candles = [];
  let price = prof.startPrice;

  for (let i = 0; i < count; i++) {
    const regimeShift = i >= 60 && i < 95 ? 1.8 : (i >= 95 && i < 120 ? 0.35 : 1.0); // Normal -> high vol -> low liquidity
    const drift = (i % 40 < 22 ? 0.0003 : -0.0002) * prof.startPrice;
    const shock = (rand() - 0.49) * price * prof.volPct * regimeShift;
    const open = Number(price.toFixed(prof.prec));
    const close = Number(Math.max(0.0001, open + drift * 0.25 + shock).toFixed(prof.prec));
    const wickUp = Math.abs(rand() * price * prof.volPct * 0.8 * regimeShift);
    const wickDn = Math.abs(rand() * price * prof.volPct * 0.8 * regimeShift);
    const high = Number((Math.max(open, close) + wickUp).toFixed(prof.prec));
    const low = Number(Math.max(0.00001, Math.min(open, close) - wickDn).toFixed(prof.prec));
    const ts = startTs + i * stepMs;
    const spec = SYMBOL_SPECS[symbol];
    const volume = Number(((800 + rand() * 1400) * regimeShift).toFixed(2));

    candles.push({
      symbol,
      timeframe,
      feed: 'deterministic-fixture',
      timestamp: ts,
      closeTime: ts + stepMs,
      open,
      high,
      low,
      close,
      volume,
      state: 'CLOSED',
      volumeType: spec?.volumeType || 'REAL',
      dataMode: 'HISTORICAL',
      isSynthetic: false
    });
    price = close;
  }
  return candles;
}

function writeJson(relPath, data) {
  const fullPath = path.join(__dirname, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, JSON.stringify(data, null, 2));
}

export function buildAllFixtures() {
  const liveTicks = [];

  for (const sym of Object.keys(SYMBOL_PROFILES)) {
    const series = generateDeterministicCandles(sym, 160, '5m');
    writeJson(`historical-candles/${sym}_5m.json`, series);
    const last = series[series.length - 1];
    const spec = SYMBOL_SPECS[sym];
    const spread = (spec?.tickSize || 0.01) * 5;
    liveTicks.push({
      symbol: sym,
      feed: 'fixture-feed',
      price: last.close,
      bid: Number((last.close - spread / 2).toFixed(spec?.pricePrecision ?? 2)),
      ask: Number((last.close + spread / 2).toFixed(spec?.pricePrecision ?? 2)),
      volume: last.volume,
      size: 1.5,
      side: 'buy',
      timestamp: last.closeTime,
      dataMode: 'LIVE',
      isSynthetic: false
    });
  }

  writeJson('market-data/live-ticks-sample.json', liveTicks);

  writeJson('orders/order-cases.json', {
    validMarketBuyBtc: {
      symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.1,
      entryPrice: 64200, stopLoss: 63200, takeProfit: 66200,
      idempotencyKey: 'fix_ord_btc_buy_01', environment: 'PAPER', confirmed: true
    },
    validLimitSellEth: {
      symbol: 'ETHUSDT', side: 'SELL', orderType: 'LIMIT', qty: 1.0,
      entryPrice: 3500, stopLoss: 3600, takeProfit: 3250,
      idempotencyKey: 'fix_ord_eth_lmt_02', environment: 'PAPER', confirmed: true
    },
    invertedStopLossRejected: {
      symbol: 'XAUUSD', side: 'BUY', orderType: 'MARKET', qty: 0.1,
      entryPrice: 2740, stopLoss: 2750, takeProfit: 2780,
      environment: 'PAPER', confirmed: true
    },
    unconfirmedRejected: {
      symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.1,
      entryPrice: 64200, stopLoss: 63200, takeProfit: 66200,
      confirmed: false
    },
    forgedLiveRejected: {
      symbol: 'BTCUSDT', side: 'BUY', orderType: 'MARKET', qty: 0.1,
      entryPrice: 64200, stopLoss: 63200, takeProfit: 66200,
      environment: 'LIVE', confirmed: true
    }
  });

  writeJson('positions/portfolio-snapshots.json', {
    baselineCash: 25000,
    openMultiPositions: [
      { id: 'pos-fix-1', symbol: 'XAUUSD', side: 'BUY', qty: 0.25, entryPrice: 2740.0, stopLoss: 2730.0, takeProfit: 2765.0, environment: 'PAPER' },
      { id: 'pos-fix-2', symbol: 'EURUSD', side: 'SELL', qty: 0.2, entryPrice: 1.0842, stopLoss: 1.0882, takeProfit: 1.0762, environment: 'PAPER' }
    ]
  });

  writeJson('strategies/strategy-presets.json', [
    {
      name: 'SMC Institutional Confluence v1',
      category: 'SMC_ICT',
      timeframe: '5m',
      minConfluence: 70,
      minRRR: 2.0,
      enabled: true
    },
    {
      name: 'NY ORB Momentum Breakout',
      category: 'ORB',
      timeframe: '15m',
      minConfluence: 65,
      minRRR: 1.8,
      enabled: true
    }
  ]);

  writeJson('trading-signals/signal-events.json', [
    {
      symbol: 'BTCUSDT',
      timeframe: '5m',
      barCloseTime: Date.UTC(2026, 0, 14, 12, 0, 0),
      evidenceList: [
        { group: 'STRUCTURE', strength: 0.9, direction: 'bull', text: 'Bullish BOS above swing high' },
        { group: 'LIQUIDITY', strength: 0.85, direction: 'bull', text: 'Sell-side sweep + reclaim' },
        { group: 'ZONES', strength: 0.85, direction: 'bull', text: 'Bullish Order Block mitigated' },
        { group: 'MTF', strength: 0.8, direction: 'bull', text: '1H structure aligned bullish' },
        { group: 'VOLUME', strength: 0.75, direction: 'bull', text: 'Expansion RVOL 1.8x' },
        { group: 'TREND_FILTER', strength: 0.8, direction: 'bull', text: 'Close above EMA20' }
      ],
      vetoes: []
    }
  ]);

  writeJson('news/calendar-and-rss.json', {
    highImpactEmbargoEvents: [
      { title: 'US Non-Farm Payrolls', country: 'USD', impact: 'High', dateOffsetMinutes: 10 },
      { title: 'ECB Main Refinancing Rate', country: 'EUR', impact: 'High', dateOffsetMinutes: 120 }
    ],
    sampleHeadlines: [
      { title: 'US Treasury yields edge higher ahead of FOMC minutes', source: 'MarketWire', publishedAt: Date.UTC(2026, 0, 14, 10, 0) },
      { title: 'Gold steady near key resistance as dollar consolidates', source: 'MetalDesk', publishedAt: Date.UTC(2026, 0, 14, 11, 0) }
    ]
  });

  writeJson('malformed-data/corrupt-inputs.json', {
    nanPriceTick: { symbol: 'BTCUSDT', price: NaN, timestamp: 1768380000000 },
    negativePriceTick: { symbol: 'BTCUSDT', price: -500, timestamp: 1768380000000 },
    invertedSpreadTick: { symbol: 'EURUSD', price: 1.0842, bid: 1.0850, ask: 1.0830, timestamp: 1768380000000 },
    highLessThanLowCandle: { symbol: 'XAUUSD', timeframe: '5m', timestamp: 1768380000000, open: 2740, high: 2735, low: 2745, close: 2740, volume: 100 },
    openOutOfBoundsCandle: { symbol: 'ETHUSDT', timeframe: '5m', timestamp: 1768380000000, open: 3300, high: 3200, low: 3150, close: 3180, volume: 50 },
    negativeVolumeCandle: { symbol: 'SOLUSDT', timeframe: '5m', timestamp: 1768380000000, open: 148, high: 150, low: 147, close: 149, volume: -10 },
    futureDriftCandle: { symbol: 'BTCUSDT', timeframe: '5m', timestamp: Date.UTC(2099, 0, 1), open: 64000, high: 64100, low: 63900, close: 64050, volume: 10 },
    xssString: '<script>alert(1)</script>',
    sqlInjectionString: "BTCUSDT'; DROP TABLE app_snapshots; --",
    pathTraversalString: '../../.env'
  });

  return { generatedSymbols: Object.keys(SYMBOL_PROFILES).length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const res = buildAllFixtures();
  console.log(`Generated deterministic test fixtures for ${res.generatedSymbols} supported symbols.`);
}
