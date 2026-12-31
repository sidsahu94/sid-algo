/**
 * Runtime Data Schemas and Validation Functions
 * Provides strict validation across the ingestion pipeline, engine, and API.
 */

import { CANDLE_STATES, DATA_MODES, SIGNAL_STATES } from './constants.js';

export class ValidationError extends Error {
  constructor(message, errors = []) {
    super(message);
    this.name = 'ValidationError';
    this.errors = errors;
  }
}

/**
 * Validates a raw or normalized candle.
 * @param {object} c
 * @returns {boolean}
 */
export function validateCandle(c) {
  const errors = [];
  if (!c || typeof c !== 'object') {
    throw new ValidationError('Candle must be a non-null object');
  }

  if (typeof c.timestamp !== 'number' || isNaN(c.timestamp) || c.timestamp <= 0) {
    errors.push('timestamp must be a positive integer milliseconds epoch');
  }
  if (typeof c.open !== 'number' || isNaN(c.open) || c.open <= 0) errors.push('open must be positive number');
  if (typeof c.high !== 'number' || isNaN(c.high) || c.high <= 0) errors.push('high must be positive number');
  if (typeof c.low !== 'number' || isNaN(c.low) || c.low <= 0) errors.push('low must be positive number');
  if (typeof c.close !== 'number' || isNaN(c.close) || c.close <= 0) errors.push('close must be positive number');
  if (typeof c.volume !== 'number' || isNaN(c.volume) || c.volume < 0) errors.push('volume must be non-negative number');

  if (c.high < c.low) {
    errors.push(`high (${c.high}) cannot be less than low (${c.low})`);
  }
  if (c.open > c.high || c.open < c.low) {
    errors.push(`open (${c.open}) outside [low, high] bounds [${c.low}, ${c.high}]`);
  }
  if (c.close > c.high || c.close < c.low) {
    errors.push(`close (${c.close}) outside [low, high] bounds [${c.low}, ${c.high}]`);
  }

  if (c.state && !Object.values(CANDLE_STATES).includes(c.state)) {
    errors.push(`invalid candle state: ${c.state}`);
  }

  if (errors.length > 0) {
    throw new ValidationError(`Candle validation failed: ${errors.join('; ')}`, errors);
  }
  return true;
}

/**
 * Validates a raw price tick.
 * @param {object} t
 * @returns {boolean}
 */
export function validateTick(t) {
  const errors = [];
  if (!t || typeof t !== 'object') {
    throw new ValidationError('Tick must be an object');
  }
  if (!t.symbol || typeof t.symbol !== 'string') errors.push('symbol required');
  if (typeof t.price !== 'number' || isNaN(t.price) || t.price <= 0) errors.push('price must be positive number');
  if (typeof t.timestamp !== 'number' || isNaN(t.timestamp) || t.timestamp <= 0) errors.push('timestamp required');

  if (t.bid !== undefined && t.ask !== undefined) {
    if (t.bid > t.ask) errors.push(`inverted quote: bid (${t.bid}) > ask (${t.ask})`);
  }

  if (errors.length > 0) {
    throw new ValidationError(`Tick validation failed: ${errors.join('; ')}`, errors);
  }
  return true;
}

/**
 * Validates an analysis feature object.
 * @param {object} f
 * @returns {boolean}
 */
export function validateFeature(f) {
  const errors = [];
  if (!f || typeof f !== 'object') throw new ValidationError('Feature must be an object');
  if (!f.id) errors.push('id is required');
  if (!f.kind) errors.push('kind is required');
  if (!['bull', 'bear', 'neutral'].includes(f.direction)) errors.push('direction must be bull, bear, or neutral');
  if (typeof f.eventTime !== 'number') errors.push('eventTime is required');
  if (typeof f.knownAt !== 'number') errors.push('knownAt is required');
  if (f.knownAt < f.eventTime) errors.push('knownAt cannot precede eventTime');
  if (typeof f.confirmedLater !== 'boolean') errors.push('confirmedLater must be boolean');

  if (errors.length > 0) {
    throw new ValidationError(`Feature validation failed: ${errors.join('; ')}`, errors);
  }
  return true;
}

/**
 * Validates a signal object.
 * @param {object} s
 * @returns {boolean}
 */
export function validateSignal(s) {
  const errors = [];
  if (!s || typeof s !== 'object') throw new ValidationError('Signal must be an object');
  if (!s.symbol) errors.push('symbol required');
  if (!s.timeframe) errors.push('timeframe required');
  if (!Object.values(SIGNAL_STATES).includes(s.state)) errors.push(`invalid signal state: ${s.state}`);
  if (typeof s.score !== 'number' || s.score < 0 || s.score > 100) errors.push('score must be 0-100');

  if (errors.length > 0) {
    throw new ValidationError(`Signal validation failed: ${errors.join('; ')}`, errors);
  }
  return true;
}
