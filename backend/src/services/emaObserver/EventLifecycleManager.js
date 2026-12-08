/**
 * Event Lifecycle Manager & Alert Deduplication Service
 * Enforces structured event states (DETECTED, FORMING, CONFIRMED, FAILED, INVALIDATED, EXPIRED),
 * links follow-through updates to parent events, and prevents duplicate notifications on the same candle.
 */

import crypto from 'node:crypto';
import { TIMEFRAME_MS } from '@trading-platform/shared';
import { FollowThroughAnalyzer } from '@trading-platform/engine';

const MAX_EVENTS = 1000;
const MAX_DEDUP_KEYS = 4000;

export class AlertDeduplicationService {
  constructor() {
    this.seenKeys = new Set();
    this.cooldowns = new Map();
  }

  shouldEmit({ symbol, timeframe, eventType, candleOpenTimestamp, state, cooldownMs = 0, nowMs = Date.now() }) {
    const exactKey = `${symbol}:${timeframe}:${eventType}:${candleOpenTimestamp}:${state}`;
    if (this.seenKeys.has(exactKey)) {
      return { allowed: false, reason: 'DUPLICATE_CANDLE_EVENT' };
    }

    if (cooldownMs > 0) {
      const cdKey = `${symbol}:${timeframe}:${eventType}:${state}`;
      const lastTs = this.cooldowns.get(cdKey) || 0;
      if (nowMs - lastTs < cooldownMs) {
        return { allowed: false, reason: 'COOLDOWN_ACTIVE' };
      }
      this.cooldowns.set(cdKey, nowMs);
      if (this.cooldowns.size > 2000) {
        const oldest = this.cooldowns.keys().next().value;
        this.cooldowns.delete(oldest);
      }
    }

    this.seenKeys.add(exactKey);
    if (this.seenKeys.size > MAX_DEDUP_KEYS) {
      const oldestKey = this.seenKeys.values().next().value;
      this.seenKeys.delete(oldestKey);
    }
    return { allowed: true };
  }
}

export class EventLifecycleManager {
  constructor(db = null) {
    this.db = db;
    this.events = Array.isArray(db?.emaObserverEvents) ? [...db.emaObserverEvents] : [];
    this.eventsById = new Map(this.events.map((e) => [e.id, e]));
    this.followThrough = new FollowThroughAnalyzer();
  }

  recordEvent(rawEvent) {
    const id = rawEvent.id || `emaevt-${crypto.randomBytes(5).toString('hex')}`;
    const eventTimestamp = rawEvent.eventTimestamp || Date.now();
    const record = {
      id,
      strategyOwner: 'SHUBHAM GADEKAR',
      strategyName: '10 EMA REJECTION + 200 EMA MAGNETIC LINE',
      symbol: rawEvent.symbol,
      timeframe: rawEvent.timeframe,
      currentPrice: rawEvent.currentPrice,
      ema10: rawEvent.ema10 ?? null,
      ema200: rawEvent.ema200 ?? null,
      dist10Abs: rawEvent.dist10Abs ?? null,
      dist10Pct: rawEvent.dist10Pct ?? null,
      dist200Abs: rawEvent.dist200Abs ?? null,
      dist200Pct: rawEvent.dist200Pct ?? null,
      dist200Ticks: rawEvent.dist200Ticks ?? null,
      eventType: rawEvent.eventType,
      category: rawEvent.category || '10EMA',
      classification: rawEvent.classification || rawEvent.eventType,
      candleBehaviour: rawEvent.candleBehaviour || null,
      state: rawEvent.state || 'DETECTED',
      eventTimestamp,
      candleOpenTimestamp: rawEvent.candleOpenTimestamp,
      candleCloseTimestamp: rawEvent.candleCloseTimestamp || null,
      candleStatus: rawEvent.candleStatus || 'CLOSED',
      confirmationDetails: rawEvent.confirmationDetails || '',
      dataFeedStatus: rawEvent.dataFeedStatus || 'LIVE',
      marketRegime: rawEvent.marketRegime || 'DIRECTIONAL',
      sidewaysFilterStatus: rawEvent.sidewaysFilterStatus || 'NORMAL',
      interactionState: rawEvent.interactionState || null,
      deliveryState: rawEvent.deliveryState || 'DELIVERED', // DELIVERED | SUPPRESSED | DUPLICATE | EXPIRED
      suppressionReason: rawEvent.suppressionReason || null,
      parentEventId: rawEvent.parentEventId || null,
      rejectionDirection: rawEvent.rejectionDirection || null,
      invalidationLevel: rawEvent.invalidationLevel ?? null,
      continuationLevel: rawEvent.continuationLevel ?? null,
      emaReference: rawEvent.emaReference ?? null,
      followThroughResolved: Boolean(rawEvent.followThroughResolved),
      lifecycleHistory: [
        {
          state: rawEvent.state || 'DETECTED',
          timestamp: eventTimestamp,
          candleStatus: rawEvent.candleStatus || 'CLOSED',
          details: rawEvent.confirmationDetails || ''
        }
      ]
    };

    // If a FORMING event transitions on the same candle & eventType to CONFIRMED/FAILED, link parent cleanly
    const priorForming = this.events.find((e) =>
      e.symbol === record.symbol
      && e.timeframe === record.timeframe
      && e.eventType === record.eventType
      && e.candleOpenTimestamp === record.candleOpenTimestamp
      && (e.state === 'FORMING' || e.state === 'DETECTED')
      && record.state === 'CONFIRMED'
    );
    if (priorForming) {
      record.parentEventId = priorForming.id;
      priorForming.lifecycleHistory.push({
        state: 'CONFIRMED',
        timestamp: eventTimestamp,
        candleStatus: record.candleStatus,
        details: `Upgraded to confirmed event ${record.id}`
      });
    }

    this.events.unshift(record);
    this.eventsById.set(record.id, record);
    if (this.events.length > MAX_EVENTS) {
      const removed = this.events.pop();
      if (removed) this.eventsById.delete(removed.id);
    }

    this._persist();
    return record;
  }

  /**
   * Resolves pending rejection/breakout follow-through & expires stale unconfirmed FORMING bars
   * whenever a closed candle arrives for (symbol, timeframe).
   */
  processClosedCandleUpdates({ symbol, timeframe, closedCandle, ema10, ema200, config }) {
    if (!closedCandle || closedCandle.state === 'FORMING') return [];
    const emitted = [];
    const stepMs = TIMEFRAME_MS[timeframe] || 300000;
    const maxWindowBars = Number(config?.followThroughWindowBars) || 3;

    // 1. Expire old FORMING events whose candle has already passed without close confirmation
    for (const evt of this.events) {
      if (evt.symbol !== symbol || evt.timeframe !== timeframe) continue;
      if (evt.state === 'FORMING' && evt.candleOpenTimestamp < closedCandle.timestamp) {
        const hasConfirmedSibling = this.events.some((other) =>
          other.symbol === symbol
          && other.timeframe === timeframe
          && other.candleOpenTimestamp === evt.candleOpenTimestamp
          && other.eventType === evt.eventType
          && other.state === 'CONFIRMED'
        );
        if (!hasConfirmedSibling) {
          evt.state = 'EXPIRED';
          evt.deliveryState = 'EXPIRED';
          evt.lifecycleHistory.push({
            state: 'EXPIRED',
            timestamp: Date.now(),
            candleStatus: 'CLOSED',
            details: 'Intrabar forming condition did not hold at candle close.'
          });
        }
      }
    }

    // 2. Check pending closed rejection / potential events for follow-through or invalidation
    if (config?.enableFollowThrough !== false) {
      for (const evt of this.events) {
        if (evt.symbol !== symbol || evt.timeframe !== timeframe) continue;
        if (evt.followThroughResolved) continue;
        if (evt.candleOpenTimestamp >= closedCandle.timestamp) continue;
        const isTrackableRejection = evt.eventType.includes('REJECTION') && (evt.state === 'CONFIRMED' || evt.state === 'DETECTED');
        if (!isTrackableRejection) continue;

        const barsElapsed = Math.max(1, Math.round((closedCandle.timestamp - evt.candleOpenTimestamp) / stepMs));
        const refEma = evt.category === 'MAGNETIC_LINE' ? ema200 : ema10;
        const outcome = this.followThrough.evaluatePending({
          parentEvent: evt,
          closedCandle,
          emaValue: refEma,
          barsElapsed,
          maxWindowBars
        });
        if (!outcome) continue;

        evt.followThroughResolved = true;
        evt.lifecycleHistory.push({
          state: outcome.state,
          timestamp: Date.now(),
          candleStatus: 'CLOSED',
          details: outcome.details
        });

        const enabledOutcome = outcome.eventType === 'FAILED_REJECTION'
          ? config?.enableFailedRejection !== false
          : config?.enableFollowThrough !== false;

        if (enabledOutcome) {
          emitted.push(this.recordEvent({
            symbol,
            timeframe,
            currentPrice: closedCandle.close,
            ema10,
            ema200,
            dist10Abs: Number.isFinite(ema10) ? Math.abs(closedCandle.close - ema10) : null,
            dist10Pct: Number.isFinite(ema10) ? ((closedCandle.close - ema10) / ema10) * 100 : null,
            dist200Abs: Number.isFinite(ema200) ? Math.abs(closedCandle.close - ema200) : null,
            dist200Pct: Number.isFinite(ema200) ? ((closedCandle.close - ema200) / ema200) * 100 : null,
            eventType: outcome.eventType,
            category: outcome.category,
            classification: outcome.eventType,
            state: outcome.state,
            candleOpenTimestamp: closedCandle.timestamp,
            candleCloseTimestamp: closedCandle.closeTime || (closedCandle.timestamp + stepMs),
            candleStatus: 'CLOSED',
            confirmationDetails: outcome.details,
            dataFeedStatus: evt.dataFeedStatus || 'LIVE',
            parentEventId: evt.id,
            followThroughResolved: true
          }));
        }
      }
    }

    this._persist();
    return emitted;
  }

  getEventById(id) {
    const evt = this.eventsById.get(id);
    if (!evt) return null;
    const children = this.events.filter((e) => e.parentEventId === evt.id);
    const parent = evt.parentEventId ? (this.eventsById.get(evt.parentEventId) || null) : null;
    return { ...evt, parentEvent: parent, followThroughEvents: children };
  }

  queryEvents({ symbol = null, timeframe = null, category = 'ALL', emaType = 'ALL', regime = 'ALL', deliveryState = 'ALL', state = 'ALL', dateFrom = null, dateTo = null, limit = 100 } = {}) {
    let list = this.events;
    if (symbol && symbol !== 'ALL') {
      list = list.filter((e) => e.symbol === symbol);
    }
    if (timeframe && timeframe !== 'ALL') {
      list = list.filter((e) => e.timeframe === timeframe);
    }
    if (category && category !== 'ALL') {
      list = list.filter((e) => e.category === category);
    }
    if (emaType && emaType !== 'ALL') {
      list = list.filter((e) => (emaType === 'MAGNETIC_LINE' ? e.category === 'MAGNETIC_LINE' : e.category === '10EMA'));
    }
    if (regime && regime !== 'ALL') {
      list = list.filter((e) => e.marketRegime === regime);
    }
    if (deliveryState && deliveryState !== 'ALL') {
      list = list.filter((e) => (e.deliveryState || 'DELIVERED') === deliveryState);
    }
    if (state && state !== 'ALL') {
      if (state === 'FAILED_OR_INVALIDATED') {
        list = list.filter((e) => e.state === 'FAILED' || e.state === 'INVALIDATED');
      } else {
        list = list.filter((e) => e.state === state);
      }
    }
    if (Number.isFinite(Number(dateFrom)) && Number(dateFrom) > 0) {
      list = list.filter((e) => e.eventTimestamp >= Number(dateFrom));
    }
    if (Number.isFinite(Number(dateTo)) && Number(dateTo) > 0) {
      list = list.filter((e) => e.eventTimestamp <= Number(dateTo));
    }
    return list.slice(0, Math.min(500, Math.max(1, Number(limit) || 100)));
  }

  _persist() {
    if (!this.db) return;
    this.db.emaObserverEvents = this.events.slice(0, MAX_EVENTS);
    this.db._scheduleSnapshotSave?.();
  }
}
