/**
 * Execution Mode & Environment Controller
 * Strictly enforces:
 *   1) Environment isolation: PAPER vs LIVE (LIVE gated behind verified broker credentials + explicit operator authorization)
 *   2) Operating Mode: ANALYSIS_ONLY | MANUAL | SHADOW | AUTOMATED
 *   3) Immutable audit logging for every mode switch, environment change, and blocked LIVE attempt
 */

export const OPERATING_MODES = ['ANALYSIS_ONLY', 'MANUAL', 'SHADOW', 'AUTOMATED'];
export const EXECUTION_ENVIRONMENTS = ['PAPER', 'LIVE'];

export class ExecutionController {
  constructor({ db, providerRegistry = null, broadcast = null } = {}) {
    this.db = db;
    this.providerRegistry = providerRegistry;
    this.broadcast = broadcast || (() => {});

    this.operatingMode = 'ANALYSIS_ONLY';
    this.environment = 'PAPER';
    this.liveAuthorization = {
      authorized: false,
      liveAutomatedAuthorized: false,
      broker: null,
      authorizedAt: null,
      authorizedBy: null
    };

    this.restoreFromDb();
  }

  restoreFromDb() {
    const saved = this.db?.executionConfig;
    if (!saved || typeof saved !== 'object') return;
    if (OPERATING_MODES.includes(saved.operatingMode)) {
      // Never silently resume autonomous execution after a restart without explicit opt-in
      this.operatingMode = (saved.operatingMode === 'AUTOMATED' && process.env.RESUME_AUTOMATION_ON_BOOT !== 'true')
        ? 'MANUAL'
        : saved.operatingMode;
    }
    // Live mode never auto-resumes across server restarts for safety; must re-authorize explicitly
    this.environment = 'PAPER';
    this.liveAuthorization.authorized = false;
    this.liveAuthorization.liveAutomatedAuthorized = false;
  }

  _persist() {
    if (!this.db) return;
    this.db.executionConfig = {
      operatingMode: this.operatingMode,
      environment: this.environment,
      updatedAt: Date.now()
    };
    this.db.flushSnapshot?.();
    this.broadcast({
      type: 'execution.state',
      channel: 'status',
      data: this.getState()
    });
  }

  getBrokerReadiness() {
    const oanda = this.providerRegistry?.oanda;
    const oandaConfigured = Boolean(oanda?.isLiveConfigured);
    const oandaPracticeConfigured = Boolean(oanda?.isConfigured && !oanda?.isLiveConfigured);
    const binanceConfigured = Boolean(process.env.BINANCE_API_KEY && process.env.BINANCE_API_SECRET);
    const brokers = [
      { id: 'OANDA', label: 'OANDA v20', configured: oandaConfigured, practiceConfigured: oandaPracticeConfigured, assetClasses: ['FOREX', 'METALS'] },
      { id: 'BINANCE', label: 'Binance Spot/Futures', configured: binanceConfigured, assetClasses: ['CRYPTO'] },
      { id: 'INTERACTIVE_BROKERS', label: 'Interactive Brokers TWS/CP', configured: false, assetClasses: ['EQUITIES', 'FUTURES'] },
      { id: 'MT5', label: 'MetaTrader 5 Bridge', configured: false, assetClasses: ['FOREX', 'CFDS'] },
      { id: 'ZERODHA_KITE', label: 'Zerodha Kite Connect', configured: false, assetClasses: ['NSE_EQUITIES'] }
    ];
    return {
      brokers,
      hasVerifiedLiveBroker: brokers.some(b => b.configured)
    };
  }

  getState() {
    const readiness = this.getBrokerReadiness();
    return {
      operatingMode: this.operatingMode,
      environment: this.environment,
      paperIsolated: true,
      liveAuthorized: this.liveAuthorization.authorized,
      liveAutomatedAuthorized: this.liveAuthorization.liveAutomatedAuthorized,
      authorizedBroker: this.liveAuthorization.broker,
      authorizedAt: this.liveAuthorization.authorizedAt,
      ...readiness
    };
  }

  setOperatingMode(mode, { actor = 'operator' } = {}) {
    const normalized = String(mode || '').toUpperCase().trim();
    if (!OPERATING_MODES.includes(normalized)) {
      const err = new Error(`Invalid operatingMode "${mode}". Allowed: ${OPERATING_MODES.join(', ')}`);
      err.code = 'INVALID_OPERATING_MODE';
      err.statusCode = 400;
      throw err;
    }
    const previous = this.operatingMode;
    this.operatingMode = normalized;
    this.db?.recordAudit?.(actor, 'EXECUTION_MODE_CHANGED', { from: previous, to: normalized, environment: this.environment });
    this._persist();
    return this.getState();
  }

  switchEnvironment(targetEnv, { confirmLiveAuthorization = false, broker = 'AUTO', allowAutomated = false, actor = 'operator' } = {}) {
    const normalized = String(targetEnv || '').toUpperCase().trim();
    if (!EXECUTION_ENVIRONMENTS.includes(normalized)) {
      const err = new Error(`Invalid environment "${targetEnv}". Allowed: PAPER, LIVE`);
      err.code = 'INVALID_ENVIRONMENT';
      err.statusCode = 400;
      throw err;
    }

    if (normalized === 'PAPER') {
      this.environment = 'PAPER';
      this.liveAuthorization = {
        authorized: false,
        liveAutomatedAuthorized: false,
        broker: null,
        authorizedAt: null,
        authorizedBy: null
      };
      this.db?.recordAudit?.(actor, 'ENVIRONMENT_SWITCHED_PAPER', { operatingMode: this.operatingMode });
      this._persist();
      return this.getState();
    }

    // LIVE transition strictly gated
    if (confirmLiveAuthorization !== true) {
      this.db?.recordAudit?.(actor, 'LIVE_AUTHORIZATION_DENIED', { reason: 'Missing confirmLiveAuthorization: true' });
      const err = new Error('LIVE authorization denied: explicit confirmLiveAuthorization: true acknowledgement is required.');
      err.code = 'LIVE_CONFIRMATION_REQUIRED';
      err.statusCode = 403;
      throw err;
    }

    const readiness = this.getBrokerReadiness();
    const configuredBrokers = readiness.brokers.filter(b => b.configured);
    if (configuredBrokers.length === 0) {
      this.db?.recordAudit?.(actor, 'LIVE_AUTHORIZATION_BLOCKED', { reason: 'No configured live broker credentials' });
      const err = new Error('LIVE execution blocked: no verified live broker credentials configured (OANDA_API_KEY or BINANCE_API_KEY missing). Remaining in PAPER environment.');
      err.code = 'LIVE_BROKER_UNCONFIGURED';
      err.statusCode = 403;
      throw err;
    }

    const requestedBroker = String(broker || 'AUTO').toUpperCase().trim();
    const selectedBroker = requestedBroker === 'AUTO'
      ? configuredBrokers[0]
      : configuredBrokers.find(b => b.id === requestedBroker);

    if (!selectedBroker) {
      const err = new Error(`Requested live broker "${requestedBroker}" is not configured with live credentials.`);
      err.code = 'LIVE_BROKER_UNCONFIGURED';
      err.statusCode = 403;
      throw err;
    }

    this.environment = 'LIVE';
    this.liveAuthorization = {
      authorized: true,
      liveAutomatedAuthorized: Boolean(allowAutomated),
      broker: selectedBroker.id,
      authorizedAt: Date.now(),
      authorizedBy: actor
    };
    this.db?.recordAudit?.(actor, 'LIVE_ENVIRONMENT_AUTHORIZED', {
      broker: selectedBroker.id,
      allowAutomated: Boolean(allowAutomated)
    });
    this._persist();
    return this.getState();
  }

  assertManualOrderAllowed({ environment = 'PAPER' } = {}) {
    if (this.operatingMode === 'ANALYSIS_ONLY' || this.operatingMode === 'SHADOW') {
      const err = new Error(`Order rejected: system is in ${this.operatingMode} mode (paper/live order placement disabled).`);
      err.code = this.operatingMode === 'SHADOW' ? 'MODE_SHADOW' : 'MODE_ANALYSIS_ONLY';
      err.statusCode = 403;
      throw err;
    }
    const targetEnv = String(environment || 'PAPER').toUpperCase();
    if (targetEnv === 'LIVE') {
      if (this.environment !== 'LIVE' || !this.liveAuthorization.authorized) {
        const err = new Error('LIVE order blocked: environment is locked to PAPER or LIVE authorization is not active.');
        err.code = 'LIVE_NOT_AUTHORIZED';
        err.statusCode = 403;
        throw err;
      }
    }
    return true;
  }

  assertAutoOrderAllowed({ environment = 'PAPER' } = {}) {
    if (this.operatingMode === 'SHADOW') {
      return {
        allowed: false,
        shadowMode: true,
        code: 'MODE_SHADOW',
        reason: 'Shadow mode active: signals evaluate and log hypothetical fills without touching paper cash'
      };
    }
    if (this.operatingMode !== 'AUTOMATED') {
      return {
        allowed: false,
        code: `MODE_${this.operatingMode}`,
        reason: `Auto-execution skipped because operatingMode is ${this.operatingMode}`
      };
    }
    const targetEnv = String(environment || 'PAPER').toUpperCase();
    if (targetEnv === 'LIVE' && (this.environment !== 'LIVE' || !this.liveAuthorization.authorized || !this.liveAuthorization.liveAutomatedAuthorized)) {
      return {
        allowed: false,
        code: 'LIVE_AUTO_NOT_AUTHORIZED',
        reason: 'Automated LIVE trading requires verified broker credentials + explicit liveAutomatedAuthorized'
      };
    }
    return { allowed: true, environment: targetEnv };
  }
}
