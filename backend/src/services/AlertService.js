/**
 * Multi-Channel Alerting Engine & Rules DSL
 * Evaluates alert rules on closed bars, enforces symbol-spec currency blackout muting (BUG-07 fix),
 * caps delivery logs cleanly with consistent unshift ordering, and dispatches HTTP webhooks when configured.
 */

import crypto from 'node:crypto';
import { getSymbolSpec } from '@trading-platform/shared';

const EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

export class AlertService {
  constructor(calendarService = null) {
    this.calendarService = calendarService;
    this.rules = new Map();
    this.notifications = [];
    this.deliveryLogs = [];
    this.cooldowns = new Map();
  }

  createRule(rule = {}) {
    const id = rule.id || `rule-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const newRule = {
      id,
      name: rule.name || 'Unnamed Alert',
      enabled: rule.enabled !== false,
      symbol: (rule.symbol || 'ANY').toUpperCase(),
      timeframe: rule.timeframe || null,
      channels: Array.isArray(rule.channels) ? rule.channels : ['IN_APP'],
      webhookUrl: typeof rule.webhookUrl === 'string' && /^https?:\/\//i.test(rule.webhookUrl) ? rule.webhookUrl : null,
      urgency: rule.urgency || 'MEDIUM',
      soundFile: rule.soundFile || 'chime.mp3',
      muteDuringBlackout: rule.muteDuringBlackout !== false,
      cooldownMinutes: Number(rule.cooldownMinutes) || 0,
      oneShot: Boolean(rule.oneShot),
      conditions: Array.isArray(rule.conditions) ? rule.conditions : [],
      logic: rule.logic || 'AND',
      template: rule.template || 'Alert triggered for {{symbol}}: score={{confluenceScore}}, price={{price}}',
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

  _getCurrenciesForSymbol(symbol) {
    if (!symbol) return ['USD'];
    const spec = getSymbolSpec(symbol);
    if (spec.assetClass === 'FOREX' || spec.assetClass === 'COMMODITY_METALS') {
      return [spec.baseCurrency || 'USD', spec.quoteCurrency || 'USD'];
    }
    return ['USD'];
  }

  _recordDeliveryLog(entry) {
    this.deliveryLogs.unshift(entry);
    if (this.deliveryLogs.length > 1000) this.deliveryLogs.pop();
  }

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

    return rule.logic === 'OR' ? results.some(Boolean) : results.every(Boolean);
  }

  _renderTemplate(template, context) {
    return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      return context[key] !== undefined ? context[key] : `{{${key}}}`;
    });
  }

  evaluate(context) {
    const firedAlerts = [];
    const now = context.timestamp || Date.now();

    for (const rule of this.rules.values()) {
      if (!rule.enabled) continue;
      if (rule.symbol !== 'ANY' && rule.symbol !== context.symbol) continue;
      if (rule.timeframe && context.timeframe && rule.timeframe !== context.timeframe && rule.symbol !== 'ANY') continue;

      if (rule.muteDuringBlackout && this.calendarService) {
        const currencies = this._getCurrenciesForSymbol(context.symbol);
        let activeEmbargo = null;
        for (const cur of currencies) {
          const check = this.calendarService.checkEmbargo(now, cur);
          if (check.active) {
            activeEmbargo = check;
            break;
          }
        }
        if (activeEmbargo) {
          this._recordDeliveryLog({
            ruleId: rule.id,
            symbol: context.symbol,
            channel: 'BLACKOUT_FILTER',
            timestamp: now,
            status: 'MUTED_BLACKOUT',
            reason: `Muted due to ${activeEmbargo.event.event} blackout`
          });
          continue;
        }
      }

      const cooldownMs = rule.cooldownMinutes * 60000;
      const cooldownKey = `${rule.id}:${context.symbol}`;
      if (this.cooldowns.has(cooldownKey) && cooldownMs > 0) {
        const lastTrigger = this.cooldowns.get(cooldownKey);
        if ((now - lastTrigger) < cooldownMs) {
          continue;
        }
      }

      if (!this._evaluateConditions(rule, context)) continue;

      this.cooldowns.set(cooldownKey, now);
      if (rule.oneShot) rule.enabled = false;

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

      this._dispatch(rule, alertItem);
      firedAlerts.push(alertItem);
    }

    return firedAlerts;
  }

  _dispatch(rule, alertItem) {
    const signingSecret = process.env.WEBHOOK_SIGNING_SECRET || EPHEMERAL_WEBHOOK_SECRET;

    for (const ch of rule.channels) {
      if (ch === 'IN_APP') {
        this._recordDeliveryLog({
          ruleId: rule.id,
          channel: 'IN_APP',
          symbol: alertItem.symbol,
          timestamp: Date.now(),
          status: 'DELIVERED',
          latencyMs: 1
        });
      } else if (ch === 'WEBHOOK') {
        const payload = JSON.stringify(alertItem);
        const signature = crypto.createHmac('sha256', signingSecret).update(payload).digest('hex');

        if (!rule.webhookUrl) {
          this._recordDeliveryLog({
            ruleId: rule.id,
            channel: 'WEBHOOK',
            symbol: alertItem.symbol,
            timestamp: Date.now(),
            status: 'WEBHOOK_NOT_CONFIGURED',
            signature
          });
          continue;
        }

        const started = Date.now();
        fetch(rule.webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Alert-Signature': `sha256=${signature}`
          },
          body: payload,
          signal: AbortSignal.timeout(4000)
        }).then((res) => {
          this._recordDeliveryLog({
            ruleId: rule.id,
            channel: 'WEBHOOK',
            symbol: alertItem.symbol,
            timestamp: Date.now(),
            status: res.ok ? 'DELIVERED' : `HTTP_${res.status}`,
            latencyMs: Date.now() - started,
            signature
          });
        }).catch((err) => {
          this._recordDeliveryLog({
            ruleId: rule.id,
            channel: 'WEBHOOK',
            symbol: alertItem.symbol,
            timestamp: Date.now(),
            status: 'FAILED',
            reason: err.message,
            latencyMs: Date.now() - started,
            signature
          });
        });
      }
    }
  }

  testRule(ruleId) {
    const rule = this.rules.get(ruleId);
    if (!rule) throw new Error(`Rule ${ruleId} not found`);

    const mockContext = {
      symbol: rule.symbol === 'ANY' ? 'BTCUSDT' : rule.symbol,
      timeframe: rule.timeframe || '5m',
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
      isTest: true,
      timestamp: Date.now()
    };

    this.notifications.unshift(notification);
    if (this.notifications.length > 500) this.notifications.pop();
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
