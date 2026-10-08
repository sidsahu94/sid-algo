/**
 * Stage 2: Normalizer
 * Standardizes raw market ticks and klines into the canonical schema.
 */

import { getSymbolSpec } from '@trading-platform/shared';

export function normalizeTick(rawTick, feedId) {
  const symbol = rawTick.symbol.toUpperCase().replace(/[/_-]/g, '');
  const spec = getSymbolSpec(symbol);
  const price = Number(Number(rawTick.price).toFixed(spec.pricePrecision));

  return {
    symbol,
    feed: feedId || rawTick.feed || 'unknown',
    price,
    bid: rawTick.bid !== undefined ? Number(Number(rawTick.bid).toFixed(spec.pricePrecision)) : undefined,
    ask: rawTick.ask !== undefined ? Number(Number(rawTick.ask).toFixed(spec.pricePrecision)) : undefined,
    size: rawTick.size ? Number(rawTick.size) : 0,
    timestamp: typeof rawTick.timestamp === 'number' ? rawTick.timestamp : Date.now(),
    priceSide: rawTick.priceSide || (rawTick.bid && rawTick.ask ? 'bid_ask' : 'mid'),
    isSynthetic: Boolean(rawTick.isSynthetic)
  };
}

export function normalizeCandle(rawCandle, feedId) {
  const symbol = rawCandle.symbol.toUpperCase().replace(/[/_-]/g, '');
  const spec = getSymbolSpec(symbol);

  return {
    symbol,
    timeframe: rawCandle.timeframe || '1m',
    feed: feedId || rawCandle.feed || 'unknown',
    timestamp: Number(rawCandle.timestamp),
    closeTime: Number(rawCandle.closeTime || rawCandle.timestamp + 60000),
    open: Number(Number(rawCandle.open).toFixed(spec.pricePrecision)),
    high: Number(Number(rawCandle.high).toFixed(spec.pricePrecision)),
    low: Number(Number(rawCandle.low).toFixed(spec.pricePrecision)),
    close: Number(Number(rawCandle.close).toFixed(spec.pricePrecision)),
    volume: Number(rawCandle.volume || 0),
    tickCount: Number(rawCandle.tickCount || 0),
    state: rawCandle.state || 'CLOSED',
    priceSide: rawCandle.priceSide || 'mid',
    volumeType: rawCandle.volumeType || spec.volumeType,
    isSynthetic: Boolean(rawCandle.isSynthetic)
  };
}
