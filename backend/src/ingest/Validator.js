/**
 * Stage 3: Validator with Quarantine and Robust MAD Outlier Detection
 */

import { db } from '../database/db.js';

export class IngestionValidator {
  constructor(serverTimeToleranceMs = 60000) {
    this.toleranceMs = serverTimeToleranceMs;
    this.recentPrices = new Map(); // key: `${feed}:${symbol}:${timeframe}` -> Array<number>
    this.lastTimestamps = new Map();
  }

  validateCandle(candle, serverTime = Date.now()) {
    const reasons = [];

    if (!candle || typeof candle !== 'object') {
      this._quarantine(candle, 'INVALID_OBJECT');
      return { valid: false, reason: 'INVALID_OBJECT', reasons: ['INVALID_OBJECT'] };
    }

    if (!candle.symbol || typeof candle.symbol !== 'string') reasons.push('INVALID_SYMBOL');
    if (!Number.isFinite(candle.timestamp) || candle.timestamp <= 0) reasons.push('INVALID_TIMESTAMP');
    if (!Number.isFinite(candle.open) || candle.open <= 0) reasons.push('INVALID_OPEN');
    if (!Number.isFinite(candle.high) || candle.high <= 0) reasons.push('INVALID_HIGH');
    if (!Number.isFinite(candle.low) || candle.low <= 0) reasons.push('INVALID_LOW');
    if (!Number.isFinite(candle.close) || candle.close <= 0) reasons.push('INVALID_CLOSE');
    if (candle.volume !== undefined && (!Number.isFinite(candle.volume) || candle.volume < 0)) {
      reasons.push('INVALID_VOLUME');
    }

    if (candle.high < candle.low) reasons.push('HIGH_LESS_THAN_LOW');
    if (candle.open > candle.high || candle.open < candle.low) reasons.push('OPEN_OUT_OF_BOUNDS');
    if (candle.close > candle.high || candle.close < candle.low) reasons.push('CLOSE_OUT_OF_BOUNDS');

    if (Number.isFinite(candle.timestamp) && candle.timestamp > serverTime + this.toleranceMs) {
      reasons.push('TIMESTAMP_FUTURE_DRIFT');
    }

    if (reasons.length > 0) {
      this._quarantine(candle, reasons.join('; '));
      return { valid: false, reason: reasons[0], reasons };
    }

    const streamKey = `${candle.feed || 'default'}:${candle.symbol}:${candle.timeframe || '1m'}`;
    const isSuspect = candle.state === 'CLOSED'
      ? this._checkMADAnomaly(streamKey, candle.close, candle.timestamp)
      : false;

    return {
      valid: true,
      suspect: isSuspect
    };
  }

  validateTick(tick, serverTime = Date.now()) {
    const reasons = [];
    if (!tick || typeof tick !== 'object') {
      this._quarantine(tick, 'INVALID_OBJECT');
      return { valid: false, reason: 'INVALID_OBJECT', reasons: ['INVALID_OBJECT'] };
    }

    if (!tick.symbol || typeof tick.symbol !== 'string') reasons.push('INVALID_SYMBOL');
    if (!Number.isFinite(tick.price) || tick.price <= 0) reasons.push('INVALID_PRICE');
    if (!Number.isFinite(tick.timestamp) || tick.timestamp <= 0) reasons.push('INVALID_TIMESTAMP');

    if (tick.bid !== undefined && (!Number.isFinite(tick.bid) || tick.bid <= 0)) reasons.push('INVALID_BID');
    if (tick.ask !== undefined && (!Number.isFinite(tick.ask) || tick.ask <= 0)) reasons.push('INVALID_ASK');
    if (Number.isFinite(tick.bid) && Number.isFinite(tick.ask) && tick.bid > tick.ask) {
      reasons.push('INVERTED_BID_ASK');
    }
    if (Number.isFinite(tick.timestamp) && tick.timestamp > serverTime + this.toleranceMs) {
      reasons.push('TIMESTAMP_FUTURE_DRIFT');
    }

    if (reasons.length > 0) {
      this._quarantine(tick, reasons.join('; '));
      return { valid: false, reason: reasons[0], reasons };
    }

    const streamKey = `${tick.feed || 'default'}:${tick.symbol}:tick`;
    const isSuspect = this._checkMADAnomaly(streamKey, tick.price, tick.timestamp);

    return { valid: true, suspect: isSuspect };
  }

  _quarantine(payload, reasonCode) {
    db.recordQuarantine({
      feedId: payload && payload.feed ? payload.feed : 'unknown',
      symbol: payload && payload.symbol ? payload.symbol : 'unknown',
      payload,
      reasonCode
    });
  }

  /**
   * Robust MAD anomaly check. Evaluates BEFORE appending outliers so corrupt spikes
   * do not poison future reference windows.
   */
  _checkMADAnomaly(streamKey, price, timestamp = null) {
    if (!Number.isFinite(price) || price <= 0) return true;
    const prevTs = this.lastTimestamps.get(streamKey);
    if (Number.isFinite(timestamp) && Number.isFinite(prevTs) && (timestamp - prevTs) > 4 * 3600000) {
      this.recentPrices.delete(streamKey);
    }
    if (Number.isFinite(timestamp)) {
      if (this.lastTimestamps.size >= 500 && !this.lastTimestamps.has(streamKey)) {
        this.lastTimestamps.delete(this.lastTimestamps.keys().next().value);
      }
      this.lastTimestamps.set(streamKey, timestamp);
    }

    if (!this.recentPrices.has(streamKey)) {
      if (this.recentPrices.size >= 500) {
        this.recentPrices.delete(this.recentPrices.keys().next().value);
      }
      this.recentPrices.set(streamKey, [price]);
      return false;
    }

    const history = this.recentPrices.get(streamKey);
    if (history.length >= 10) {
      const logReturns = [];
      for (let i = 1; i < history.length; i++) {
        logReturns.push(Math.log(history[i] / history[i - 1]));
      }

      const sorted = [...logReturns].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      const absDevs = sorted.map(v => Math.abs(v - median)).sort((a, b) => a - b);
      const mad = absDevs[Math.floor(absDevs.length / 2)];
      const candidateReturn = Math.log(price / history[history.length - 1]);

      if (mad === 0) {
        // Flat baseline guard: flag extreme (> 2.5%) single-step jump off flat window
        if (Math.abs(candidateReturn) > 0.025) {
          return true;
        }
      } else {
        const robustZ = Math.abs(candidateReturn - median) / (1.4826 * mad);
        if (robustZ > 6.5) {
          return true;
        }
      }
    }

    history.push(price);
    if (history.length > 30) history.shift();
    return false;
  }
}

export const ingestionValidator = new IngestionValidator();
