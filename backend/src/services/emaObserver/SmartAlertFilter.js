/**
 * Smart Alert Filter, Interaction Lifecycle Manager & Candle-Based Cooldown System
 * Implements:
 *   - ONE CONTINUOUS EMA INTERACTION = ONE PRIMARY ALERT
 *   - Multi-axis candle-based cooldowns (Instrument x Timeframe x EMA Type x Category x Regime)
 *   - Sideways noise suppression for 10 EMA while keeping significant rejections/breakouts & independent MAGNETIC LINE monitoring active
 *   - Zero silent drops (suppressed & duplicate events preserve explicit reasons for audit)
 */

const LIFECYCLE_PRIORITIES = {
  REARMED: 0,
  EXITED_ZONE: 0,
  APPROACHING: 1,
  MOVED_AWAY: 1,
  TOUCHED: 2,
  REJECTION_FORMING: 3,
  REJECTION_CONFIRMED: 4,
  FAILED: 5,
  INVALIDATED: 5
};

export class InteractionLifecycleManager {
  constructor() {
    this.states = new Map(); // `${symbol}:${timeframe}:${emaType}` -> interaction state record
  }

  _getKey(symbol, timeframe, emaType) {
    return `${symbol}:${timeframe}:${emaType}`;
  }

  getState(symbol, timeframe, emaType = '10_EMA') {
    const key = this._getKey(symbol, timeframe, emaType);
    if (!this.states.has(key)) {
      this.states.set(key, {
        lifecycleState: 'REARMED',
        primaryAlertEmitted: false,
        hasPreviouslyInteracted: false,
        eligibleForFreshRetest: false,
        exitedCandleCount: 0,
        moveAwayEmittedSinceTouch: false,
        lastUpdatedCandleTs: 0,
        interactionOpenedAt: null
      });
      if (this.states.size > 600) {
        this.states.delete(this.states.keys().next().value);
      }
    }
    return this.states.get(key);
  }

  /**
   * Evaluates price separation after an interaction so rearming requires sufficient
   * ATR/percentage distance AND minimum elapsed candles (never resets on tiny jitter).
   */
  updateZoneSeparation({ symbol, timeframe, emaType, price, emaValue, atr, candleTimestamp, isClosedCandle, config = {} }) {
    const st = this.getState(symbol, timeframe, emaType);
    if (!Number.isFinite(price) || !Number.isFinite(emaValue) || emaValue <= 0) return st;

    const rearmPct = Number(config.rearmDistancePct) || 0.35;
    const rearmAtrMult = Number(config.rearmAtrMultiple) || 0.75;
    const minExitCandles = Math.max(1, Math.round(Number(config.rearmMinCandles) || 2));

    const absDist = Math.abs(price - emaValue);
    const minSeparationAbs = Number.isFinite(atr) && atr > 0
      ? Math.max(emaValue * (rearmPct / 100), atr * rearmAtrMult)
      : emaValue * (rearmPct / 100);

    const isOutsideRearmZone = absDist >= minSeparationAbs;
    const isNewBar = candleTimestamp && candleTimestamp > st.lastUpdatedCandleTs;

    if (isOutsideRearmZone && st.lifecycleState !== 'REARMED') {
      if (isClosedCandle || isNewBar) {
        st.exitedCandleCount++;
        st.lastUpdatedCandleTs = Math.max(st.lastUpdatedCandleTs, candleTimestamp || 0);
      }
      if (st.lifecycleState !== 'EXITED_ZONE' && st.lifecycleState !== 'FAILED' && st.lifecycleState !== 'INVALIDATED') {
        st.lifecycleState = 'EXITED_ZONE';
      }
      if (st.exitedCandleCount >= minExitCandles) {
        st.lifecycleState = 'REARMED';
        st.primaryAlertEmitted = false;
        st.exitedCandleCount = 0;
        if (st.hasPreviouslyInteracted) {
          st.eligibleForFreshRetest = true;
        }
      }
    } else if (!isOutsideRearmZone) {
      st.exitedCandleCount = 0;
    }

    return st;
  }

  recordOutcome({ symbol, timeframe, emaType, nextLifecycleState, candleTimestamp }) {
    const st = this.getState(symbol, timeframe, emaType);
    st.lifecycleState = nextLifecycleState;
    st.lastUpdatedCandleTs = Math.max(st.lastUpdatedCandleTs, candleTimestamp || 0);
    if (nextLifecycleState === 'FAILED' || nextLifecycleState === 'INVALIDATED') {
      st.primaryAlertEmitted = false;
    }
    return st;
  }

  evaluateInteractionEligibility({ symbol, timeframe, emaType, eventType, eventState, candleTimestamp }) {
    const st = this.getState(symbol, timeframe, emaType);

    let mappedStage = 'TOUCHED';
    if (eventType.includes('MOVING_AWAY')) mappedStage = 'MOVED_AWAY';
    else if (eventType.includes('APPROACH') || eventType.includes('MOVING_TOWARDS')) mappedStage = 'APPROACHING';
    else if (eventType.includes('TOUCH') || eventType.includes('FRESH_RETEST')) mappedStage = 'TOUCHED';
    else if (eventType.includes('REJECTION') && eventState === 'FORMING') mappedStage = 'REJECTION_FORMING';
    else if (eventType.includes('REJECTION') && eventState === 'CONFIRMED') mappedStage = 'REJECTION_CONFIRMED';
    else if (eventState === 'FAILED') mappedStage = 'FAILED';
    else if (eventState === 'INVALIDATED') mappedStage = 'INVALIDATED';
    else if (eventType.includes('SUSTAINED') || eventType.includes('CROSS') || eventType.includes('FOLLOW_THROUGH')) mappedStage = 'REJECTION_CONFIRMED';

    // Allow structural state upgrades within the active interaction (e.g. FORMING -> CONFIRMED, FAILED, INVALIDATED),
    // and allow one-shot MOVED_AWAY departure telemetry per zone exit,
    // while blocking repetitive same-level noise once primary interaction alert was already emitted.
    const currPrio = LIFECYCLE_PRIORITIES[st.lifecycleState] ?? 0;
    const nextPrio = LIFECYCLE_PRIORITIES[mappedStage] ?? 1;
    const isDuplicateMoveAway = mappedStage === 'MOVED_AWAY' && (st.moveAwayEmittedSinceTouch || st.lifecycleState === 'MOVED_AWAY');
    const allowMoveAway = mappedStage === 'MOVED_AWAY' && !st.moveAwayEmittedSinceTouch;

    if (isDuplicateMoveAway || (!allowMoveAway && st.primaryAlertEmitted && nextPrio <= currPrio && nextPrio <= LIFECYCLE_PRIORITIES.TOUCHED)) {
      return { allowed: false, reason: 'SAME_CONTINUOUS_INTERACTION', interactionState: st.lifecycleState };
    }

    st.lifecycleState = mappedStage;
    st.hasPreviouslyInteracted = true;
    if (mappedStage === 'MOVED_AWAY') {
      st.moveAwayEmittedSinceTouch = true;
    } else {
      st.moveAwayEmittedSinceTouch = false;
    }
    if (mappedStage !== 'APPROACHING' && mappedStage !== 'MOVED_AWAY') {
      st.primaryAlertEmitted = true;
    }
    if (mappedStage === 'FAILED' || mappedStage === 'INVALIDATED') {
      st.primaryAlertEmitted = false;
    }
    if (eventType === 'FRESH_RETEST_10_EMA') {
      st.eligibleForFreshRetest = false;
    }
    st.interactionOpenedAt = st.interactionOpenedAt || candleTimestamp || Date.now();
    return { allowed: true, interactionState: st.lifecycleState };
  }
}

export class AlertCooldownManager {
  constructor() {
    this.lastAlertBar = new Map(); // axis key -> { barIndex, candleTimestamp, emittedAt }
  }

  _buildAxisKey({ symbol, timeframe, emaType, category, regime, tier = 'ROUTINE' }) {
    return `${symbol}:${timeframe}:${emaType}:${category}:${regime}:${tier}`;
  }

  resolveCooldownCandles({ symbol, timeframe, emaType, eventType, category, regime, config = {} }) {
    const customMap = config.cooldownOverrides || {};
    const specificKey = `${symbol}:${timeframe}:${emaType}:${category}:${regime}`;
    if (Number.isFinite(Number(customMap[specificKey]))) {
      return Math.max(0, Math.round(Number(customMap[specificKey])));
    }

    // Independent MAGNETIC LINE rules
    if (emaType === 'MAGNETIC_LINE') {
      if (eventType.includes('REJECTION') || eventType.includes('CROSS')) {
        return Math.max(0, Math.round(Number(config.cooldownCandlesMagneticSignificant ?? 1)));
      }
      return Math.max(0, Math.round(Number(config.cooldownCandlesMagnetic ?? 2)));
    }

    // 10 EMA cooldowns depend on regime & significance
    if (regime === 'SIDEWAYS') {
      if (eventType === 'APPROACHING_10_EMA' || eventType === 'TOUCHING_10_EMA') {
        return Math.max(1, Math.round(Number(config.cooldownCandlesSideways10Ema ?? 3)));
      }
    }
    if (eventType.includes('REJECTION') || eventType.includes('SUSTAINED') || eventType.includes('FAILED')) {
      return Math.max(0, Math.round(Number(config.cooldownCandles10EmaSignificant ?? 1)));
    }
    return Math.max(0, Math.round(Number(config.cooldownCandles10Ema ?? 2)));
  }

  checkAndRecord({ symbol, timeframe, emaType, eventType, eventState = 'CONFIRMED', category, regime, tier = 'ROUTINE', barIndex, candleTimestamp, config = {} }) {
    const cooldownCandles = this.resolveCooldownCandles({ symbol, timeframe, emaType, eventType, category, regime, config });
    if (cooldownCandles <= 0) return { allowed: true, cooldownCandles: 0 };

    const axisKey = this._buildAxisKey({ symbol, timeframe, emaType, category, regime, tier });
    const prev = this.lastAlertBar.get(axisKey);

    if (prev && Number.isFinite(barIndex) && Number.isFinite(prev.barIndex)) {
      const isSameCandleConfirmUpgrade = prev.candleTimestamp === candleTimestamp
        && prev.eventType === eventType
        && prev.eventState === 'FORMING'
        && eventState === 'CONFIRMED';
      const barsSince = barIndex - prev.barIndex;
      if (!isSameCandleConfirmUpgrade && barsSince >= 0 && barsSince < cooldownCandles) {
        return {
          allowed: false,
          reason: `COOLDOWN_ACTIVE_${cooldownCandles}_CANDLES`,
          barsRemaining: cooldownCandles - barsSince
        };
      }
    }

    this.lastAlertBar.set(axisKey, { barIndex, candleTimestamp, eventType, eventState, emittedAt: Date.now() });
    if (this.lastAlertBar.size > 3000) {
      this.lastAlertBar.delete(this.lastAlertBar.keys().next().value);
    }
    return { allowed: true, cooldownCandles };
  }
}

export class SmartAlertFilter {
  constructor() {
    this.interactionManager = new InteractionLifecycleManager();
    this.cooldownManager = new AlertCooldownManager();
  }

  evaluate({
    symbol,
    timeframe,
    rawEvent,
    regime = 'DIRECTIONAL',
    candleBehaviour = null,
    price,
    ema10,
    ema200,
    atr,
    candleTimestamp,
    barIndex,
    isClosedCandle,
    config = {}
  }) {
    const emaType = rawEvent.category === 'MAGNETIC_LINE' ? 'MAGNETIC_LINE' : '10_EMA';
    const emaVal = emaType === 'MAGNETIC_LINE' ? ema200 : ema10;

    // Update separation state first so rearm checks stay accurate
    this.interactionManager.updateZoneSeparation({
      symbol,
      timeframe,
      emaType,
      price,
      emaValue: emaVal,
      atr,
      candleTimestamp,
      isClosedCandle,
      config
    });

    const evtType = rawEvent.eventType || '';
    const minRejStrength = Number(config.minSidewaysRejectionStrength) || 55;
    const rejStrength = Number(candleBehaviour?.rejectionStrength) || 0;

    // 1. Always retain critical structural / lifecycle events across every regime
    const isCriticalAlwaysRetain =
      evtType === 'REGIME_CHANGED'
      || evtType === 'SUSTAINED_ABOVE_10_EMA'
      || evtType === 'SUSTAINED_BELOW_10_EMA'
      || evtType === 'FAILED_TO_SUSTAIN_ABOVE_10_EMA'
      || evtType === 'FAILED_TO_SUSTAIN_BELOW_10_EMA'
      || evtType === 'FAILED_REJECTION'
      || evtType === 'FOLLOW_THROUGH_CONFIRMED';

    const isStrongRejection =
      evtType.includes('REJECTION')
      && rawEvent.classification !== 'WEAK_REJECTION'
      && rejStrength >= minRejStrength;

    // 2. MAGNETIC LINE Independence: never suppressed solely because 10 EMA is SIDEWAYS!
    if (emaType === 'MAGNETIC_LINE') {
      if (regime === 'SIDEWAYS' && config.reduceMagneticProxTouchInSideways && (evtType === 'MAGNETIC_LINE_APPROACH' || evtType === 'MAGNETIC_LINE_TOUCH')) {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: 'MAGNETIC_LINE_SIDEWAYS_OPTIONAL_REDUCTION',
          sidewaysFilterStatus: 'OPTIONAL_MAGNETIC_REDUCTION',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }
      // Significant Magnetic Line rejections & crossovers bypass continuous touch lock cleanly
      if (!isStrongRejection && !evtType.includes('CROSS') && !isCriticalAlwaysRetain) {
        const inter = this.interactionManager.evaluateInteractionEligibility({
          symbol, timeframe, emaType, eventType: evtType, eventState: rawEvent.state, candleTimestamp
        });
        if (!inter.allowed) {
          return {
            action: 'DUPLICATE',
            deliveryState: 'DUPLICATE',
            suppressionReason: inter.reason,
            sidewaysFilterStatus: 'INDEPENDENT_MAGNETIC_MONITORING',
            interactionState: inter.interactionState
          };
        }
      }

      const tier = (isStrongRejection || evtType.includes('CROSS') || isCriticalAlwaysRetain) ? 'SIGNIFICANT' : 'ROUTINE';
      const cd = this.cooldownManager.checkAndRecord({
        symbol, timeframe, emaType, eventType: evtType, eventState: rawEvent.state, category: rawEvent.category || 'MAGNETIC_LINE', regime, tier, barIndex, candleTimestamp, config
      });
      if (!cd.allowed) {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: cd.reason,
          sidewaysFilterStatus: 'INDEPENDENT_MAGNETIC_MONITORING',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }

      return {
        action: 'DELIVER',
        deliveryState: 'DELIVERED',
        suppressionReason: null,
        sidewaysFilterStatus: 'INDEPENDENT_MAGNETIC_MONITORING',
        interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
      };
    }

    // 3. 10 EMA Smart Filtering during SIDEWAYS conditions
    if (regime === 'SIDEWAYS' && !isCriticalAlwaysRetain && !isStrongRejection) {
      if (evtType === 'APPROACHING_10_EMA') {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: 'SIDEWAYS_10EMA_PROXIMITY_SUPPRESSED',
          sidewaysFilterStatus: 'FILTERED_IN_SIDEWAYS',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }
      if (evtType === 'TOUCHING_10_EMA') {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: 'SIDEWAYS_REPETITIVE_TOUCH_SUPPRESSED',
          sidewaysFilterStatus: 'FILTERED_IN_SIDEWAYS',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }
      if (rawEvent.classification === 'WEAK_REJECTION' || (evtType.includes('REJECTION') && rejStrength < minRejStrength)) {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: 'SIDEWAYS_WEAK_REJECTION_SUPPRESSED',
          sidewaysFilterStatus: 'FILTERED_IN_SIDEWAYS',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }
      if (evtType === 'CROSS_ABOVE_10_EMA' || evtType === 'CROSS_BELOW_10_EMA') {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: 'SIDEWAYS_REPETITIVE_CROSSOVER_SUPPRESSED',
          sidewaysFilterStatus: 'FILTERED_IN_SIDEWAYS',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }
    }

    // 4. Interaction Lifecycle deduplication (ONE CONTINUOUS INTERACTION = ONE ALERT)
    if (!isCriticalAlwaysRetain && !isStrongRejection) {
      const inter = this.interactionManager.evaluateInteractionEligibility({
        symbol, timeframe, emaType, eventType: evtType, eventState: rawEvent.state, candleTimestamp
      });
      if (!inter.allowed) {
        return {
          action: 'DUPLICATE',
          deliveryState: 'DUPLICATE',
          suppressionReason: inter.reason,
          sidewaysFilterStatus: regime === 'SIDEWAYS' ? 'SIDEWAYS_ACTIVE' : 'NORMAL',
          interactionState: inter.interactionState
        };
      }
    } else {
      this.interactionManager.evaluateInteractionEligibility({
        symbol, timeframe, emaType, eventType: evtType, eventState: rawEvent.state, candleTimestamp
      });
    }

    // 5. Candle-based Multi-Axis Cooldown enforcement (critical regime/breakout/follow-through events bypass cooldowns)
    if (!isCriticalAlwaysRetain) {
      const tier = isStrongRejection ? 'SIGNIFICANT' : 'ROUTINE';
      const cd = this.cooldownManager.checkAndRecord({
        symbol, timeframe, emaType, eventType: evtType, eventState: rawEvent.state, category: rawEvent.category || '10EMA', regime, tier, barIndex, candleTimestamp, config
      });
      if (!cd.allowed) {
        return {
          action: 'SUPPRESS',
          deliveryState: 'SUPPRESSED',
          suppressionReason: cd.reason,
          sidewaysFilterStatus: regime === 'SIDEWAYS' ? 'SIDEWAYS_ACTIVE' : 'NORMAL',
          interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
        };
      }
    }

    return {
      action: 'DELIVER',
      deliveryState: 'DELIVERED',
      suppressionReason: null,
      sidewaysFilterStatus: regime === 'SIDEWAYS'
        ? (isStrongRejection || isCriticalAlwaysRetain ? 'SIGNIFICANT_EVENT_RETAINED_IN_SIDEWAYS' : 'SIDEWAYS_ACTIVE')
        : 'NORMAL',
      interactionState: this.interactionManager.getState(symbol, timeframe, emaType).lifecycleState
    };
  }
}
