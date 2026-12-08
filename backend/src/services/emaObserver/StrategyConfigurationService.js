/**
 * Strategy Configuration Service
 * Manages persistent settings for:
 *   Strategy Owner: SHUBHAM GADEKAR
 *   Official Name:  10 EMA REJECTION + 200 EMA MAGNETIC LINE
 */

import { TIMEFRAME_MS } from '@trading-platform/shared';
import { EMA_OBSERVER_DEFAULTS } from '@trading-platform/engine';

export const SUPPORTED_OBSERVER_TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D'];

export const DEFAULT_EMA_OBSERVER_CONFIG = {
  strategyOwner: 'SHUBHAM GADEKAR',
  strategyName: '10 EMA REJECTION + 200 EMA MAGNETIC LINE',
  active: true,
  instruments: ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'EURUSD'],
  timeframes: ['5m', '15m', '1H'],

  // Indicator protection
  allowPeriodCustomization: false,
  ema10Period: EMA_OBSERVER_DEFAULTS.ema10Period,
  ema10Color: EMA_OBSERVER_DEFAULTS.ema10Color,
  ema200Period: EMA_OBSERVER_DEFAULTS.ema200Period,
  ema200Color: EMA_OBSERVER_DEFAULTS.ema200Color,
  modifiedConfig: false,

  // 10 EMA toggles
  enable10EmaProximity: true,
  enable10EmaTouch: true,
  enable10EmaBullishRejection: true,
  enable10EmaBearishRejection: true,
  enable10EmaCrossover: true,
  enable10EmaSustainedBreakout: true,
  enable10EmaFailedBreakout: true,

  // 200 EMA MAGNETIC LINE toggles
  enableMagneticProximity: true,
  enableMagneticTouch: true,
  enableMagneticBullishRejection: true,
  enableMagneticBearishRejection: true,
  enableMagneticCrossover: true,
  enableMagneticMovingTowards: true,
  enableMagneticMovingAway: true,

  // Candle behaviour & lifecycle toggles
  enableCandlePatterns: true,
  enableFollowThrough: true,
  enableFailedRejection: true,
  enableFreshRetest: true,
  enableRegimeChangeAlerts: true,

  // Sideways Detection & Hysteresis Parameters
  atrPeriod: 14,
  atrBaselineLookback: 20,
  atrContractionThreshold: 0.78,
  atrExpansionThreshold: 1.15,
  emaFlattenWindow: 6,
  emaSlopeAtrThreshold: 0.12,
  emaSlopePctThreshold: 0.035,
  crossingLookbackBars: 14,
  repeatedCrossingThreshold: 3,
  consolidationLookback: 12,
  rangeCompressionThreshold: 2.8,
  minOverlapRatio: 0.50,
  regimeConfirmCandles: 2,
  regimeExitConfirmCandles: 2,
  minSidewaysRejectionStrength: 55,

  // Interaction Rearm & Multi-Axis Candle Cooldowns
  rearmDistancePct: 0.35,
  rearmAtrMultiple: 0.75,
  rearmMinCandles: 2,
  cooldownCandles10Ema: 2,
  cooldownCandlesSideways10Ema: 3,
  cooldownCandles10EmaSignificant: 1,
  cooldownCandlesMagnetic: 2,
  cooldownCandlesMagneticSignificant: 1,
  reduceMagneticProxTouchInSideways: false,
  cooldownOverrides: {},

  // Forming vs Confirmed alert controls & view orientation
  enableFormingAlerts: true,
  enableClosedAlerts: true,
  showBullishObservations: true,
  showBearishObservations: true,
  showMagneticLineObservations: true,

  // Numerical observation thresholds
  proximityPct: 0.20,
  touchTolerancePct: 0.03,
  sustainedConfirmBars: 2,
  rejectionWickRatio: 1.5,
  magneticLookbackBars: 3,
  magneticMoveDeltaPct: 0.08,
  followThroughWindowBars: 3,
  requireFollowThrough: false,
  cooldownSeconds: 60,

  // Notification channels
  channels: {
    inApp: true,
    browser: false,
    sound: true
  }
};

export class StrategyConfigurationService {
  constructor(db = null) {
    this.db = db;
    this.config = this._loadInitial();
  }

  _loadInitial() {
    const saved = this.db?.emaObserverConfig;
    if (saved && typeof saved === 'object') {
      return this._normalizeConfig({ ...DEFAULT_EMA_OBSERVER_CONFIG, ...saved });
    }
    return this._normalizeConfig({ ...DEFAULT_EMA_OBSERVER_CONFIG });
  }

  _normalizeConfig(raw) {
    const validTfSet = new Set(SUPPORTED_OBSERVER_TIMEFRAMES);
    const instruments = Array.from(
      new Set((Array.isArray(raw.instruments) ? raw.instruments : DEFAULT_EMA_OBSERVER_CONFIG.instruments)
        .map((s) => String(s || '').toUpperCase().replace(/[/_-]/g, '').trim())
        .filter(Boolean))
    ).slice(0, 20);

    const timeframes = Array.from(
      new Set((Array.isArray(raw.timeframes) ? raw.timeframes : DEFAULT_EMA_OBSERVER_CONFIG.timeframes)
        .map((tf) => String(tf || '').trim())
        .filter((tf) => validTfSet.has(tf) && TIMEFRAME_MS[tf]))
    );

    const allowCustom = Boolean(raw.allowPeriodCustomization);
    const ema10Period = allowCustom && Number(raw.ema10Period) >= 2 && Number(raw.ema10Period) <= 100
      ? Math.round(Number(raw.ema10Period))
      : EMA_OBSERVER_DEFAULTS.ema10Period;
    const ema200Period = allowCustom && Number(raw.ema200Period) >= 20 && Number(raw.ema200Period) <= 500
      ? Math.round(Number(raw.ema200Period))
      : EMA_OBSERVER_DEFAULTS.ema200Period;

    const modifiedConfig = ema10Period !== 10 || ema200Period !== 200;

    return {
      ...DEFAULT_EMA_OBSERVER_CONFIG,
      ...raw,
      strategyOwner: 'SHUBHAM GADEKAR',
      strategyName: '10 EMA REJECTION + 200 EMA MAGNETIC LINE',
      instruments: instruments.length > 0 ? instruments : ['XAUUSD', 'BTCUSDT'],
      timeframes: timeframes.length > 0 ? timeframes : ['5m'],
      allowPeriodCustomization: allowCustom,
      ema10Period,
      ema10Color: EMA_OBSERVER_DEFAULTS.ema10Color,
      ema200Period,
      ema200Color: EMA_OBSERVER_DEFAULTS.ema200Color,
      modifiedConfig,
      proximityPct: Math.min(5, Math.max(0.02, Number(raw.proximityPct) || 0.20)),
      touchTolerancePct: Math.min(1, Math.max(0.005, Number(raw.touchTolerancePct) || 0.03)),
      sustainedConfirmBars: Math.min(10, Math.max(2, Math.round(Number(raw.sustainedConfirmBars) || 2))),
      rejectionWickRatio: Math.min(10, Math.max(1.0, Number(raw.rejectionWickRatio) || 1.5)),
      magneticLookbackBars: Math.min(20, Math.max(1, Math.round(Number(raw.magneticLookbackBars) || 3))),
      magneticMoveDeltaPct: Math.min(3, Math.max(0.01, Number(raw.magneticMoveDeltaPct) || 0.08)),
      followThroughWindowBars: Math.min(10, Math.max(1, Math.round(Number(raw.followThroughWindowBars) || 3))),
      cooldownSeconds: Math.min(3600, Math.max(0, Math.round(Number(raw.cooldownSeconds ?? 60)))),
      atrPeriod: Math.min(50, Math.max(5, Math.round(Number(raw.atrPeriod) || 14))),
      atrContractionThreshold: Math.min(1.5, Math.max(0.2, Number(raw.atrContractionThreshold) || 0.78)),
      atrExpansionThreshold: Math.min(3.0, Math.max(1.0, Number(raw.atrExpansionThreshold) || 1.15)),
      emaFlattenWindow: Math.min(30, Math.max(3, Math.round(Number(raw.emaFlattenWindow) || 6))),
      emaSlopeAtrThreshold: Math.min(1.0, Math.max(0.01, Number(raw.emaSlopeAtrThreshold) || 0.12)),
      repeatedCrossingThreshold: Math.min(12, Math.max(2, Math.round(Number(raw.repeatedCrossingThreshold) || 3))),
      consolidationLookback: Math.min(40, Math.max(6, Math.round(Number(raw.consolidationLookback) || 12))),
      rangeCompressionThreshold: Math.min(8.0, Math.max(0.5, Number(raw.rangeCompressionThreshold) || 2.8)),
      regimeConfirmCandles: Math.min(6, Math.max(1, Math.round(Number(raw.regimeConfirmCandles) || 2))),
      regimeExitConfirmCandles: Math.min(6, Math.max(1, Math.round(Number(raw.regimeExitConfirmCandles) || 2))),
      minSidewaysRejectionStrength: Math.min(95, Math.max(20, Math.round(Number(raw.minSidewaysRejectionStrength) || 55))),
      rearmDistancePct: Math.min(5, Math.max(0.05, Number(raw.rearmDistancePct) || 0.35)),
      rearmAtrMultiple: Math.min(4, Math.max(0.1, Number(raw.rearmAtrMultiple) || 0.75)),
      rearmMinCandles: Math.min(12, Math.max(1, Math.round(Number(raw.rearmMinCandles) || 2))),
      cooldownCandles10Ema: Math.min(20, Math.max(0, Math.round(Number(raw.cooldownCandles10Ema ?? 2)))),
      cooldownCandlesSideways10Ema: Math.min(20, Math.max(0, Math.round(Number(raw.cooldownCandlesSideways10Ema ?? 3)))),
      cooldownCandles10EmaSignificant: Math.min(10, Math.max(0, Math.round(Number(raw.cooldownCandles10EmaSignificant ?? 1)))),
      cooldownCandlesMagnetic: Math.min(20, Math.max(0, Math.round(Number(raw.cooldownCandlesMagnetic ?? 2)))),
      cooldownCandlesMagneticSignificant: Math.min(10, Math.max(0, Math.round(Number(raw.cooldownCandlesMagneticSignificant ?? 1)))),
      channels: {
        inApp: raw.channels?.inApp !== false,
        browser: Boolean(raw.channels?.browser),
        sound: raw.channels?.sound !== false
      }
    };
  }

  getConfig() {
    return { ...this.config, channels: { ...this.config.channels } };
  }

  updateConfig(patch = {}) {
    if (!patch || typeof patch !== 'object') return this.getConfig();
    const merged = {
      ...this.config,
      ...patch,
      channels: {
        ...this.config.channels,
        ...(patch.channels || {})
      }
    };
    this.config = this._normalizeConfig(merged);
    if (this.db) {
      this.db.emaObserverConfig = this.getConfig();
      this.db.flushSnapshot?.();
    }
    return this.getConfig();
  }
}
