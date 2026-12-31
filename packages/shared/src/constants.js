/**
 * System Constants and Enums
 */

export const TIMEFRAMES = {
  M1: '1m',
  M3: '3m',
  M5: '5m',
  M15: '15m',
  M30: '30m',
  H1: '1H',
  H4: '4H',
  D1: '1D',
  W1: '1W'
};

export const TIMEFRAME_MS = {
  '1m': 60 * 1000,
  '3m': 3 * 60 * 1000,
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '30m': 30 * 60 * 1000,
  '1H': 60 * 60 * 1000,
  '4H': 4 * 60 * 60 * 1000,
  '1D': 24 * 60 * 60 * 1000,
  '1W': 7 * 24 * 60 * 60 * 1000
};

export const DATA_MODES = {
  LIVE: 'LIVE',
  DELAYED: 'DELAYED',
  HISTORICAL: 'HISTORICAL',
  REPLAY: 'REPLAY',
  CACHED: 'CACHED',
  SYNTHETIC: 'SYNTHETIC'
};

export const CANDLE_STATES = {
  FORMING: 'FORMING',
  CLOSED: 'CLOSED',
  REVISED: 'REVISED'
};

export const SIGNAL_STATES = {
  NO_TRADE: 'NO_TRADE',
  WATCH: 'WATCH',
  POTENTIAL: 'POTENTIAL',
  CONFIRMED: 'CONFIRMED',
  INVALIDATED: 'INVALIDATED',
  EXPIRED: 'EXPIRED'
};

export const VOLUME_TYPES = {
  EXCHANGE: 'EXCHANGE',
  REAL: 'REAL',
  TICK: 'TICK',
  PROXY: 'PROXY'
};

export const TRADING_STYLES = {
  SCALPING: 'SCALPING',
  INTRADAY: 'INTRADAY',
  SWING: 'SWING',
  POSITION: 'POSITION'
};

export const STYLE_CONFIGS = {
  SCALPING: {
    htf: '15m',
    mtf: '5m',
    ltf: '1m',
    minRRR: 1.5,
    stopBufferATR: 1.0,
    targetMethod: 'NEAREST_LIQUIDITY',
    maxHoldingBars: 30
  },
  INTRADAY: {
    htf: '1H',
    mtf: '15m',
    ltf: '5m',
    minRRR: 2.0,
    stopBufferATR: 1.5,
    targetMethod: 'SESSION_LIQUIDITY',
    maxHoldingBars: 60
  },
  SWING: {
    htf: '1D',
    mtf: '4H',
    ltf: '1H',
    minRRR: 2.5,
    stopBufferATR: 2.0,
    targetMethod: 'OPPOSING_HTF_LIQUIDITY',
    maxHoldingBars: 120
  },
  POSITION: {
    htf: '1W',
    mtf: '1D',
    ltf: '4H',
    minRRR: 3.0,
    stopBufferATR: 2.5,
    targetMethod: 'MAJOR_EXTENSIONS',
    maxHoldingBars: 300
  }
};

export const EVIDENCE_GROUPS = {
  STRUCTURE: { name: 'STRUCTURE', defaultWeight: 20 },
  LIQUIDITY: { name: 'LIQUIDITY', defaultWeight: 15 },
  ZONES: { name: 'ZONES', defaultWeight: 18 },
  MTF: { name: 'MTF', defaultWeight: 12 },
  TREND_FILTER: { name: 'TREND_FILTER', defaultWeight: 8 },
  MOMENTUM: { name: 'MOMENTUM', defaultWeight: 6 },
  VOLUME: { name: 'VOLUME', defaultWeight: 8 },
  PATTERN: { name: 'PATTERN', defaultWeight: 4 },
  CONTEXT: { name: 'CONTEXT', defaultWeight: 9 }
};

export const RRR_CLASSIFICATION = [
  { min: 0.0, max: 1.0, label: 'Poor', color: '#ef4444' },
  { min: 1.0, max: 1.5, label: 'Weak', color: '#f59e0b' },
  { min: 1.5, max: 2.0, label: 'Acceptable', color: '#3b82f6' },
  { min: 2.0, max: 3.0, label: 'Good', color: '#10b981' },
  { min: 3.0, max: Infinity, label: 'Strong', color: '#059669' }
];

export const VETO_REASONS = {
  HTF_CONFLICT: 'HTF_CONFLICT',
  NEWS_WINDOW: 'NEWS_WINDOW',
  DATA_QUALITY: 'DATA_QUALITY',
  EXCESSIVE_SPREAD: 'EXCESSIVE_SPREAD',
  INSUFFICIENT_RRR: 'INSUFFICIENT_RRR',
  REGIME_MISMATCH: 'REGIME_MISMATCH',
  DAILY_LOSS_LOCK: 'DAILY_LOSS_LOCK',
  RISK_OF_RUIN: 'RISK_OF_RUIN'
};
