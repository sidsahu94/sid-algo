/**
 * WebSocket Gateway
 * Manages client connections, channel subscriptions, backpressure, and message broadcasting.
 */

import { WebSocketServer, WebSocket } from 'ws';

export class WebSocketGateway {
  constructor(server) {
    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.clients = new Set();
    this.seq = 0;

    this.wss.on('connection', (ws) => {
      ws.isAlive = true;
      ws.subscriptions = new Set(['ticks', 'candle.forming', 'candle.closed', 'signals', 'status']);
      this.clients.add(ws);

      ws.on('pong', () => {
        ws.isAlive = true;
      });

      ws.on('message', (message) => {
        try {
          const parsed = JSON.parse(message.toString());
          if (parsed.action === 'subscribe' && Array.isArray(parsed.channels)) {
            parsed.channels.forEach(ch => ws.subscriptions.add(ch));
          } else if (parsed.action === 'unsubscribe' && Array.isArray(parsed.channels)) {
            parsed.channels.forEach(ch => ws.subscriptions.delete(ch));
          } else if (parsed.action === 'ping') {
            ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          }
        } catch {
          // Ignore malformed client frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });

      // Send initial welcome frame
      ws.send(JSON.stringify({
        v: 1,
        type: 'connected',
        channel: 'status',
        seq: ++this.seq,
        ts: Date.now(),
        data: { message: 'WebSocket gateway connected' }
      }));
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
        ws.ping();
      }
    }, 30000);
  }

  broadcast(payload) {
    const message = JSON.stringify({
      v: 1,
      type: payload.type || 'update',
      channel: payload.channel || 'general',
      seq: ++this.seq,
      ts: Date.now(),
      data: payload.data
    });

    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        if (!payload.channel || ws.subscriptions.has(payload.channel)) {
          ws.send(message);
        }
      }
    }
  }

  close() {
    clearInterval(this.heartbeatInterval);
    for (const ws of this.clients) {
      ws.close();
    }
    this.wss.close();
  }
}
