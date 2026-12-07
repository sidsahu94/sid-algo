/**
 * Multi-Channel Alerting Engine & Rules DSL
 * Evaluates alert rules on closed bars, enforces symbol-spec currency blackout muting (BUG-07 fix),
 * caps delivery logs cleanly with consistent unshift ordering, and dispatches HTTP webhooks when configured.
 */

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { getSymbolSpec } from '@trading-platform/shared';

const EPHEMERAL_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');

export function isPrivateOrReservedIp(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      ip = mapped;
    } else {
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (Number.isFinite(hi) && Number.isFinite(lo)) {
          ip = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        }
      }
    }
  }

  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // Multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const noZone = ip.split('%')[0];
    if (noZone === '::' || noZone === '::1') return true;
    if (noZone.startsWith('fe80:') || noZone.startsWith('fc') || noZone.startsWith('fd')) return true;
    return false;
  }

  return false;
}

export function isSafeWebhookUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return false;
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return false;
  }
  const allowInsecure = process.env.ALLOW_INSECURE_WEBHOOKS === 'true' || process.env.ALLOW_LOCAL_WEBHOOKS === 'true';
  if (u.protocol !== 'https:' && !(allowInsecure && u.protocol === 'http:')) {
    return false;
  }
  if (process.env.ALLOW_LOCAL_WEBHOOKS === 'true') return true;

  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'localtest.me' ||
    host.endsWith('.localtest.me')
  ) {
    return false;
  }
  if (net.isIP(host) && isPrivateOrReservedIp(host)) {
    return false;
  }
  return true;
}

export class AlertService {
  constructor(calendarService = null, db = null) {
    this.calendarService = calendarService;
    this.db = db;
    this.rules = new Map();
    this.notifications = [];
    this.deliveryLogs = [];
    this.cooldowns = new Map();
    this._webhookQueue = [];
    this._activeWebhooks = 0;
    this.maxConcurrentWebhooks = 4;
    this.restoreFromDb();
  }

  _enqueueWebhook(fn, onErr) {
    const run = () => {
      this._activeWebhooks += 1;
      Promise.resolve()
        .then(fn)
        .catch(onErr)
        .finally(() => {
          this._activeWebhooks = Math.max(0, this._activeWebhooks - 1);
          const next = this._webhookQueue.shift();
          if (next) next();
        });
    };
    if (this._activeWebhooks < this.maxConcurrentWebhooks) {
      run();
    } else if (this._webhookQueue.length < 100) {
      this._webhookQueue.push(run);
    }
  }

  restoreFromDb() {
    if (!this.db) return;
    if (Array.isArray(this.db.alertRules)) {
      for (const r of this.db.alertRules) {
        if (r?.id) this.rules.set(r.id, r);
      }
    }
    if (Array.isArray(this.db.alertNotifications) && this.notifications.length === 0) {
      this.notifications = [...this.db.alertNotifications];
    }
  }

  _syncToDb() {
    if (!this.db) return;
    this.db.alertRules = Array.from(this.rules.values());
    this.db.alertNotifications = this.notifications.slice(0, 200);
    this.db._scheduleSnapshotSave?.();
  }

  createRule(rule = {}) {
    const id = rule.id || `rule-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    let safeHook = null;
    if (rule.webhookUrl) {
      if (!isSafeWebhookUrl(rule.webhookUrl)) {
        throw new Error('Blocked unsafe/private webhook URL (public HTTP/HTTPS endpoint required).');
      }
      safeHook = rule.webhookUrl;
    }
    const newRule = {
      id,
      name: rule.name || 'Unnamed Alert',
      enabled: rule.enabled !== false,
      symbol: (rule.symbol || 'ANY').toUpperCase(),
      timeframe: rule.timeframe || null,
      channels: Array.isArray(rule.channels) ? rule.channels : ['IN_APP'],
      webhookUrl: safeHook,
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
    this._syncToDb();
    return newRule;
  }

  getRules() {
    return Array.from(this.rules.values());
  }

  getRule(id) {
    return this.rules.get(id) || null;
  }

  deleteRule(id) {
    const ok = this.rules.delete(id);
    if (ok) {
      for (const k of this.cooldowns.keys()) {
        if (k.startsWith(`${id}:`)) this.cooldowns.delete(k);
      }
      this._syncToDb();
    }
    return ok;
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
      if (this.cooldowns.size > 500) {
        const expireBefore = now - 3600000;
        for (const [k, ts] of this.cooldowns.entries()) {
          if (ts < expireBefore) this.cooldowns.delete(k);
        }
      }
      if (rule.oneShot) {
        rule.enabled = false;
        this._syncToDb();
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
        const ts = Date.now();
        const payload = JSON.stringify(alertItem);
        const signature = crypto.createHmac('sha256', signingSecret).update(`${ts}.${payload}`).digest('hex');

        if (!rule.webhookUrl || !isSafeWebhookUrl(rule.webhookUrl)) {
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

        this._enqueueWebhook(async () => {
          const started = Date.now();
          const parsedUrl = new URL(rule.webhookUrl);
          const host = parsedUrl.hostname.replace(/^\[|\]$/g, '');
          if (process.env.ALLOW_LOCAL_WEBHOOKS !== 'true' && !net.isIP(host)) {
            const addrs = await dns.lookup(host, { all: true });
            if (!addrs.length || addrs.some(a => isPrivateOrReservedIp(a.address))) {
              throw new Error('DNS SSRF block: resolved private/reserved IP address');
            }
          }
          const doPost = () => fetch(rule.webhookUrl, {
            method: 'POST',
            redirect: 'manual',
            headers: {
              'Content-Type': 'application/json',
              'Accept-Encoding': 'gzip, deflate',
              'X-Alert-Timestamp': String(ts),
              'X-Alert-Signature': `sha256=${signature}`
            },
            body: payload,
            signal: AbortSignal.timeout(4000)
          });
          let res = await doPost();
          if (res.status === 429 || res.status === 503) {
            await new Promise(r => setTimeout(r, 400));
            res = await doPost();
          }
          this._recordDeliveryLog({
            ruleId: rule.id,
            channel: 'WEBHOOK',
            symbol: alertItem.symbol,
            timestamp: Date.now(),
            status: res.ok ? 'DELIVERED' : `HTTP_${res.status}`,
            latencyMs: Date.now() - started,
            signature
          });
        }, (err) => {
          const safeReason = String(err?.message || 'Webhook delivery failed')
            .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[redacted-ip]')
            .slice(0, 140);
          this._recordDeliveryLog({
            ruleId: rule.id,
            channel: 'WEBHOOK',
            symbol: alertItem.symbol,
            timestamp: Date.now(),
            status: 'FAILED',
            reason: safeReason,
            signature
          });
        });
      }
    }
  }

  testRule(ruleId, liveContext = null) {
    const rule = this.rules.get(ruleId);
    if (!rule) throw new Error(`Rule ${ruleId} not found`);

    const sym = rule.symbol === 'ANY' ? 'BTCUSDT' : rule.symbol;
    const liveTick = this.db?.getLatestTick?.(sym);
    const liveAnalysis = this.db?.getAnalysis?.(sym, rule.timeframe || '5m');

    if (!liveContext && (!liveTick || !Number.isFinite(liveTick.price))) {
      throw new Error(`No live market tick available for ${sym} to run alert test.`);
    }

    const context = {
      symbol: sym,
      timeframe: rule.timeframe || '5m',
      price: liveContext?.price ?? liveTick.price,
      confluenceScore: liveContext?.confluenceScore ?? liveAnalysis?.signal?.score ?? 0,
      rsi: liveContext?.rsi ?? liveAnalysis?.indicators?.rsi14 ?? null,
      timestamp: liveContext?.timestamp ?? liveTick?.timestamp ?? Date.now()
    };

    const message = this._renderTemplate(rule.template, context);
    const notification = {
      id: `test-notif-${Date.now()}`,
      ruleId: rule.id,
      ruleName: rule.name,
      symbol: context.symbol,
      urgency: rule.urgency,
      channels: rule.channels,
      message: `[TEST] ${message}`,
      context,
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
