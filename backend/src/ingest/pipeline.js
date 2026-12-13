/**
 * Ingestion Pipeline Orchestrator
 * Connects Providers -> Safe Normalizer -> Validator -> Sequencer -> GapDetector -> Multi-TF CandleBuilder -> Store -> Analyst/Broker -> Gateway
 */

import { normalizeTick, normalizeCandle } from './Normalizer.js';
import { ingestionValidator } from './Validator.js';
import { sequencer } from './Sequencer.js';
import { gapDetector } from './GapDetector.js';
import { CandleBuilder } from './CandleBuilder.js';
import { dataHealthTracker } from './DataHealthTracker.js';
import { db } from '../database/db.js';

// Feeds that deliver authoritative exchange 1m klines. For these feeds the
// candle builder must not aggregate 1m (or HTF volume) from raw ticks, or the
// same volume gets counted twice and OHLC/volume flip-flops between sources.
const AUTHORITATIVE_1M_KLINE_FEEDS = new Set(['bybit-spot', 'binance-spot']);

export class IngestionPipeline {
  constructor(publishCallback, listeners = {}) {
    this.publish = publishCallback || (() => {});
    this.onTickHook = listeners.onTick || null;
    this.onCandleHook = listeners.onCandle || null;
    this.lastFormingBroadcast = new Map();

    this.candleBuilder = new CandleBuilder(
      (closedCandle) => this.handleCandleClosed(closedCandle),
      (formingCandle) => this.handleCandleForming(formingCandle),
      (revisedCandle) => this.handleCandleRevised(revisedCandle)
    );

    // Periodic wall-clock flush every 15s for illiquid sessions
    this.flushTimer = setInterval(() => {
      this.candleBuilder.flushExpired(Date.now());
    }, 15000);
    this.flushTimer.unref?.();
  }

  processRawEvent(rawEvent, feedId) {
    if (!rawEvent || typeof rawEvent !== 'object') return;
    if (rawEvent.type === 'tick') {
      this.processRawTick(rawEvent, feedId);
    } else if (rawEvent.type === 'candle') {
      this.processRawCandle(rawEvent, feedId);
    }
  }

  processRawTick(rawTick, feedId) {
    const tick = normalizeTick(rawTick, feedId);
    if (!tick) {
      ingestionValidator.validateTick(rawTick);
      return;
    }

    const valResult = ingestionValidator.validateTick(tick);
    if (!valResult.valid) return;
    if (valResult.suspect) {
      dataHealthTracker.recordOutlier(tick.symbol);
      tick.suspect = true;
    }

    const seqResult = sequencer.processTick(tick);
    if (!seqResult.accepted) return;

    const transport = (feedId === 'bybit-spot' || feedId === 'binance-spot' || feedId === 'coinbase-spot')
      ? 'WS'
      : (feedId === 'swissquote-bbo' ? 'STREAM' : 'POLL');
    dataHealthTracker.recordTick(tick.symbol, tick.timestamp, Date.now(), {
      isSynthetic: tick.isSynthetic,
      dataMode: tick.dataMode,
      transport,
      latencyEligible: tick.latencyEligible !== false,
      marketState: tick.marketState || null
    });

    if (seqResult.isLate) {
      // A late tick may only revise an already-closed older bucket in the
      // builder; it must never touch the live mark price or the newest bar.
      this._applyTickToBuilder(tick);
      return;
    }

    db.saveTick(tick);

    this.publish({
      type: 'tick',
      channel: 'ticks',
      symbol: tick.symbol,
      data: tick
    });

    if (this.onTickHook) {
      this.onTickHook(tick);
    }

    // Feeds with authoritative 1m klines own 1m OHLC and all HTF volume via
    // rollup; ticks only sharpen HTF price (open/high/low/close).
    if (!tick.suspect) {
      this._applyTickToBuilder(tick);
    }
  }

  _applyTickToBuilder(tick) {
    const authoritative = AUTHORITATIVE_1M_KLINE_FEEDS.has(tick.feed);
    this.candleBuilder.processTick(tick, {
      skip1mFromTicks: authoritative,
      volumeFromTicks: !authoritative
    });
  }

  processRawCandle(rawCandle, feedId) {
    const candle = normalizeCandle(rawCandle, feedId);
    if (!candle) {
      ingestionValidator.validateCandle(rawCandle);
      return;
    }

    const valResult = ingestionValidator.validateCandle(candle);
    if (!valResult.valid) return;

    if (valResult.suspect) {
      dataHealthTracker.recordOutlier(candle.symbol);
      candle.suspect = true;
    }

    const seqResult = sequencer.processCandle(candle);
    if (!seqResult.accepted) return;

    if (seqResult.prevTimestamp && candle.state === 'CLOSED') {
      const gap = gapDetector.evaluateGap(candle.symbol, candle.timeframe, seqResult.prevTimestamp, candle.timestamp);
      if (gap.isGap && !gap.isMarketHolidayOrWeekend) {
        dataHealthTracker.recordGap(candle.symbol, gap.missingBars);
      }
    }

    if (candle.state === 'CLOSED') {
      this.handleCandleClosed(candle);
      if (candle.timeframe === '1m') {
        this.candleBuilder.rollupFrom1mCandle(candle);
      }
    } else if (candle.state === 'REVISED') {
      this.handleCandleRevised(candle);
    } else {
      this.handleCandleForming(candle);
      if (candle.timeframe === '1m') {
        this.candleBuilder.rollupFrom1mCandle(candle);
      }
    }
  }

  handleCandleForming(formingCandle) {
    const clean = { ...formingCandle };
    delete clean._1mContrib;
    db.saveCandle(clean);

    // Conflate high-frequency forming WS broadcasts to <= 25 Hz (40ms) per symbol:tf
    const key = `${clean.symbol}:${clean.timeframe}`;
    const now = Date.now();
    const last = this.lastFormingBroadcast.get(key) || 0;
    if (now - last < 40) return;
    if (this.lastFormingBroadcast.size >= 500 && !this.lastFormingBroadcast.has(key)) {
      this.lastFormingBroadcast.delete(this.lastFormingBroadcast.keys().next().value);
    }
    this.lastFormingBroadcast.set(key, now);

    this.publish({
      type: 'candle.forming',
      channel: 'candle.forming',
      symbol: clean.symbol,
      timeframe: clean.timeframe,
      data: clean
    });
  }

  handleCandleClosed(closedCandle) {
    const clean = { ...closedCandle };
    delete clean._1mContrib;
    db.saveCandle(clean);

    this.publish({
      type: 'candle.closed',
      channel: 'candle.closed',
      symbol: clean.symbol,
      timeframe: clean.timeframe,
      data: clean
    });

    if (this.onCandleHook) {
      this.onCandleHook(clean);
    }
  }

  handleCandleRevised(revisedCandle) {
    const clean = { ...revisedCandle };
    delete clean._1mContrib;
    db.saveCandle(clean);

    this.publish({
      type: 'candle.revised',
      channel: 'candle.closed',
      symbol: clean.symbol,
      timeframe: clean.timeframe,
      data: clean
    });
  }

  close() {
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }
}
