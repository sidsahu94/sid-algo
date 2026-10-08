/**
 * Multi-Channel Alerting Engine & Rules DSL (Section 15)
 * 
 * Evaluates user-defined alert rules on candle closes or market events,
 * enforces deduplication, cooldowns, and blackout embargo muting,
 * and records delivery telemetry across In-App, Webhook, and simulated channels.
 */

import crypto from 'node:crypto';

export class AlertService {
  constructor(calendarService = null) {
    this.calendarService = calendarService;
    this.rules = new Map();
    this.notifications = [];
    this.deliveryLogs = [];
    this.cooldowns = new Map(); // key -> lastTriggerTimestamp
  }

  /**
   * Registers a new alert rule.
   */
  createRule(rule) {
    const id = rule.id || `rule-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const newRule = {
      id,
      name: rule.name || 'Unnamed Alert',
      enabled: rule.enabled !== false,
      symbol: rule.symbol || 'ANY',
      timeframe: rule.timeframe || '1m',
      channels: rule.channels || ['IN_APP'],
      urgency: rule.urgency || 'MEDIUM', // LOW, MEDIUM, HIGH, CRITICAL
      soundFile: rule.soundFile || 'chime.mp3',
      muteDuringBlackout: rule.muteDuringBlackout !== false,
      cooldownMinutes: Number(rule.cooldownMinutes) || 0,
      oneShot: Boolean(rule.oneShot),
      conditions: rule.conditions || [], // [{ field: 'confluenceScore', operator: '>=', value: 75 }]
      logic: rule.logic || 'AND', // AND | OR
      template: rule.template || 'Alert triggered for {{symbol}}: price at {{price}}',
      createdAt: Date.now()
    };
    this.rules.set(id, newRule);
    return newRule;
  }

  getRules() {
    return Array.from(this.rules.values());
  }

  getRule(id) {
    return this.rules.get(id) || null;
  }

  deleteRule(id) {
    return this.rules.delete(id);
  }

  /**
   * Evaluates conditions against context (candle, features, signal).
   */
  _evaluateConditions(rule, context) {
    if (!rule.conditions || rule.conditions.length === 0) return true;

    const results = rule.conditions.map(cond => {
      const actual = context[cond.field];
      if (actual === undefined || actual === null) return false;

      switch (cond.operator) {
        case '>=': return actual >= cond.value;
        case '<=': return actual <= cond.value;
        case '>': return actual > cond.value;
        case '<': return actual < cond.value;
        case '==':
        case '===': return actual === cond.value;
        case '!=': return actual !== cond.value;
        default: return false;
      }
    });

    if (rule.logic === 'OR') {
      return results.some(Boolean);
    }
    return results.every(Boolean);
  }

  /**
   * Renders templated message.
   */
  _renderTemplate(template, context) {
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      return context[key] !== undefined ? context[key] : `{{${key}}}`;
    });
  }

  /**
   * Evaluates active rules on a candle or market event.
   * @param {Object} context { symbol, timeframe, price, confluenceScore, rsi, timestamp, ... }
   */
  evaluate(context) {
    const firedAlerts = [];
    const now = context.timestamp || Date.now();

    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;
      if (rule.symbol !== 'ANY' && rule.symbol !== context.symbol) continue;
      if (rule.timeframe && context.timeframe && rule.timeframe !== context.timeframe) continue;

      // 1. Check blackout embargo muting
      if (rule.muteDuringBlackout && this.calendarService) {
        const baseCur = (context.symbol && context.symbol.length >= 6) ? context.symbol.slice(0, 3) : 'USD';
        const quoteCur = (context.symbol && context.symbol.length >= 6) ? context.symbol.slice(3, 6) : 'USD';
        const baseEmbargo = this.calendarService.checkEmbargo(now, baseCur);
        const quoteEmbargo = this.calendarService.checkEmbargo(now, quoteCur);
        const embargo = baseEmbargo.active ? baseEmbargo : quoteEmbargo;

        if (embargo.active) {
          this.deliveryLogs.push({
            ruleId: rule.id,
            symbol: context.symbol,
            timestamp: now,
            status: 'MUTED_BLACKOUT',
            reason: `Muted due to ${embargo.event.event} blackout`
          });
          continue;
        }
      }

      // 2. Cooldown and deduplication
      const cooldownMs = rule.cooldownMinutes * 60000;
      if (this.cooldowns.has(rule.id) && cooldownMs > 0) {
        const lastTrigger = this.cooldowns.get(rule.id);
        if ((now - lastTrigger) < cooldownMs) {
          continue;
        }
      }

      // 3. Condition check
      const matches = this._evaluateConditions(rule, context);
      if (!matches) continue;

      // 4. Fire alert
      this.cooldowns.set(rule.id, now);
      if (rule.oneShot) {
        rule.enabled = false;
      }

      const message = this._renderTemplate(rule.template, context);
      const alertItem = {
        id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        ruleId: rule.id,
        ruleName: rule.name,
        symbol: context.symbol,
        urgency: rule.urgency,
        channels: rule.channels,
        message,
        context,
        timestamp: now
      };

      this.notifications.unshift(alertItem);
      if (this.notifications.length > 500) this.notifications.pop();

      // Dispatch delivery
      this._dispatch(rule, alertItem);
      firedAlerts.push(alertItem);
    }

    return firedAlerts;
  }

  /**
   * Internal delivery dispatch simulator & webhook signer.
   */
  _dispatch(rule, alertItem) {
    for (const ch of rule.channels) {
      const logEntry = {
        ruleId: rule.id,
        channel: ch,
        timestamp: Date.now(),
        status: 'DELIVERED',
        latencyMs: 12
      };

      if (ch === 'WEBHOOK') {
        const secret = 'webhook-secret-key';
        const payload = JSON.stringify(alertItem);
        const signature = crypto.createHmac('sha256', secret).update(payload).digest('hex');
        logEntry.signature = signature;
      }

      this.deliveryLogs.unshift(logEntry);
      if (this.deliveryLogs.length > 1000) this.deliveryLogs.pop();
    }
  }

  /**
   * Triggers a synthetic test execution of an alert rule.
   */
  testRule(ruleId) {
    const rule = this.rules.get(ruleId);
    if (!rule) throw new Error(`Rule ${ruleId} not found`);

    const mockContext = {
      symbol: rule.symbol === 'ANY' ? 'BTCUSDT' : rule.symbol,
      timeframe: rule.timeframe || '1m',
      price: 65200.5,
      confluenceScore: 82,
      rsi: 28.4,
      timestamp: Date.now()
    };

    const message = this._renderTemplate(rule.template, mockContext);
    const notification = {
      id: `test-notif-${Date.now()}`,
      ruleId: rule.id,
      ruleName: rule.name,
      symbol: mockContext.symbol,
      urgency: rule.urgency,
      channels: rule.channels,
      message: `[TEST] ${message}`,
      context: mockContext,
      timestamp: Date.now(),
      isTest: true
    };

    this.notifications.unshift(notification);
    this._dispatch(rule, notification);
    return notification;
  }

  getNotifications(limit = 50) {
    return this.notifications.slice(0, limit);
  }

  getDeliveryLogs(limit = 50) {
    return this.deliveryLogs.slice(0, limit);
  }
}
