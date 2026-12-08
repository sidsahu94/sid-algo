/**
 * EMA Observation Notification Service
 * Tracks creation, WebSocket dispatch, explicit client acknowledgement (DELIVERED_CLIENT),
 * read/unread state, sound triggers, and browser notification payloads independently of detection.
 */

import crypto from 'node:crypto';

const MAX_NOTIFICATIONS = 400;

export class EmaNotificationService {
  constructor({ db = null, broadcast = null } = {}) {
    this.db = db;
    this.broadcast = broadcast || (() => {});
    this.notifications = Array.isArray(db?.emaObserverNotifications) ? [...db.emaObserverNotifications] : [];
  }

  dispatch(eventRecord, config = {}) {
    if (!eventRecord) return null;
    if (config?.channels?.inApp === false && !config?.channels?.browser) return null;

    const id = `emanotif-${crypto.randomBytes(5).toString('hex')}`;
    const now = Date.now();
    const isConfirmed = eventRecord.state === 'CONFIRMED';
    const title = `${eventRecord.symbol} (${eventRecord.timeframe}) · ${eventRecord.eventType.replaceAll('_', ' ')}`;
    const body = `[${eventRecord.candleStatus} · ${eventRecord.state}] Price ${eventRecord.currentPrice}`
      + (Number.isFinite(eventRecord.ema10) ? ` | 10 EMA: ${eventRecord.ema10}` : '')
      + (Number.isFinite(eventRecord.ema200) ? ` | MAGNETIC LINE: ${eventRecord.ema200}` : '');

    const record = {
      id,
      eventId: eventRecord.id,
      symbol: eventRecord.symbol,
      timeframe: eventRecord.timeframe,
      eventType: eventRecord.eventType,
      state: eventRecord.state,
      candleStatus: eventRecord.candleStatus,
      title,
      message: body,
      createdAt: now,
      dispatchedAt: null,
      clientDeliveredAt: null,
      readAt: null,
      read: false,
      deliveryStatus: 'CREATED',
      playSound: Boolean(config?.channels?.sound),
      browserNotify: Boolean(config?.channels?.browser),
      urgency: isConfirmed || eventRecord.state === 'INVALIDATED' ? 'HIGH' : 'INFO',
      event: eventRecord
    };

    try {
      this.broadcast({
        type: 'ema_observer.alert',
        channel: 'alerts',
        symbol: eventRecord.symbol,
        timeframe: eventRecord.timeframe,
        data: record
      });
      record.dispatchedAt = Date.now();
      record.deliveryStatus = 'DISPATCHED_WS';
    } catch {
      record.deliveryStatus = 'DISPATCH_ERROR';
    }

    this.notifications.unshift(record);
    if (this.notifications.length > MAX_NOTIFICATIONS) {
      this.notifications.pop();
    }
    this._persist();
    return record;
  }

  acknowledgeDelivery(id) {
    const n = this.notifications.find((item) => item.id === id);
    if (!n) return null;
    n.clientDeliveredAt = Date.now();
    n.deliveryStatus = 'DELIVERED_CLIENT';
    this._persist();
    return n;
  }

  markRead(id) {
    const n = this.notifications.find((item) => item.id === id);
    if (!n) return null;
    n.read = true;
    n.readAt = Date.now();
    this._persist();
    return n;
  }

  markAllRead() {
    const now = Date.now();
    for (const n of this.notifications) {
      if (!n.read) {
        n.read = true;
        n.readAt = now;
      }
    }
    this._persist();
    return { readAll: true, unreadCount: 0 };
  }

  listNotifications(limit = 80) {
    return {
      unreadCount: this.notifications.filter((n) => !n.read).length,
      items: this.notifications.slice(0, Math.min(200, Math.max(1, Number(limit) || 80)))
    };
  }

  _persist() {
    if (!this.db) return;
    this.db.emaObserverNotifications = this.notifications.slice(0, MAX_NOTIFICATIONS);
    this.db._scheduleSnapshotSave?.();
  }
}
