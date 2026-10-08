/**
 * Stage 3: Validator with Quarantine and Robust MAD Outlier Detection
 */

import { db } from '../database/db.js';

export class IngestionValidator {
  constructor(serverTimeToleranceMs = 60000) {
    this.toleranceMs = serverTimeToleranceMs;
    this.recentPrices = new Map(); // key: symbol -> Array<number>
  }

  validateCandle(candle, serverTime = Date.now()) {
    const reasons = [];

    if (!candle || typeof candle !== 'object') {
      this._quarantine(candle, 'INVALID_OBJECT');
      return { valid: false, reason: 'INVALID_OBJECT' };
    }

    if (isNaN(candle.open) || candle.open <= 0) reasons.push('INVALID_OPEN');
    if (isNaN(candle.high) || candle.high <= 0) reasons.push('INVALID_HIGH');
    if (isNaN(candle.low) || candle.low <= 0) reasons.push('INVALID_LOW');
    if (isNaN(candle.close) || candle.close <= 0) reasons.push('INVALID_CLOSE');

    if (candle.high < candle.low) reasons.push('HIGH_LESS_THAN_LOW');
    if (candle.open > candle.high || candle.open < candle.low) reasons.push('OPEN_OUT_OF_BOUNDS');
    if (candle.close > candle.high || candle.close < candle.low) reasons.push('CLOSE_OUT_OF_BOUNDS');

    if (candle.timestamp > serverTime + this.toleranceMs) {
      reasons.push('TIMESTAMP_FUTURE_DRIFT');
    }

    if (reasons.length > 0) {
      this._quarantine(candle, reasons.join('; '));
      return { valid: false, reasons };
    }

    // Check for implausible jump using robust MAD
    const isSuspect = this._checkMADAnomaly(candle.symbol, candle.close);

    return {
      valid: true,
      suspect: isSuspect
    };
  }

  validateTick(tick, serverTime = Date.now()) {
    const reasons = [];
    if (!tick || typeof tick !== 'object') {
      this._quarantine(tick, 'INVALID_OBJECT');
      return { valid: false, reason: 'INVALID_OBJECT' };
    }

    if (isNaN(tick.price) || tick.price <= 0) reasons.push('INVALID_PRICE');
    if (tick.bid && tick.ask && tick.bid > tick.ask) reasons.push('INVERTED_BID_ASK');
    if (tick.timestamp > serverTime + this.toleranceMs) reasons.push('TIMESTAMP_FUTURE_DRIFT');

    if (reasons.length > 0) {
      this._quarantine(tick, reasons.join('; '));
      return { valid: false, reasons };
    }

    return { valid: true };
  }

  _quarantine(payload, reasonCode) {
    db.recordQuarantine({
      feedId: payload && payload.feed ? payload.feed : 'unknown',
      symbol: payload && payload.symbol ? payload.symbol : 'unknown',
      payload,
      reasonCode
    });
  }

  _checkMADAnomaly(symbol, price) {
    if (!this.recentPrices.has(symbol)) {
      this.recentPrices.set(symbol, []);
    }
    const history = this.recentPrices.get(symbol);
    history.push(price);
    if (history.length > 30) history.shift();

    if (history.length < 10) return false;

    // Compute log returns
    const logReturns = [];
    for (let i = 1; i < history.length; i++) {
      logReturns.push(Math.log(history[i] / history[i - 1]));
    }

    // Compute median
    const sorted = [...logReturns].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];

    // Compute MAD
    const absDevs = sorted.map(v => Math.abs(v - median)).sort((a, b) => a - b);
    const mad = absDevs[Math.floor(absDevs.length / 2)];

    if (mad === 0) return false;

    const currentReturn = logReturns[logReturns.length - 1];
    const robustZ = Math.abs(currentReturn - median) / (1.4826 * mad);

    return robustZ > 6.0; // Flag suspect if robust z-score > 6
  }
}

export const ingestionValidator = new IngestionValidator();
