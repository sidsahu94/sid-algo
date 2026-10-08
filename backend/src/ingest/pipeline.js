/**
 * Ingestion Pipeline Orchestrator
 * Connects Providers -> Normalizer -> Validator -> Sequencer -> CandleBuilder -> Store -> Gateway
 */

import { normalizeTick, normalizeCandle } from './Normalizer.js';
import { ingestionValidator } from './Validator.js';
import { sequencer } from './Sequencer.js';
import { CandleBuilder } from './CandleBuilder.js';
import { dataHealthTracker } from './DataHealthTracker.js';
import { db } from '../database/db.js';

export class IngestionPipeline {
  constructor(publishCallback) {
    this.publish = publishCallback || (() => {});

    this.candleBuilder = new CandleBuilder(
      (closedCandle) => this.handleCandleClosed(closedCandle),
      (formingCandle) => this.handleCandleForming(formingCandle)
    );
  }

  processRawEvent(rawEvent, feedId) {
    if (rawEvent.type === 'tick') {
      this.processRawTick(rawEvent, feedId);
    } else if (rawEvent.type === 'candle') {
      this.processRawCandle(rawEvent, feedId);
    }
  }

  processRawTick(rawTick, feedId) {
    const tick = normalizeTick(rawTick, feedId);
    const valResult = ingestionValidator.validateTick(tick);
    if (!valResult.valid) return;

    const seqResult = sequencer.processTick(tick);
    if (!seqResult.accepted) return;

    dataHealthTracker.recordTick(tick.symbol, tick.timestamp);
    db.saveTick(tick);

    // Publish tick to WebSocket clients
    this.publish({
      type: 'tick',
      channel: 'ticks',
      data: tick
    });

    // Advance CandleBuilder
    this.candleBuilder.processTick(tick);
  }

  processRawCandle(rawCandle, feedId) {
    const candle = normalizeCandle(rawCandle, feedId);
    const valResult = ingestionValidator.validateCandle(candle);
    if (!valResult.valid) return;

    if (valResult.suspect) {
      dataHealthTracker.recordOutlier(candle.symbol);
    }

    if (candle.state === 'CLOSED') {
      this.handleCandleClosed(candle);
    } else {
      this.handleCandleForming(candle);
    }
  }

  handleCandleForming(formingCandle) {
    this.publish({
      type: 'candle.forming',
      channel: 'candle.forming',
      data: formingCandle
    });
  }

  handleCandleClosed(closedCandle) {
    db.saveCandle(closedCandle);

    this.publish({
      type: 'candle.closed',
      channel: 'candle.closed',
      data: closedCandle
    });
  }
}
