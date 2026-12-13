/**
 * Stage 2: Normalizer
 * Standardizes raw market ticks and klines into the canonical schema without crashing or zeroing sub-dollar tokens.
 */

import { getSymbolSpec, SYMBOL_SPECS, TIMEFRAME_MS } from '@trading-platform/shared';

function resolvePrecision(symbol, rawPrice) {
  const known = SYMBOL_SPECS[symbol];
  if (known) return known.pricePrecision;
  const n = Number(rawPrice);
  if (!Number.isFinite(n) || n <= 0) return 4;
  if (n < 0.01) return 6;
  if (n < 1) return 5;
  if (n < 20) return 4;
  return 2;
}

export function normalizeTick(rawTick, feedId) {
  if (!rawTick || typeof rawTick !== 'object' || typeof rawTick.symbol !== 'string') {
    return null;
  }
  const symbol = rawTick.symbol.toUpperCase().replace(/[/_-]/g, '');
  if (!symbol) return null;

  const prec = resolvePrecision(symbol, rawTick.price);
  const rawNumPrice = Number(rawTick.price);
  const price = Number.isFinite(rawNumPrice) ? Number(rawNumPrice.toFixed(prec)) : NaN;

  const rawBid = rawTick.bid !== undefined && rawTick.bid !== null ? Number(rawTick.bid) : undefined;
  const rawAsk = rawTick.ask !== undefined && rawTick.ask !== null ? Number(rawTick.ask) : undefined;
  const hasRealBidAsk = Number.isFinite(rawBid) && Number.isFinite(rawAsk) && rawBid > 0 && rawAsk > 0 && rawAsk > rawBid;

  const ts = typeof rawTick.timestamp === 'number' && Number.isFinite(rawTick.timestamp)
    ? rawTick.timestamp
    : Date.now();

  return {
    symbol,
    feed: feedId || rawTick.feed || 'unknown',
    price,
    bid: Number.isFinite(rawBid) ? Number(rawBid.toFixed(prec)) : undefined,
    ask: Number.isFinite(rawAsk) ? Number(rawAsk.toFixed(prec)) : undefined,
    prevClose: rawTick.prevClose !== undefined && rawTick.prevClose !== null && Number.isFinite(Number(rawTick.prevClose))
      ? Number(rawTick.prevClose)
      : undefined,
    changePct: rawTick.changePct !== undefined && rawTick.changePct !== null && Number.isFinite(Number(rawTick.changePct))
      ? Number(rawTick.changePct)
      : undefined,
    volume: rawTick.volume24h ?? rawTick.volume ?? undefined,
    size: Number.isFinite(Number(rawTick.size)) ? Number(rawTick.size) : 0,
    side: rawTick.side || undefined,
    timestamp: ts,
    observedAt: Number.isFinite(Number(rawTick.observedAt)) ? Number(rawTick.observedAt) : ts,
    priceSide: rawTick.priceSide || (hasRealBidAsk ? 'bid_ask' : 'last'),
    dataMode: rawTick.dataMode || (rawTick.isSynthetic ? 'SYNTHETIC' : 'LIVE'),
    isSynthetic: Boolean(rawTick.isSynthetic),
    latencyEligible: rawTick.latencyEligible !== false,
    marketState: rawTick.marketState || null,
    precision: prec
  };
}

export function normalizeCandle(rawCandle, feedId) {
  if (!rawCandle || typeof rawCandle !== 'object' || typeof rawCandle.symbol !== 'string') {
    return null;
  }
  const symbol = rawCandle.symbol.toUpperCase().replace(/[/_-]/g, '');
  if (!symbol) return null;

  const spec = getSymbolSpec(symbol);
  const prec = resolvePrecision(symbol, rawCandle.close ?? rawCandle.open);
  const tf = rawCandle.timeframe || '1m';
  const stepMs = TIMEFRAME_MS[tf] || 60000;
  const ts = Number(rawCandle.timestamp);
  const rawCloseTs = (rawCandle.closeTime !== undefined && rawCandle.closeTime !== null && rawCandle.closeTime !== '')
    ? Number(rawCandle.closeTime)
    : NaN;
  const canonicalClose = Number.isFinite(ts) ? (ts + stepMs) : NaN;
  // Normalize 1ms-inclusive closeTime (e.g. Binance bar[6] = ts + stepMs - 1) canonically to ts + stepMs
  const normalizedClose = Number.isFinite(rawCloseTs) && rawCloseTs > 0
    ? (Number.isFinite(canonicalClose) && Math.abs(rawCloseTs - canonicalClose) <= 2 ? canonicalClose : rawCloseTs)
    : canonicalClose;

  return {
    symbol,
    timeframe: tf,
    feed: feedId || rawCandle.feed || 'unknown',
    timestamp: Number.isFinite(ts) ? ts : NaN,
    closeTime: normalizedClose,
    open: Number.isFinite(Number(rawCandle.open)) ? Number(Number(rawCandle.open).toFixed(prec)) : NaN,
    high: Number.isFinite(Number(rawCandle.high)) ? Number(Number(rawCandle.high).toFixed(prec)) : NaN,
    low: Number.isFinite(Number(rawCandle.low)) ? Number(Number(rawCandle.low).toFixed(prec)) : NaN,
    close: Number.isFinite(Number(rawCandle.close)) ? Number(Number(rawCandle.close).toFixed(prec)) : NaN,
    volume: Number.isFinite(Number(rawCandle.volume)) ? Number(rawCandle.volume) : 0,
    tickCount: Number.isFinite(Number(rawCandle.tickCount)) ? Number(rawCandle.tickCount) : 0,
    state: rawCandle.state || 'CLOSED',
    priceSide: rawCandle.priceSide || 'last',
    volumeType: rawCandle.volumeType || spec.volumeType,
    dataMode: rawCandle.dataMode || (rawCandle.isSynthetic ? 'SYNTHETIC' : 'LIVE'),
    isSynthetic: Boolean(rawCandle.isSynthetic)
  };
}
