/**
 * Autonomous Algorithmic Auto-Trader Service
 * Evaluates closed-bar multi-timeframe signals (Structure Trend, Support/Resistance, ORB, SMC, Setup Confluence),
 * strictly verifies LIVE data health, economic blackouts, RRR, and Risk Firewall gates + fingerprint,
 * automatically executes & sizes paper orders, manages +1R breakeven trailing, and logs all decisions.
 */

import { dataHealthTracker } from '../ingest/DataHealthTracker.js';

export class AutoTraderService {
  constructor({ db, riskFirewall, paperBroker, executionController = null, strategyService = null, broadcast }) {
    this.db = db;
    this.riskFirewall = riskFirewall;
    this.paperBroker = paperBroker;
    this.executionController = executionController;
    this.strategyService = strategyService;
    this.broadcast = broadcast || (() => {});

    this.config = {
      enabled: process.env.AUTOTRADER_ENABLED === 'true',
      minScore: 68,
      minConfidence: 50,
      minRRR: 1.5,
      minHealthScore: 70,
      requireConfirmedState: false,
      requireLiveData: true,
      maxOpenBotPositions: 3,
      cooldownMinutes: 15,
      moveToBreakevenAtR: 1.0,
      breakevenBufferR: 0.05,
      trailingEnabled: true,
      trailStartAtR: 1.5,
      trailDistanceR: 0.75,
      timeframes: ['5m', '15m']
    };

    if (this.db?.autoTraderConfig) {
      Object.assign(this.config, this.db.autoTraderConfig);
    }

    this.decisions = [];
    this.lastTradeBySymbol = new Map();
    this.stats = {
      evaluatedSignals: 0,
      executedOrders: 0,
      skippedSignals: 0,
      breakevenMoves: 0,
      lastEvaluationAt: null
    };
  }

  restoreFromDb() {
    if (this.db?.autoTraderConfig) {
      Object.assign(this.config, this.db.autoTraderConfig);
      if (process.env.RESUME_AUTOMATION_ON_BOOT !== 'true' && process.env.AUTOTRADER_ENABLED !== 'true') {
        this.config.enabled = false;
      }
    }
    if (Array.isArray(this.db?.autoTraderDecisions)) {
      this.decisions = this.db.autoTraderDecisions.slice(0, 100);
    }
    if (this.db?.autoTraderStats && typeof this.db.autoTraderStats === 'object') {
      Object.assign(this.stats, this.db.autoTraderStats);
    }
  }

  getConfig() {
    return { ...this.config };
  }

  updateConfig(updates = {}) {
    const numericBounds = {
      minScore: [40, 100],
      minConfidence: [10, 100],
      minRRR: [0.5, 10],
      minHealthScore: [20, 100],
      maxOpenBotPositions: [1, 20],
      cooldownMinutes: [0, 1440],
      moveToBreakevenAtR: [0, 10],
      breakevenBufferR: [0, 1],
      trailStartAtR: [0.2, 10],
      trailDistanceR: [0.1, 5]
    };
    const allowed = [
      'enabled', 'minScore', 'minConfidence', 'minRRR', 'minHealthScore',
      'requireConfirmedState', 'requireLiveData', 'maxOpenBotPositions',
      'cooldownMinutes', 'moveToBreakevenAtR', 'breakevenBufferR',
      'trailingEnabled', 'trailStartAtR', 'trailDistanceR'
    ];
    for (const key of allowed) {
      if (updates[key] !== undefined) {
        if (typeof this.config[key] === 'boolean') {
          this.config[key] = Boolean(updates[key]);
        } else if (typeof this.config[key] === 'number' && Number.isFinite(Number(updates[key]))) {
          let val = Number(updates[key]);
          if (numericBounds[key]) {
            const [lo, hi] = numericBounds[key];
            val = Math.min(hi, Math.max(lo, val));
          }
          this.config[key] = val;
        }
      }
    }
    this._recordAudit('AUTOTRADER_CONFIG_UPDATED', this.config);
    if (this.db) {
      this.db.autoTraderConfig = { ...this.config };
      this.db._scheduleSnapshotSave?.();
    }
    this.broadcast({
      type: 'autotrader.status',
      channel: 'autotrader',
      data: this.getStatus()
    });
    return this.getConfig();
  }

  setEnabled(flag) {
    return this.updateConfig({ enabled: Boolean(flag) });
  }

  getStatus() {
    return {
      config: { ...this.config },
      stats: { ...this.stats },
      recentDecisions: this.decisions.slice(0, 30)
    };
  }

  _recordDecision(decision) {
    const entry = {
      id: `at_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...decision
    };
    this.decisions.unshift(entry);
    if (this.decisions.length > 100) this.decisions.pop();
    if (this.db) {
      this.db.autoTraderDecisions = this.decisions.slice(0, 100);
      this.db.autoTraderStats = { ...this.stats };
      this.db._scheduleSnapshotSave?.();
    }
    this.broadcast({
      type: 'autotrader.decision',
      channel: 'autotrader',
      symbol: decision.symbol,
      data: entry
    });
    return entry;
  }

  _recordAudit(action, details) {
    this.db?.recordAudit?.('AutoTraderService', action, details);
  }

  /**
   * Evaluates a newly closed-bar AlgoAnalyzer snapshot and auto-executes if every rule & risk gate clears.
   */
  onClosedAnalysis(analysis) {
    if (!analysis || !analysis.signal) return null;
    this.stats.evaluatedSignals += 1;
    this.stats.lastEvaluationAt = Date.now();

    const { symbol, timeframe, dataHealth, dataMode, structure, smc, dayTrader, signal } = analysis;
    const plan = signal.tradePlan;

    let isShadowMode = this.executionController?.operatingMode === 'SHADOW';
    if (!this.config.enabled && !isShadowMode) {
      return null;
    }

    if (this.riskFirewall?.getConfig?.()?.kill_switch_active) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED_KILL_SWITCH',
        reason: 'Global Emergency Kill Switch is active',
        score: signal.score, state: signal.state
      });
    }

    if (this.executionController) {
      const gate = this.executionController.assertAutoOrderAllowed({ environment: 'PAPER' });
      isShadowMode = Boolean(gate.shadowMode);
      if (!gate.allowed && !isShadowMode) {
        this.stats.skippedSignals += 1;
        return this._recordDecision({
          symbol, timeframe, action: 'SKIPPED_MODE',
          reason: gate.reason,
          score: signal.score, state: signal.state
        });
      }
    }

    if (!this.config.timeframes.includes(timeframe)) {
      return null;
    }

    // 1. Strictly enforce live data only when requireLiveData is active
    if (this.config.requireLiveData && dataMode !== 'LIVE') {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED',
        reason: `Non-LIVE feed (${dataMode}) rejected for automatic execution`,
        score: signal.score, state: signal.state
      });
    }

    if ((dataHealth || 0) < this.config.minHealthScore) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED',
        reason: `Data health ${dataHealth}/100 below min threshold ${this.config.minHealthScore}`,
        score: signal.score, state: signal.state
      });
    }

    const freshness = dataHealthTracker.getFeedFreshness(symbol);
    if (['WS', 'STREAM', 'POLL'].includes(freshness.transport) && !freshness.fresh) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED_STALE_FEED',
        reason: `${freshness.transport} feed stale/disconnected (${freshness.ageMs}ms > ${freshness.limitMs}ms)`,
        score: signal.score, state: signal.state
      });
    }

    // 2. State & Confluence Score Check
    const allowedStates = this.config.requireConfirmedState ? ['CONFIRMED'] : ['CONFIRMED', 'POTENTIAL'];
    if (!allowedStates.includes(signal.state) || signal.direction === 'neutral' || !plan || !plan.valid) {
      return null; // Natural abstention without noise
    }

    // Apply StrategyService filters if configured for this symbol/timeframe
    let matchedStrategy = null;
    let requiredScore = this.config.minScore;
    let requiredRRR = this.config.minRRR;
    if (this.strategyService) {
      const allStrats = this.strategyService.getStrategies() || [];
      const symTfConfigured = allStrats.filter(s =>
        !s.observationOnly &&
        Array.isArray(s.assets) && (s.assets.includes(symbol) || s.assets.includes('ANY')) &&
        Array.isArray(s.timeframes) && s.timeframes.includes(timeframe)
      );
      if (symTfConfigured.length > 0) {
        const enabledStrats = symTfConfigured.filter(s => s.enabled);
        if (enabledStrats.length === 0) {
          this.stats.skippedSignals += 1;
          return this._recordDecision({
            symbol, timeframe, action: 'SKIPPED_STRATEGY_DISABLED',
            reason: `All strategies covering ${symbol} (${timeframe}) are paused`,
            score: signal.score, state: signal.state
          });
        }
        matchedStrategy = enabledStrats[0];
        requiredScore = Math.min(...enabledStrats.map(s => Number(s.minConfluence) || this.config.minScore));
        requiredRRR = Math.min(...enabledStrats.map(s => Number(s.minRRR) || this.config.minRRR));
      }
    }

    if ((signal.score || 0) < requiredScore || (signal.confidence || 0) < this.config.minConfidence) {
      return null;
    }

    if ((plan.sizing?.rrr || plan.targetR || 0) < requiredRRR) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED',
        reason: `RRR ${plan.sizing?.rrr || plan.targetR} below min ${requiredRRR}`,
        score: signal.score, state: signal.state
      });
    }

    // 3. Portfolio Concurrency (AUTO_ALGO bot slots) & Per-Symbol Cooldown Check
    const portfolio = this.paperBroker.getPortfolio();
    const openPositions = portfolio.positions || [];
    const botPositions = openPositions.filter(p => p.source === 'AUTO_ALGO');
    if (botPositions.length >= this.config.maxOpenBotPositions) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED',
        reason: `Max open bot positions (${this.config.maxOpenBotPositions}) reached`,
        score: signal.score, state: signal.state
      });
    }

    if (openPositions.some(p => p.symbol === symbol)) {
      return null; // Already holding active position on symbol
    }

    const lastAt = this.lastTradeBySymbol.get(symbol) || 0;
    if (Date.now() - lastAt < this.config.cooldownMinutes * 60000) {
      return null;
    }

    // 4. Risk Firewall Validation & Fingerprint Generation
    const qty = plan.sizing && !plan.sizing.rejected ? plan.sizing.lots : null;
    if (!qty || qty <= 0) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'SKIPPED',
        reason: plan.sizing?.details || 'Position sizer returned zero valid size',
        score: signal.score, state: signal.state
      });
    }

    const firewallCheck = this.riskFirewall.checkOrder({
      symbol,
      side: plan.side,
      qty,
      entryPrice: plan.entry,
      stopLoss: plan.stopLoss,
      takeProfit: plan.takeProfit,
      confluenceScore: signal.score
    });

    if (!firewallCheck.passed) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'BLOCKED_BY_FIREWALL',
        reason: firewallCheck.reasons.join('; '),
        score: signal.score, state: signal.state
      });
    }

    // 5. Execute Guarded Automatic Order
    try {
      const setupTags = [
        ...(dayTrader?.setups || []).map(s => s.label),
        dayTrader?.orb?.triggered ? `ORB ${dayTrader.orb.direction.toUpperCase()}` : null,
        structure?.trend,
        smc?.killzone?.name
      ].filter(Boolean);

      if (isShadowMode) {
        if (!Array.isArray(this.db.shadowTrades)) this.db.shadowTrades = [];
        const shadowTrade = {
          id: `shd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          symbol,
          timeframe,
          side: plan.side,
          qty,
          entryPrice: plan.entry,
          stopLoss: plan.stopLoss,
          takeProfit: plan.takeProfit,
          score: signal.score,
          confidence: signal.confidence,
          strategyId: matchedStrategy?.id || null,
          setupContext: setupTags.join(' • '),
          status: 'SHADOW_OPEN',
          pnlR: 0,
          openedAt: Date.now()
        };
        this.db.shadowTrades.unshift(shadowTrade);
        if (this.db.shadowTrades.length > 500) this.db.shadowTrades.pop();
        this.lastTradeBySymbol.set(symbol, Date.now());
        this.db._scheduleSnapshotSave?.();
        return this._recordDecision({
          symbol,
          timeframe,
          action: 'SHADOW_LOGGED',
          side: plan.side,
          qty,
          entry: plan.entry,
          stopLoss: plan.stopLoss,
          takeProfit: plan.takeProfit,
          trend: structure?.trend,
          setup: setupTags[0] || 'Multi-Factor Confluence',
          score: signal.score,
          confidence: signal.confidence,
          state: signal.state,
          reason: `Shadow-logged ${plan.side} ${qty} ${symbol} without touching paper balance`
        });
      }

      const submitted = this.paperBroker.submitOrder({
        symbol,
        side: plan.side,
        qty,
        entryPrice: plan.entry,
        stopLoss: plan.stopLoss,
        takeProfit: plan.takeProfit,
        confluenceScore: signal.score,
        signalHash: signal.eventHash,
        strategyId: matchedStrategy?.id || null,
        setupContext: setupTags.join(' • '),
        source: 'AUTO_ALGO',
        environment: 'PAPER',
        idempotencyKey: signal.eventHash ? `auto_${signal.eventHash}` : undefined,
        fingerprint: firewallCheck.fingerprint,
        confirmed: true
      });

      const fillPrice = submitted?.position?.entryPrice ?? submitted?.order?.fillPrice ?? plan.entry;
      this.lastTradeBySymbol.set(symbol, Date.now());
      this.stats.executedOrders += 1;
      this._recordAudit('AUTO_ORDER_EXECUTED', {
        orderId: submitted?.order?.id || null,
        symbol,
        side: plan.side,
        qty,
        fillPrice,
        stopLoss: plan.stopLoss,
        takeProfit: plan.takeProfit,
        score: signal.score,
        trend: structure?.trend,
        srSupport: structure?.nearestSupport?.level ?? null,
        srResistance: structure?.nearestResistance?.level ?? null,
        signalHash: signal.eventHash
      });

      const outcomeAction = submitted?.order?.status === 'RESTING' ? 'RESTING' : 'EXECUTED';
      return this._recordDecision({
        symbol,
        timeframe,
        action: outcomeAction,
        side: plan.side,
        qty,
        entry: fillPrice,
        stopLoss: plan.stopLoss,
        takeProfit: plan.takeProfit,
        trend: structure?.trend,
        setup: setupTags[0] || 'Multi-Factor Confluence',
        score: signal.score,
        confidence: signal.confidence,
        state: signal.state,
        fingerprint: firewallCheck.fingerprint,
        reason: `Auto-executed ${plan.side} ${qty} ${symbol} (${signal.state} ${signal.score}/100, RRR ${plan.targetR})`
      });
    } catch (err) {
      this.stats.skippedSignals += 1;
      return this._recordDecision({
        symbol, timeframe, action: 'ERROR',
        reason: err.message,
        score: signal.score, state: signal.state
      });
    }
  }

  /**
   * Manages +1R breakeven lock (with spread/commission buffer) AND dynamic monotonic Trailing Stop Loss beyond entry!
   */
  onTick(tick) {
    if (!tick || !Number.isFinite(tick.price) || tick.isSynthetic) return;

    // Resolve hypothetical SHADOW_OPEN trades against live price ticks (never affects paper cash)
    if (Array.isArray(this.db.shadowTrades) && this.db.shadowTrades.length > 0) {
      let shadowChanged = false;
      for (const st of this.db.shadowTrades) {
        if (st.symbol !== tick.symbol || st.status !== 'SHADOW_OPEN') continue;
        const isLong = st.side === 'BUY';
        const hitSL = st.stopLoss && (isLong ? tick.price <= st.stopLoss : tick.price >= st.stopLoss);
        const hitTP = st.takeProfit && (isLong ? tick.price >= st.takeProfit : tick.price <= st.takeProfit);
        if (hitSL || hitTP) {
          const risk = Math.abs(st.entryPrice - (st.stopLoss || st.entryPrice));
          const exitPx = hitSL ? st.stopLoss : st.takeProfit;
          const diff = isLong ? (exitPx - st.entryPrice) : (st.entryPrice - exitPx);
          st.status = hitTP && !hitSL ? 'SHADOW_WIN' : 'SHADOW_LOSS';
          st.exitPrice = exitPx;
          st.pnlR = risk > 0 ? Number((diff / risk).toFixed(2)) : 0;
          st.closedAt = Date.now();
          shadowChanged = true;
        }
      }
      if (shadowChanged) this.db._scheduleSnapshotSave?.();
    }

    if (!this.config.enabled) return;
    if (this.config.moveToBreakevenAtR <= 0 && !this.config.trailingEnabled) return;

    const sym = tick.symbol;
    const acct = this.db.paperAccount;
    if (!acct || !Array.isArray(acct.positions)) return;

    let moved = false;
    for (const pos of acct.positions) {
      if (pos.symbol !== sym || pos.source !== 'AUTO_ALGO') continue;
      const activeStop = pos.stopLoss ?? pos.initialStopLoss;
      if (!activeStop) {
        if (!pos._missingStopAlerted) {
          pos._missingStopAlerted = true;
          this._recordAudit('RISK_ALERT_MISSING_STOP', { positionId: pos.id, symbol: sym });
        }
        continue;
      }
      if (!pos.stopLoss) pos.stopLoss = activeStop;
      const initRisk = pos.initialRiskPerUnit || Math.abs(pos.entryPrice - activeStop);
      if (initRisk <= 0) continue;

      const isLong = pos.side === 'BUY';
      const favorable = isLong ? (tick.price - pos.entryPrice) : (pos.entryPrice - tick.price);

      // 1. Breakeven Lock with slight positive fee buffer (+0.05R)
      if (this.config.moveToBreakevenAtR > 0 && !pos.breakevenLocked && favorable >= initRisk * this.config.moveToBreakevenAtR) {
        pos.initialRiskPerUnit = initRisk;
        const buf = initRisk * (this.config.breakevenBufferR ?? 0.05);
        const beStop = isLong ? pos.entryPrice + buf : pos.entryPrice - buf;
        const improved = isLong ? (beStop > pos.stopLoss && beStop < tick.price) : (beStop < pos.stopLoss && beStop > tick.price);
        if (improved) {
          pos.stopLoss = Number(beStop.toFixed(6));
          pos.breakevenLocked = true;
          pos.slMoved = true;
          this.stats.breakevenMoves += 1;
          moved = true;

          this._recordAudit('AUTO_BREAKEVEN_LOCKED', { positionId: pos.id, symbol: sym, newStopLoss: pos.stopLoss });
          this._recordDecision({
            symbol: sym,
            timeframe: 'tick',
            action: 'BREAKEVEN_LOCKED',
            side: pos.side,
            entry: pos.entryPrice,
            stopLoss: pos.stopLoss,
            reason: `Moved stop to ${pos.stopLoss} (+${this.config.breakevenBufferR ?? 0.05}R buffer) after reaching +${this.config.moveToBreakevenAtR}R`
          });
        }
      }

      // 2. Monotonic Profit-Locking Trailing Stop once price exceeds trailStartAtR
      if (this.config.trailingEnabled) {
        const startR = this.config.trailStartAtR ?? 1.5;
        const distR = this.config.trailDistanceR ?? 0.75;
        const peakPrice = isLong ? Math.max(pos.mfePrice || tick.price, tick.price) : Math.min(pos.maePrice || tick.price, tick.price);
        const peakFavorable = isLong ? (peakPrice - pos.entryPrice) : (pos.entryPrice - peakPrice);

        if (peakFavorable >= initRisk * startR) {
          const desiredSl = isLong
            ? peakPrice - initRisk * distR
            : peakPrice + initRisk * distR;
          const strictImprove = isLong
            ? (desiredSl > pos.stopLoss && desiredSl < tick.price)
            : (desiredSl < pos.stopLoss && desiredSl > tick.price);
          if (strictImprove) {
            pos.initialRiskPerUnit = initRisk;
            pos.stopLoss = Number(desiredSl.toFixed(6));
            pos.breakevenLocked = true;
            pos.slMoved = true;
            this.stats.trailingMoves = (this.stats.trailingMoves || 0) + 1;
            moved = true;

            this._recordAudit('AUTO_TRAILING_SL_MOVED', { positionId: pos.id, symbol: sym, newStopLoss: pos.stopLoss });
          }
        }
      }
    }

    if (moved) {
      this.db?._scheduleSnapshotSave?.();
      this.broadcast({
        type: 'paper.portfolio',
        channel: 'status',
        data: this.paperBroker.getPortfolio()
      });
    }
  }
}
