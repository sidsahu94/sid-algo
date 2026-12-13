/**
 * WebSocket Gateway
 * Manages client connections, channel + symbol filtering, backpressure, sequence recovery ring buffer,
 * payload limits, and optional auth/origin checks.
 */

import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { db } from '../database/db.js';
import { authService } from '../services/platformContainer.js';

const DEFAULT_CHANNELS = ['ticks', 'candle.forming', 'candle.closed', 'signals', 'analysis', 'status', 'alerts', 'autotrader'];
const MAX_BUFFERED_BYTES = 512 * 1024;
const RING_BUFFER_SIZE = 250;
const MAX_WS_CLIENTS = Number(process.env.MAX_WS_CLIENTS || 100);
const MAX_WS_PER_IP = Number(process.env.MAX_WS_PER_IP || 20);

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function verifySessionCookieValue(cookieHeader, secret) {
  if (!cookieHeader) return false;
  const cookies = String(cookieHeader).split(';');
  for (const part of cookies) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    if (name === 'sid_op_session' && secret) {
      const parts = val.split('.');
      const exp = Number(parts[0]);
      const sig = parts.length === 3 ? parts[2] : parts[1];
      const payloadToSign = parts.length === 3 ? `${parts[0]}.${parts[1]}` : parts[0];
      if (!Number.isFinite(exp) || exp < Date.now() || !sig) continue;
      const expectedSig = crypto.createHmac('sha256', secret).update(payloadToSign).digest('hex');
      if (safeEqual(sig, expectedSig)) return true;
    } else if (name === 'sid_user_session') {
      if (authService?.verifyUserSessionCookieValue?.(val)) return true;
      const userSecret = process.env.USER_SESSION_SECRET
        || (secret ? crypto.createHmac('sha256', secret).update('sid-user-session-v1').digest('hex') : null);
      if (!userSecret || !val.includes('.')) continue;
      const [payload, sig] = val.split('.');
      if (!payload || !sig) continue;
      const expectedSig = crypto.createHmac('sha256', userSecret).update(payload).digest('hex');
      if (!safeEqual(sig, expectedSig)) continue;
      try {
        const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        if (!parsed?.uid || !Number.isFinite(parsed.exp) || parsed.exp < Date.now()) continue;
        const user = db.findUserById?.(parsed.uid);
        if (!user || Number(parsed.v || 0) !== Number(user.sessionVersion || 0)) continue;
        return true;
      } catch {}
    }
  }
  return false;
}

export class WebSocketGateway {
  constructor(server) {
    const allowedOrigins = process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',').map(s => s.trim()).filter(Boolean)
      : null;

    this.epoch = crypto.randomBytes(6).toString('hex');
    this.clients = new Set();
    this.seq = 0;
    this.recentFrames = [];

    this.wss = new WebSocketServer({
      server,
      path: '/ws',
      maxPayload: 64 * 1024,
      handleProtocols: (protocols) => {
        for (const p of protocols) {
          if (p === 'sid-terminal-v1') return p;
        }
        return protocols.values().next().value || false;
      },
      verifyClient: (info, done) => {
        if (this.clients.size >= MAX_WS_CLIENTS) {
          return done(false, 503, 'WebSocket connection limit reached');
        }
        const remoteIp = String(info.req.socket?.remoteAddress || 'local');
        let ipCount = 0;
        for (const c of this.clients) {
          if (c._remoteIp === remoteIp) ipCount += 1;
        }
        if (ipCount >= MAX_WS_PER_IP) {
          return done(false, 429, 'Too many WebSocket connections from this IP');
        }
        if (info.origin) {
          const reqHost = info.req.headers.host;
          const sameOriginHttp = reqHost && (info.origin === `http://${reqHost}` || info.origin === `https://${reqHost}`);
          const renderOrigin = process.env.RENDER_EXTERNAL_URL && info.origin === process.env.RENDER_EXTERNAL_URL;
          const devLocalOrigin = process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(info.origin);
          const inAllowList = allowedOrigins ? allowedOrigins.includes(info.origin) : false;
          if (allowedOrigins) {
            if (!inAllowList && !sameOriginHttp) return done(false, 403, 'Origin not allowed');
          } else if (!sameOriginHttp && !renderOrigin && !devLocalOrigin) {
            return done(false, 403, 'Origin not allowed');
          }
        }
        info.req._remoteIp = remoteIp;
        const secret = process.env.API_AUTH_TOKEN;
        let isAuthenticated = !secret;
        if (secret) {
          const authHeader = String(info.req.headers.authorization || '');
          const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
          const headerKey = info.req.headers['x-api-key'];
          const protocols = String(info.req.headers['sec-websocket-protocol'] || '')
            .split(',')
            .map(s => s.trim())
            .filter(Boolean);
          const protoToken = protocols.find(p => p.startsWith('token.'))?.slice(6) || null;
          const cookieOk = verifySessionCookieValue(info.req.headers.cookie, secret);
          const provided = bearer || headerKey || protoToken;
          isAuthenticated = Boolean(cookieOk || (provided && safeEqual(provided, secret)));
          if (!isAuthenticated && process.env.REQUIRE_WS_AUTH === 'true') {
            return done(false, 401, 'Unauthorized');
          }
        }
        info.req._wsAuthenticated = isAuthenticated;
        return done(true);
      }
    });

    this.wss.on('error', (err) => {
      console.warn('[WS Gateway] Server socket notice:', err.message);
    });

    this.wss.on('connection', (ws, req) => {
      ws.isAlive = true;
      ws.isAuthenticated = Boolean(req._wsAuthenticated);
      ws._remoteIp = req._remoteIp || String(req.socket?.remoteAddress || 'local');
      ws.droppedFrames = 0;
      ws.subscriptions = new Set(DEFAULT_CHANNELS);
      ws.symbolFilter = null; // null = receive all symbols
      ws.timeframeFilter = null;
      ws._msgTimestamps = [];
      this.clients.add(ws);

      ws.on('error', (err) => {
        console.warn('[WS Gateway] Client socket error:', err.message);
        this.clients.delete(ws);
      });

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', (message) => {
        const now = Date.now();
        ws._msgTimestamps = ws._msgTimestamps.filter(t => now - t < 5000);
        if (ws._msgTimestamps.length >= 60) return; // Soft rate limit
        ws._msgTimestamps.push(now);

        try {
          const parsed = JSON.parse(message.toString());
          if (parsed.action === 'subscribe') {
            if (Array.isArray(parsed.channels)) {
              parsed.channels.slice(0, 20).forEach(ch => ws.subscriptions.add(String(ch)));
            }
            if (Array.isArray(parsed.symbols)) {
              ws.symbolFilter = parsed.symbols.length > 0
                ? new Set(parsed.symbols.slice(0, 50).map(s => String(s).toUpperCase().replace(/[/_-]/g, '')))
                : null;
            }
            if (Array.isArray(parsed.timeframes)) {
              ws.timeframeFilter = parsed.timeframes.length > 0
                ? new Set(parsed.timeframes.slice(0, 12).map(String))
                : null;
            }
          } else if (parsed.action === 'unsubscribe') {
            if (Array.isArray(parsed.channels)) {
              parsed.channels.slice(0, 20).forEach(ch => ws.subscriptions.delete(String(ch)));
            }
            if (parsed.symbols === null) {
              ws.symbolFilter = null;
            } else if (Array.isArray(parsed.symbols) && ws.symbolFilter) {
              parsed.symbols.forEach(s => ws.symbolFilter.delete(String(s).toUpperCase().replace(/[/_-]/g, '')));
            }
          } else if (parsed.action === 'ping') {
            this._safeSend(ws, JSON.stringify({
              v: 1,
              type: 'pong',
              channel: 'status',
              seq: this.seq,
              ts: Date.now()
            }));
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });

      // Send initial welcome frame
      this._safeSend(ws, JSON.stringify({
        v: 1,
        type: 'connected',
        channel: 'status',
        epoch: this.epoch,
        seq: ++this.seq,
        ts: Date.now(),
        data: { message: 'WebSocket gateway connected', epoch: this.epoch }
      }));

      // Sequence-based replay on reconnect (?sinceSeq=N&epoch=<epoch>)
      try {
        const url = new URL(req.url, 'http://localhost');
        const reqEpoch = url.searchParams.get('epoch');
        if (url.searchParams.has('sinceSeq')) {
          const sinceSeq = Number(url.searchParams.get('sinceSeq'));
          const epochChanged = Boolean(reqEpoch && reqEpoch !== this.epoch);
          const oldestSeq = this.recentFrames.length > 0 ? this.recentFrames[0].seq : null;
          const ringSaturated = this.recentFrames.length >= RING_BUFFER_SIZE;
          const seqMissed = Number.isFinite(sinceSeq) && sinceSeq > 0 && (
            (oldestSeq !== null && ringSaturated && sinceSeq < oldestSeq) ||
            (oldestSeq === null && this.seq > sinceSeq && ringSaturated)
          );

          if (epochChanged || seqMissed) {
            this._safeSend(ws, JSON.stringify({
              v: 1,
              type: 'resync_required',
              channel: 'status',
              epoch: this.epoch,
              seq: this.seq,
              ts: Date.now(),
              data: {
                reason: epochChanged ? 'EPOCH_CHANGED' : 'SEQ_BUFFER_EXPIRED',
                sinceSeq: Number.isFinite(sinceSeq) ? sinceSeq : null,
                oldestBufferedSeq: oldestSeq,
                currentSeq: this.seq
              }
            }));
          } else if (Number.isFinite(sinceSeq) && sinceSeq >= 0) {
            for (const frame of this.recentFrames) {
              if (frame.seq > sinceSeq && this._matchesClient(ws, frame.meta)) {
                this._safeSend(ws, frame.json);
              }
            }
          }
        }
      } catch {
        // Ignore URL parsing fallback errors
      }
    });

    // Heartbeat ping interval every 30s
    this.heartbeatInterval = setInterval(() => {
      for (const ws of this.clients) {
        if (ws.isAlive === false) {
          ws.terminate();
          this.clients.delete(ws);
          continue;
        }
        ws.isAlive = false;
        try {
          ws.ping();
        } catch {
          this.clients.delete(ws);
        }
      }
    }, 30000);
    this.heartbeatInterval.unref?.();
  }

  _matchesClient(ws, meta) {
    // Strip private portfolio/execution/autotrader/alert/signal frames on unauthenticated sockets when auth is active
    if (process.env.API_AUTH_TOKEN && !ws.isAuthenticated) {
      const privType = meta.type || '';
      if (
        privType.startsWith('paper.')
        || privType.startsWith('execution.')
        || privType.startsWith('autotrader.')
        || privType.startsWith('alert.')
        || privType.startsWith('risk.')
        || privType === 'signal.event'
        || privType === 'ema_observer.alert'
      ) {
        return false;
      }
    }
    if (meta.channel && !ws.subscriptions.has(meta.channel)) return false;
    // Enforce timeframe filter when subscribed to specific timeframes on candle/analysis streams
    if (meta.timeframe && ws.timeframeFilter && (['candle.forming', 'candle.closed', 'analysis'].includes(meta.channel) || meta.type?.startsWith('ema_observer.'))) {
      if (!ws.timeframeFilter.has(meta.timeframe)) return false;
    }
    // Always forward portfolio / status / alert / autotrader frames regardless of chart symbol filter
    if (meta.symbol && ws.symbolFilter && (['ticks', 'candle.forming', 'analysis'].includes(meta.channel) || meta.type === 'analysis.update' || meta.type === 'ema_observer.snapshot')) {
      if (!ws.symbolFilter.has(meta.symbol)) return false;
    }
    return true;
  }

  _safeSend(ws, json, isDroppable = false) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      if (isDroppable) {
        ws.droppedFrames = (ws.droppedFrames || 0) + 1;
        return; // Drop noisy ticks/forming bars when client socket is backpressured
      }
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES * 4) {
        ws.terminate();
        this.clients.delete(ws);
        return;
      }
    }
    try {
      ws.send(json);
    } catch {
      this.clients.delete(ws);
    }
  }

  broadcast(payload) {
    const channel = payload.channel || 'status';
    const symbol = (payload.symbol || payload.data?.symbol || '').toUpperCase().replace(/[/_-]/g, '') || null;
    const timeframe = payload.timeframe || payload.data?.timeframe || null;

    const frame = {
      v: 1,
      type: payload.type || 'update',
      channel,
      epoch: this.epoch,
      ...(symbol ? { symbol } : {}),
      ...(timeframe ? { timeframe } : {}),
      seq: ++this.seq,
      ts: Date.now(),
      data: payload.data
    };
    const json = JSON.stringify(frame);

    const meta = { channel, type: frame.type, symbol, timeframe };
    this.recentFrames.push({ seq: frame.seq, json, meta });
    if (this.recentFrames.length > RING_BUFFER_SIZE) {
      this.recentFrames.shift();
    }

    const isDroppable = channel === 'ticks' || channel === 'candle.forming';
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN && this._matchesClient(ws, meta)) {
        this._safeSend(ws, json, isDroppable);
      }
    }
  }

  close() {
    clearInterval(this.heartbeatInterval);
    for (const ws of this.clients) {
      try {
        ws.close();
        setTimeout(() => {
          if (ws.readyState !== WebSocket.CLOSED) ws.terminate();
        }, 250).unref?.();
      } catch {
        // Ignore close cleanup errors
      }
    }
    this.clients.clear();
    this.wss.close();
  }
}
