import React, { useState, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { AssetEmblem } from '../Shell/Icons.jsx';

export function PaperDesk({
  selectedSymbol,
  analysis,
  portfolio,
  autoTraderStatus,
  executionState,
  wsStatus = 'connected',
  lastMessageTs = null,
  prefillTicket = null,
  onSetOperatingMode,
  onToggleAutoTrader,
  onRefreshPortfolio,
  onOpenChart,
  onNotice
}) {
  const plan = analysis?.signal?.tradePlan;
  const specPrec = getSymbolSpec(selectedSymbol || 'BTCUSDT')?.pricePrecision ?? 2;
  const initEntry = plan?.entry || analysis?.currentPrice || 0;
  const initAtr = analysis?.indicators?.atr14 || (initEntry * 0.01);
  const [symbol, setSymbol] = useState(selectedSymbol || 'BTCUSDT');
  const [side, setSide] = useState(plan?.side || 'BUY');
  const [orderType, setOrderType] = useState('MARKET');
  const [stopPrice, setStopPrice] = useState('');
  const [timeInForce, setTimeInForce] = useState('GTC');
  const [entryPrice, setEntryPrice] = useState(initEntry);
  const [stopLoss, setStopLoss] = useState(plan?.stopLoss || (initEntry > 0 ? Number((initEntry - initAtr * 1.5).toFixed(specPrec)) : 0));
  const [takeProfit, setTakeProfit] = useState(plan?.takeProfit || (initEntry > 0 ? Number((initEntry + initAtr * 3.0).toFixed(specPrec)) : 0));
  const [tp1, setTp1] = useState('');
  const [tp2, setTp2] = useState('');
  const [sizedResult, setSizedResult] = useState(null);
  const [riskCheck, setRiskCheck] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);
  const [trailOnSubmit, setTrailOnSubmit] = useState(true);
  const [ticketDraftKey, setTicketDraftKey] = useState(() => `desk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const [slDrafts, setSlDrafts] = useState({});

  const [riskConfig, setRiskConfig] = useState(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [cfgDraft, setCfgDraft] = useState({});

  const [botDraft, setBotDraft] = useState(null);
  const [strategies, setStrategies] = useState([]);
  const [stratPerf, setStratPerf] = useState([]);
  const [exposure, setExposure] = useState(null);
  const [execQuality, setExecQuality] = useState(null);
  const [eqCurve, setEqCurve] = useState([]);
  const [shadowTrades, setShadowTrades] = useState([]);
  const [corrMatrix, setCorrMatrix] = useState(null);
  const [nyseSession, setNyseSession] = useState(null);
  const [editingStrat, setEditingStrat] = useState(null);
  const [selectedStratId, setSelectedStratId] = useState('');
  const [sizingMode, setSizingMode] = useState('AUTO');
  const [slMode, setSlMode] = useState('AUTO');
  const [tpMode, setTpMode] = useState('AUTO');
  const [newStrat, setNewStrat] = useState({ name: '', category: 'SMC_ICT', minConfluence: 70, minRRR: 2.0 });

  const loadConfig = async () => {
    try {
      const [rcRes, stRes, spRes, exRes, eqRes, crRes, shRes, corRes, nyRes] = await Promise.all([
        fetch('/api/risk/config', { credentials: 'include' }).catch(() => null),
        fetch('/api/strategies', { credentials: 'include' }).catch(() => null),
        fetch('/api/strategies/performance', { credentials: 'include' }).catch(() => null),
        fetch('/api/portfolio/exposure', { credentials: 'include' }).catch(() => null),
        fetch('/api/analytics/execution-quality', { credentials: 'include' }).catch(() => null),
        fetch('/api/trades/equity-curve', { credentials: 'include' }).catch(() => null),
        fetch('/api/shadow/trades', { credentials: 'include' }).catch(() => null),
        fetch('/api/analytics/correlation', { credentials: 'include' }).catch(() => null),
        fetch('/api/risk/session-state').catch(() => null)
      ]);
      if (nyRes?.ok) {
        const j = await nyRes.json();
        if (j.data) setNyseSession(j.data);
      }
      if (shRes?.ok) {
        const j = await shRes.json();
        if (Array.isArray(j.data)) setShadowTrades(j.data);
      }
      if (corRes?.ok) {
        const j = await corRes.json();
        if (j.data) setCorrMatrix(j.data);
      }
      if (rcRes?.ok) {
        const j = await rcRes.json();
        if (j.data) {
          setRiskConfig(j.data);
          setCfgDraft(j.data);
        }
      }
      if (stRes?.ok) {
        const j = await stRes.json();
        if (j.data) setStrategies(j.data);
      }
      if (spRes?.ok) {
        const j = await spRes.json();
        if (j.data) setStratPerf(j.data);
      }
      if (exRes?.ok) {
        const j = await exRes.json();
        if (j.data) setExposure(j.data);
      }
      if (eqRes?.ok) {
        const j = await eqRes.json();
        if (j.data) setExecQuality(j.data);
      }
      if (crRes?.ok) {
        const j = await crRes.json();
        if (j.data?.points || j.data?.curve) setEqCurve(j.data.points || j.data.curve);
      }
    } catch {}
  };

  useEffect(() => {
    loadConfig();
  }, []);

  useEffect(() => {
    if (autoTraderStatus?.config) {
      setBotDraft((prev) => prev || { ...autoTraderStatus.config });
    }
  }, [autoTraderStatus?.config]);

  useEffect(() => {
    setSymbol(selectedSymbol);
    const prec = getSymbolSpec(selectedSymbol || 'BTCUSDT')?.pricePrecision ?? 2;
    if (plan && analysis?.symbol === selectedSymbol) {
      setSide(plan.side);
      setEntryPrice(plan.entry);
      setStopLoss(plan.stopLoss);
      setTakeProfit(plan.takeProfit);
    } else if (analysis?.symbol === selectedSymbol && analysis?.currentPrice) {
      const px = Number(analysis.currentPrice);
      const atr = Number(analysis.indicators?.atr14) || px * 0.01;
      setEntryPrice(Number(px.toFixed(prec)));
      setStopLoss(Number((px - atr * 1.5).toFixed(prec)));
      setTakeProfit(Number((px + atr * 3.0).toFixed(prec)));
    }
    setSizedResult(null);
    setRiskCheck(null);
    setStatusMsg(null);
    setTicketDraftKey(`desk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  }, [selectedSymbol, analysis?.symbol, analysis?.currentPrice, plan]);

  useEffect(() => {
    if (!prefillTicket) return;
    if (prefillTicket.symbol) setSymbol(prefillTicket.symbol);
    if (prefillTicket.side) setSide(prefillTicket.side);
    if (prefillTicket.entry != null) setEntryPrice(prefillTicket.entry);
    if (prefillTicket.stopLoss != null) setStopLoss(prefillTicket.stopLoss);
    if (prefillTicket.takeProfit != null) setTakeProfit(prefillTicket.takeProfit);
    setSizedResult(null);
    setRiskCheck(null);
  }, [prefillTicket]);

  const wsHealthy = wsStatus === 'connected' && (!lastMessageTs || (Date.now() - lastMessageTs) < 45000);

  const handleSizeAndCheck = async () => {
    setStatusMsg(null);
    setTicketDraftKey(`desk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    try {
      const sizeRes = await fetch('/api/risk/size', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, side, entry: Number(entryPrice), stopLoss: Number(stopLoss), takeProfit: Number(takeProfit) })
      });
      const sizeJson = await sizeRes.json();
      if (!sizeRes.ok || !sizeJson.data?.valid) {
        setSizedResult(sizeJson.data || { valid: false, reason: sizeJson.error?.message });
        setRiskCheck(null);
        return;
      }
      setSizedResult(sizeJson.data);

      const chkRes = await fetch('/api/risk/check', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          side,
          orderType,
          limitPrice: orderType === 'MARKET' ? undefined : Number(entryPrice),
          qty: sizeJson.data.qty,
          entryPrice: sizeJson.data.entry,
          stopLoss: sizeJson.data.stopLoss,
          takeProfit: sizeJson.data.takeProfit
        })
      });
      const chkJson = await chkRes.json();
      if (!chkRes.ok) {
        setStatusMsg({ type: 'error', text: chkJson.error?.message || 'Risk check requires authorization' });
        return;
      }
      setRiskCheck(chkJson.data);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    }
  };

  const handleExecutePaper = async () => {
    if (!sizedResult || !riskCheck?.passed) return;
    try {
      const res = await fetch('/api/paper/orders', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          side,
          orderType,
          timeInForce,
          limitPrice: orderType === 'MARKET' ? undefined : sizedResult.entry,
          stopPrice: orderType === 'STOP_LIMIT' && Number(stopPrice) > 0 ? Number(stopPrice) : undefined,
          qty: sizedResult.qty,
          stopLoss: sizedResult.stopLoss,
          takeProfit: sizedResult.takeProfit,
          trailingStop: trailOnSubmit ? { enabled: true, trailDistanceR: 0.75, activateAtR: 1.0 } : { enabled: false },
          bracket: (Number(tp1) > 0 || Number(tp2) > 0)
            ? {
                ...(Number(tp1) > 0 ? { tp1: Number(tp1), tp1ClosePct: 0.5, moveSlToBeOnTp1: true } : {}),
                ...(Number(tp2) > 0 ? { tp2: Number(tp2) } : {})
              }
            : undefined,
          confluenceScore: analysis?.signal?.score ?? null,
          fingerprint: riskCheck.fingerprint,
          idempotencyKey: ticketDraftKey,
          environment: 'PAPER',
          confirmed: true
        })
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: json.error?.message || 'Blocked' });
        onNotice?.(json.error?.message || 'Order blocked', 'error');
      } else {
        const msg = json.data?.pendingOrder
          ? `Working ${orderType} ${side} ${sizedResult.qty} ${symbol} @ ${json.data.pendingOrder.triggerPrice} (${timeInForce})`
          : `Executed PAPER ${side} ${sizedResult.qty} ${symbol} @ ${json.data.position.entryPrice} (FP: ${json.data.order.fingerprint})`;
        setStatusMsg({ type: 'success', text: msg });
        onNotice?.(msg, 'success');
        setRiskCheck(null);
        setTicketDraftKey(`desk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
        onRefreshPortfolio?.();
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    }
  };

  const handleUpdatePositionSl = async (posId, payload, okMsg) => {
    try {
      const res = await fetch(`/api/paper/positions/${posId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'SL trailing update failed');
      onNotice?.(okMsg || 'Position Stop Loss updated', 'success');
      onRefreshPortfolio?.();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleLockProfitTrail = (pos) => {
    const spec = getSymbolSpec(pos.symbol);
    const prec = spec?.pricePrecision ?? 2;
    const mark = Number(pos.markPrice || pos.entryPrice);
    const risk = Number(pos.initialRiskPerUnit || Math.abs(pos.entryPrice - (pos.stopLoss || pos.entryPrice * 0.99)));
    const isBuy = pos.side === 'BUY';
    const profitDist = isBuy ? (mark - pos.entryPrice) : (pos.entryPrice - mark);
    let targetSl = isBuy
      ? (profitDist > risk * 0.8 ? mark - risk * 0.4 : mark - risk * 0.8)
      : (profitDist > risk * 0.8 ? mark + risk * 0.4 : mark + risk * 0.8);
    // Lock breakeven or +0.35R if profitable enough
    if (profitDist >= risk * 0.35) {
      targetSl = isBuy
        ? Math.max(pos.entryPrice, mark - risk * 0.5)
        : Math.min(pos.entryPrice, mark + risk * 0.5);
    }
    targetSl = Number(targetSl.toFixed(prec));
    handleUpdatePositionSl(pos.id, { stopLoss: targetSl }, `Trailed ${pos.symbol} SL to ${targetSl}`);
  };

  const handleSaveRiskConfig = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/risk/config', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cfgDraft)
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Save failed');
      setRiskConfig(json.data);
      setConfigOpen(false);
      onNotice?.('Risk Firewall rules updated', 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleSaveBotConfig = async () => {
    try {
      const res = await fetch('/api/autotrader/config', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(botDraft)
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Save failed');
      onNotice?.('Auto-Algo Bot parameters updated', 'success');
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleClosePos = async (posId) => {
    try {
      const res = await fetch(`/api/paper/positions/${posId}/close`, { method: 'POST', credentials: 'include' });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Close failed');
      onNotice?.('Position closed at live mark & saved to Journal', 'success');
      onRefreshPortfolio?.();
      loadConfig();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleFlattenAll = async () => {
    try {
      const res = await fetch('/api/paper/flatten', { method: 'POST', credentials: 'include' });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('Flatten failed');
      onNotice?.('All open paper positions flattened', 'info');
      onRefreshPortfolio?.();
      loadConfig();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handlePartialClose = async (posId) => {
    try {
      const res = await fetch(`/api/paper/positions/${posId}/partial-close`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fraction: 0.5 })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('Partial close failed');
      onNotice?.('Scaled out 50% of position at live mark', 'success');
      onRefreshPortfolio?.();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleKillSwitch = async () => {
    try {
      const active = Boolean(portfolio?.killSwitchActive);
      const endpoint = active ? '/api/risk/kill-switch/release' : '/api/risk/kill-switch';
      const res = await fetch(endpoint, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'OPERATOR_PANEL_TRIGGER' }) });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      if (!res.ok) throw new Error('Kill switch call failed');
      onNotice?.(active ? 'Kill switch released: risk firewall re-armed' : 'EMERGENCY KILL SWITCH ACTIVATED: Bot paused & positions flattened', active ? 'info' : 'error');
      await loadConfig();
      onRefreshPortfolio?.();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleResetAccount = async () => {
    if (!window.confirm('Reset paper account balance and clear paper orders/positions?')) return;
    try {
      const res = await fetch('/api/paper/reset', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Reset paper account failed');
      onNotice?.('Paper account reset cleanly', 'info');
      onRefreshPortfolio?.();
      await loadConfig();
    } catch (err) {
      onNotice?.(err.message, 'error');
    }
  };

  const handleToggleStrategy = async (strat) => {
    const res = await fetch(`/api/strategies/${strat.id}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: !strat.enabled })
    });
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('sid:auth-required'));
      return;
    }
    if (res.ok) loadConfig();
  };

  const handleDeleteStrategy = async (id) => {
    const res = await fetch(`/api/strategies/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'include' });
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('sid:auth-required'));
      return;
    }
    if (res.ok) {
      onNotice?.('Strategy removed from registry', 'info');
      loadConfig();
    }
  };

  const handleCreateStrategy = async (e) => {
    e.preventDefault();
    if (!newStrat.name.trim()) {
      onNotice?.('Enter a strategy name before saving', 'error');
      return;
    }
    const res = await fetch('/api/strategies', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...newStrat, assets: [selectedSymbol || 'BTCUSDT'], timeframes: ['5m', '15m'] })
    });
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('sid:auth-required'));
      return;
    }
    if (res.ok) {
      setNewStrat({ name: '', category: 'SMC_ICT', minConfluence: 70, minRRR: 2.0 });
      onNotice?.('Strategy saved to Strategy Registry', 'success');
      loadConfig();
    } else {
      const json = await res.json().catch(() => ({}));
      onNotice?.(json.error?.message || 'Strategy validation failed', 'error');
    }
  };

  const handleDuplicateStrategy = async (id) => {
    const res = await fetch(`/api/strategies/${encodeURIComponent(id)}/duplicate`, { method: 'POST', credentials: 'include' });
    if (res.status === 401) {
      window.dispatchEvent(new CustomEvent('sid:auth-required'));
      return;
    }
    if (res.ok) {
      onNotice?.('Strategy duplicated', 'success');
      loadConfig();
    }
  };

  const handleSaveEditedStrategy = async (e) => {
    e.preventDefault();
    if (!editingStrat?.id) return;
    const res = await fetch(`/api/strategies/${encodeURIComponent(editingStrat.id)}`, {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: editingStrat.name,
        minConfluence: Number(editingStrat.minConfluence),
        minRRR: Number(editingStrat.minRRR),
        stopRule: editingStrat.stopRule,
        riskPerTradePct: Number(editingStrat.riskPerTradePct || 1.0),
        sessionFilter: editingStrat.sessionFilter || 'ALL_SESSIONS',
        smcRequired: Boolean(editingStrat.smcRequired),
        description: editingStrat.description
      })
    });
    if (res.ok) {
      setEditingStrat(null);
      onNotice?.('Strategy parameters updated', 'success');
      loadConfig();
    }
  };

  const botEnabled = Boolean(autoTraderStatus?.config?.enabled);
  const killActive = Boolean(portfolio?.killSwitchActive);
  const activeStrategies = strategies.filter((s) => !s.reserved);
  const currentMaxLoss = Number(cfgDraft?.max_loss_per_trade_usd ?? riskConfig?.max_loss_per_trade_usd ?? 250);
  const currentBudget = Number(portfolio?.equity ?? cfgDraft?.budget ?? 25000);
  const riskPctEstimate = currentBudget > 0 ? Number(((currentMaxLoss / currentBudget) * 100).toFixed(2)) : 1.0;
  const riskLevelLabel = riskPctEstimate <= 1.0 ? 'LOW' : (riskPctEstimate <= 2.5 ? 'MODERATE' : 'ELEVATED');

  const equityVal = Number(portfolio?.equity ?? 25000);
  const cashVal = Number(portfolio?.cash ?? equityVal);
  const usedMarginVal = Number(exposure?.usedMargin ?? Math.max(0, equityVal - cashVal));
  const openPnl = (portfolio?.positions || []).reduce((acc, p) => acc + Number(p.unrealizedPnl || 0), 0);
  const cashPct = equityVal > 0 ? Math.min(100, Math.max(0, Math.round((cashVal / equityVal) * 100))) : 100;
  const deployedPct = Math.max(0, 100 - cashPct);
  const ringR = 26;
  const ringC = 2 * Math.PI * ringR;
  const deployedStroke = (deployedPct / 100) * ringC;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 20px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Risk Exposure & Guardrails Header (DESIGN.md Section 4: Exposure, drawdown & risk limits prioritised) */}
      <div className="sid-band" style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius-sm)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
          <svg width="64" height="64" viewBox="0 0 68 68" aria-label={`Cash ${cashPct}%, Allocated Margin ${deployedPct}%`} role="img" style={{ flexShrink: 0 }}>
            <circle cx="34" cy="34" r={ringR} fill="none" stroke="var(--border-strong)" strokeWidth="7" />
            <circle
              cx="34"
              cy="34"
              r={ringR}
              fill="none"
              stroke="var(--accent-sky)"
              strokeWidth="7"
              strokeDasharray={`${deployedStroke} ${ringC}`}
              transform="rotate(-90 34 34)"
            />
            <text x="34" y="37" textAnchor="middle" fill="var(--text-main)" fontSize="11" fontWeight="600" fontFamily="IBM Plex Mono, monospace">
              {deployedPct}%
            </text>
          </svg>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span className="sid-eyebrow" style={{ color: 'var(--accent-sky)' }}>RISK DESK &amp; EXPOSURE GUARDRAILS</span>
              <span className="mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                Source: Portfolio Engine · {lastMessageTs ? new Date(lastMessageTs).toLocaleTimeString() : 'Synced'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '14px', flexWrap: 'wrap', marginTop: '4px' }}>
              <span className="mono" style={{ fontSize: '20px', fontWeight: 700, fontFamily: 'var(--font-mono)' }}>
                Max Loss/Trade: ${currentMaxLoss} ({riskPctEstimate}% · {riskLevelLabel})
              </span>
              <span className="mono" style={{ fontSize: '12px', fontWeight: 600, color: killActive ? 'var(--accent-red)' : 'var(--accent-green)' }}>
                Kill Switch: {killActive ? 'ACTIVE VETO' : 'STANDBY'}
              </span>
            </div>
            <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
              Equity: ${equityVal.toLocaleString(undefined, { maximumFractionDigits: 2 })} · Cash: ${cashVal.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({cashPct}%) · Exposure: ${usedMarginVal.toLocaleString(undefined, { maximumFractionDigits: 2 })} ({deployedPct}%) · Open P&amp;L: <span style={{ color: openPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>{openPnl >= 0 ? `+$${openPnl.toFixed(2)}` : `-$${Math.abs(openPnl).toFixed(2)}`}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Clean Simple Strategy & Risk Summary Card */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
          <div>
            <h2 style={{ fontSize: '16px', fontWeight: 600 }}>Strategy Risk Settings &amp; Execution Control</h2>
            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              Risk guardrails verified server-side before order execution
            </span>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => setConfigOpen(!configOpen)} className="btn" style={{ fontSize: '12px' }}>
              {configOpen ? 'Hide Advanced Firewall' : 'Advanced Settings'}
            </button>
            <button type="button" onClick={handleResetAccount} className="btn" style={{ fontSize: '12px' }}>Reset Balance</button>
            <button type="button" onClick={handleKillSwitch} className="btn" style={{ background: killActive ? 'var(--accent-green)' : 'var(--accent-red)', color: 'var(--on-accent)', border: 'none', fontWeight: 600, fontSize: '12px' }}>
              {killActive ? 'Resume Trading' : 'Emergency Stop'}
            </button>
          </div>
        </div>

        {/* Simple User-Facing Risk Configuration Row */}
        <form onSubmit={handleSaveRiskConfig} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(176px, 1fr))', gap: '12px', alignItems: 'end' }}>
          <div style={{ minWidth: 0 }}>
            <label htmlFor="sd-strat" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Selected strategy</label>
            <select id="sd-strat" value={selectedStratId || (activeStrategies[0]?.id || '')} onChange={(e) => setSelectedStratId(e.target.value)} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}>
              {activeStrategies.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.enabled ? 'Active' : 'Paused'})</option>
              ))}
            </select>
          </div>
          <div style={{ minWidth: 0 }}>
            <label htmlFor="sd-riskamt" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Risk per trade ($ / {riskPctEstimate}%)</label>
            <input id="sd-riskamt" type="number" value={cfgDraft.max_loss_per_trade_usd ?? 250} onChange={(e) => setCfgDraft({ ...cfgDraft, max_loss_per_trade_usd: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <label htmlFor="sd-daily" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Daily loss limit ($)</label>
            <input id="sd-daily" type="number" value={cfgDraft.max_daily_loss_usd ?? 750} onChange={(e) => setCfgDraft({ ...cfgDraft, max_daily_loss_usd: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <label htmlFor="sd-maxopen" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Max open trades</label>
            <input id="sd-maxopen" type="number" min="1" max="20" value={cfgDraft.max_open_positions ?? 8} onChange={(e) => setCfgDraft({ ...cfgDraft, max_open_positions: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <label htmlFor="sd-mode" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Trading mode</label>
            <select id="sd-mode" value={executionState?.operatingMode || 'MANUAL'} onChange={(e) => onSetOperatingMode?.(e.target.value)} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}>
              <option value="MANUAL">Paper Desk (Manual)</option>
              <option value="SHADOW">Shadow Simulation</option>
              <option value="AUTOMATED">Automated Paper</option>
              <option value="ANALYSIS_ONLY">Signals Only (Locked)</option>
            </select>
          </div>
          <div style={{ minWidth: 0 }}>
            <label htmlFor="sd-sizing" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Sizing / SL / TP</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
              <select id="sd-sizing" aria-label="Position sizing mode" value={sizingMode} onChange={(e) => setSizingMode(e.target.value)} style={{ width: '100%', minWidth: 0, padding: '7px 4px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '11px' }}>
                <option value="AUTO">Auto Size</option>
                <option value="MANUAL">Manual</option>
              </select>
              <select aria-label="Stop and Target mode" value={slMode} onChange={(e) => { setSlMode(e.target.value); setTpMode(e.target.value); }} style={{ width: '100%', minWidth: 0, padding: '7px 4px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '11px' }}>
                <option value="AUTO">Auto SL/TP</option>
                <option value="MANUAL">Manual</option>
              </select>
            </div>
          </div>
          <button type="submit" className="btn btn-primary" style={{ minHeight: '34px', padding: '7px 12px', fontSize: '12px' }}>Save Risk Rules</button>
        </form>

        {/* Compact 5-Item Risk Summary */}
        <div className="responsive-5col" style={{ fontSize: '12px', paddingTop: '12px', borderTop: '1px solid var(--border-color)' }}>
          <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block' }}>Risk level</span>
            <strong className="mono" style={{ fontWeight: 600, color: riskLevelLabel === 'LOW' ? 'var(--accent-green)' : (riskLevelLabel === 'MODERATE' ? 'var(--accent-gold)' : 'var(--accent-red)') }}>{riskLevelLabel} ({riskPctEstimate}%)</strong>
          </div>
          <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block' }}>Potential loss / trade</span>
            <strong className="mono" style={{ fontWeight: 600 }}>${currentMaxLoss.toFixed(2)}</strong>
          </div>
          <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block' }}>Available balance</span>
            <strong className="mono" style={{ fontWeight: 600 }}>${(portfolio?.cash ?? 25000).toLocaleString()}</strong>
          </div>
          <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block' }}>Current exposure</span>
            <strong className="mono" style={{ fontWeight: 600 }}>{exposure?.positionCount ?? exposure?.openPositionsCount ?? portfolio?.positions?.length ?? 0} open (${(exposure?.grossNotional ?? exposure?.totalNotionalUsd ?? 0).toLocaleString()})</strong>
          </div>
          <div style={{ padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block' }}>Permission status</span>
            <strong style={{ fontWeight: 600, color: killActive ? 'var(--accent-red)' : 'var(--accent-green)' }}>
              {killActive ? 'HALTED (KILL SWITCH)' : (executionState?.environment === 'LIVE' ? 'LIVE AUTHORIZED' : 'PAPER READY')}
            </strong>
          </div>
        </div>
        {nyseSession && (
          <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '11px' }}>
            <span>
              NYSE Equity Session ({nyseSession.nyDate} {nyseSession.nyHHMM} ET):{' '}
              <strong style={{ color: nyseSession.inTradingWindow ? 'var(--accent-green)' : 'var(--accent-gold)', fontWeight: 600 }}>
                {nyseSession.isHoliday ? `HOLIDAY (${nyseSession.holidayName})` : nyseSession.isWeekend ? 'WEEKEND CLOSED' : nyseSession.inTradingWindow ? 'ENTRY WINDOW OPEN' : 'OUTSIDE ENTRY WINDOW'}
              </strong>
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              Window {nyseSession.effectiveBefore}–{nyseSession.effectiveAfter} ET · Flat by {nyseSession.effectiveFlatBy} ET
              {nyseSession.isEarlyClose ? ` (1:00 PM Early Close: ${nyseSession.earlyCloseReason})` : ''}
            </span>
          </div>
        )}
      </div>

      {killActive && (
        <div role="alert" style={{ padding: '12px 16px', background: 'rgba(240, 100, 100, 0.14)', border: '1px solid var(--accent-red)', borderRadius: '8px', color: 'var(--accent-red)', fontSize: '12px', fontWeight: 600 }}>
          Global Emergency Kill Switch is active: automated execution paused and all new orders blocked by Risk Firewall.
        </div>
      )}

      {/* Collapsible Risk Firewall Rules Editor (PUT /api/risk/config) */}
      {configOpen && riskConfig && (
        <form onSubmit={handleSaveRiskConfig} className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderColor: 'var(--accent-cyan)' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--accent-cyan)' }}>Risk Firewall Configuration</h3>
          <div className="responsive-5col">
            <div>
              <label htmlFor="rc-budget" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Budget ($)</label>
              <input id="rc-budget" type="number" value={cfgDraft.budget ?? 25000} onChange={e => setCfgDraft({ ...cfgDraft, budget: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div>
              <label htmlFor="rc-maxloss" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Max loss / trade ($)</label>
              <input id="rc-maxloss" type="number" value={cfgDraft.max_loss_per_trade_usd ?? 250} onChange={e => setCfgDraft({ ...cfgDraft, max_loss_per_trade_usd: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div>
              <label htmlFor="rc-dailyloss" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Max daily loss ($)</label>
              <input id="rc-dailyloss" type="number" value={cfgDraft.max_daily_loss_usd ?? 750} onChange={e => setCfgDraft({ ...cfgDraft, max_daily_loss_usd: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div>
              <label htmlFor="rc-maxtrades" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Max trades / day</label>
              <input id="rc-maxtrades" type="number" value={cfgDraft.max_trades_per_day ?? 6} onChange={e => setCfgDraft({ ...cfgDraft, max_trades_per_day: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div>
              <label htmlFor="rc-rrr" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Min R:R ratio</label>
              <input id="rc-rrr" type="number" step="0.1" value={cfgDraft.min_reward_risk ?? 1.5} onChange={e => setCfgDraft({ ...cfgDraft, min_reward_risk: Number(e.target.value) })} className="mono" style={{ width: '100%', padding: '6px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '12px', alignItems: 'center' }}>
            <label><input type="checkbox" checked={Boolean(cfgDraft.require_stop)} onChange={e => setCfgDraft({ ...cfgDraft, require_stop: e.target.checked })} /> Require Stop Loss</label>
            <label><input type="checkbox" checked={Boolean(cfgDraft.allow_short)} onChange={e => setCfgDraft({ ...cfgDraft, allow_short: e.target.checked })} /> Allow Shorting</label>
            <label><input type="checkbox" checked={Boolean(cfgDraft.enforce_equity_window)} onChange={e => setCfgDraft({ ...cfgDraft, enforce_equity_window: e.target.checked })} /> Enforce US RTH Window</label>
            <label><input type="checkbox" checked={Boolean(cfgDraft.pdt_guard)} onChange={e => setCfgDraft({ ...cfgDraft, pdt_guard: e.target.checked })} /> PDT Guard (&lt;$25k)</label>
            <button type="submit" className="btn btn-primary">Save Firewall Config</button>
          </div>
        </form>
      )}

      {/* Portfolio KPI Strip */}
      {portfolio && (
        <div className="responsive-5col">
          <div className="card">
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Account equity</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>${portfolio.equity.toLocaleString()}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Available cash</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>${portfolio.cash.toLocaleString()}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Open MTM P&amp;L</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: portfolio.unrealizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
              {portfolio.unrealizedPnl >= 0 ? `+$${portfolio.unrealizedPnl}` : `-$${Math.abs(portfolio.unrealizedPnl)}`}
            </div>
          </div>
          <div className="card">
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Daily realized ({portfolio.tradingDay})</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: portfolio.dailyRealizedPnl >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
              {portfolio.dailyRealizedPnl >= 0 ? `+$${portfolio.dailyRealizedPnl}` : `-$${Math.abs(portfolio.dailyRealizedPnl)}`}
            </div>
          </div>
          <div className="card">
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Trades today</div>
            <div className="mono" style={{ fontSize: '20px', fontWeight: 600, fontFamily: 'var(--font-mono)' }}>
              {portfolio.tradesToday} / {riskConfig?.max_trades_per_day || 6}
            </div>
          </div>
        </div>
      )}

      {/* Auto-Algo Engine Status & Config Card */}
      {autoTraderStatus && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 className="mono" style={{ fontSize: '13px', fontWeight: 600, color: botEnabled ? 'var(--accent-green)' : 'var(--accent-gold)' }}>
              Auto-Algo Engine: Evaluated {autoTraderStatus.stats.evaluatedSignals} · Executed {autoTraderStatus.stats.executedOrders} · BE Locks {autoTraderStatus.stats.breakevenMoves}
            </h3>
            {botDraft && (
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', fontSize: '11px' }}>
                <label>Min Score <input name="bot-min-score" autoComplete="off" type="number" className="mono" style={{ width: '56px', padding: '4px 6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px' }} value={botDraft.minScore} onChange={e => setBotDraft({ ...botDraft, minScore: Number(e.target.value) })} /></label>
                <label>Max Pos <input name="bot-max-pos" autoComplete="off" type="number" className="mono" style={{ width: '48px', padding: '4px 6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px' }} value={botDraft.maxOpenBotPositions} onChange={e => setBotDraft({ ...botDraft, maxOpenBotPositions: Number(e.target.value) })} /></label>
                <label>BE @ R <input name="bot-be-r" autoComplete="off" type="number" step="0.1" className="mono" style={{ width: '52px', padding: '4px 6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '4px' }} value={botDraft.moveToBreakevenAtR} onChange={e => setBotDraft({ ...botDraft, moveToBreakevenAtR: Number(e.target.value) })} /></label>
                <button type="button" onClick={handleSaveBotConfig} className="btn" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>Save Bot</button>
              </div>
            )}
          </div>
          {(autoTraderStatus.recentDecisions || []).length > 0 && (
            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
              {autoTraderStatus.recentDecisions.slice(0, 6).map(d => (
                <div key={d.id} style={{ minWidth: '210px', padding: '7px 9px', background: 'var(--bg-secondary)', borderRadius: '3px', fontSize: '11px', border: `1px solid ${d.action === 'EXECUTED' ? 'var(--accent-green)' : d.action === 'BREAKEVEN_LOCKED' ? 'var(--accent-cyan)' : 'var(--accent-amber)'}` }}>
                  <div style={{ fontWeight: 700 }}>{d.action} • {d.symbol}</div>
                  <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{d.reason}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main 2-Col: Order Ticket & Live Positions */}
      <div className="responsive-2col">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Manual Risk-Checked Order Ticket
          </h3>
          {executionState?.operatingMode === 'ANALYSIS_ONLY' && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', padding: '8px 10px', background: 'rgba(232,180,90,0.12)', border: '1px solid rgba(232,180,90,0.38)', borderRadius: '4px', fontSize: '11px', color: 'var(--accent-gold)' }}>
              <span>Operating Mode is <strong>ANALYSIS_ONLY</strong>: switch to MANUAL (PAPER) or SHADOW mode.</span>
              {onSetOperatingMode && (
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => onSetOperatingMode('MANUAL')}
                    className="btn"
                    style={{ padding: '4px 9px', fontSize: '11px', background: 'var(--accent-amber)', color: 'var(--on-accent)', fontWeight: 700, border: 'none' }}
                  >
                    Switch to MANUAL (PAPER)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetOperatingMode('SHADOW')}
                    className="btn"
                    style={{ padding: '4px 9px', fontSize: '11px', borderColor: 'var(--accent-cyan)', color: 'var(--accent-cyan)' }}
                  >
                    Shadow Mode
                  </button>
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label htmlFor="po-sym" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
              <input id="po-sym" value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label htmlFor="po-side" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
              <select id="po-side" value={side} onChange={e => setSide(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="BUY">BUY (LONG)</option>
                <option value="SELL">SELL (SHORT)</option>
              </select>
            </div>
            <div>
              <label htmlFor="po-otype" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ORDER TYPE</label>
              <select id="po-otype" value={orderType} onChange={e => setOrderType(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="MARKET">MARKET</option>
                <option value="LIMIT">LIMIT</option>
                <option value="STOP_MARKET">STOP MARKET</option>
                <option value="STOP_LIMIT">STOP LIMIT</option>
              </select>
            </div>
            {orderType === 'STOP_LIMIT' && (
              <div>
                <label htmlFor="po-stop-px" style={{ fontSize: '10px', color: 'var(--accent-gold)' }}>STOP TRIGGER PRICE</label>
                <input id="po-stop-px" type="number" step="any" placeholder={String(entryPrice)} value={stopPrice} onChange={e => setStopPrice(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--accent-gold)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
              </div>
            )}
            <div>
              <label htmlFor="po-tif" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TIME IN FORCE</label>
              <select id="po-tif" value={timeInForce} onChange={e => setTimeInForce(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="GTC">GTC</option>
                <option value="IOC">IOC</option>
                <option value="DAY">DAY</option>
              </select>
            </div>
            <div>
              <label htmlFor="po-entry" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY PRICE</label>
              <input id="po-entry" type="number" step="any" value={entryPrice} onChange={e => setEntryPrice(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div>
              <label htmlFor="po-sl" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>STOP LOSS</label>
              <input id="po-sl" type="number" step="any" value={stopLoss} onChange={e => setStopLoss(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div style={{ gridColumn: '1 / span 2' }}>
              <label htmlFor="po-tp" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TAKE PROFIT TARGET</label>
              <input id="po-tp" type="number" step="any" value={takeProfit} onChange={e => setTakeProfit(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div>
              <label htmlFor="po-tp1" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>OCO TP1 (50% + BE) OPT</label>
              <input id="po-tp1" type="number" step="any" placeholder="Optional" value={tp1} onChange={e => setTp1(e.target.value)} style={{ width: '100%', padding: '6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div>
              <label htmlFor="po-tp2" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>OCO TP2 FINAL OPT</label>
              <input id="po-tp2" type="number" step="any" placeholder="Optional" value={tp2} onChange={e => setTp2(e.target.value)} style={{ width: '100%', padding: '6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div style={{ gridColumn: '1 / span 2', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px' }}>
              <input id="po-trail" type="checkbox" checked={trailOnSubmit} onChange={e => setTrailOnSubmit(e.target.checked)} />
              <label htmlFor="po-trail">Enable Automated Monotonic SL Trailing (activates @ 1.0R, trails 0.75R)</label>
            </div>
          </div>

          <button onClick={handleSizeAndCheck} className="btn btn-primary" style={{ padding: '9px' }}>
            1. Size Position &amp; Run Risk Check
          </button>

          {sizedResult && !sizedResult.valid && (
            <div style={{ padding: '10px', background: 'rgba(229,107,114,0.12)', border: '1px solid var(--accent-red)', borderRadius: '4px', fontSize: '12px', color: 'var(--accent-red)' }}>
              <strong>Sizing Refused:</strong> {sizedResult.reason}
            </div>
          )}

          {sizedResult && sizedResult.valid && riskCheck && (
            <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '4px', border: `1px solid ${riskCheck.passed ? 'var(--accent-green)' : 'var(--accent-red)'}`, fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                <strong style={{ color: riskCheck.passed ? 'var(--accent-green)' : 'var(--accent-red)' }}>FIREWALL VERDICT: {riskCheck.verdict}</strong>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>FP: {riskCheck.fingerprint}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '4px' }}>
                <div>Computed Size: <strong>{sizedResult.qty} units</strong></div>
                <div>Limiting Cap: <strong>{sizedResult.limitingFactor}</strong></div>
                <div>Max Loss @ SL: <strong style={{ color: 'var(--accent-red)' }}>${sizedResult.maxLossUsd}</strong></div>
                <div>Reward @ TP: <strong style={{ color: 'var(--accent-green)' }}>${sizedResult.targetProfitUsd} ({sizedResult.rrr}R)</strong></div>
              </div>
              {riskCheck.reasons?.length > 0 && (
                <div style={{ color: 'var(--accent-red)', marginTop: '4px' }}>
                  {riskCheck.reasons.map((r, i) => <div key={i}>• {r}</div>)}
                </div>
              )}
              {riskCheck.passed && (
                <>
                  {!wsHealthy && (
                    <div style={{ fontSize: '11px', color: 'var(--accent-red)', marginTop: '4px' }}>
                      Live WebSocket feed disconnected or stale (&gt;45s). Waiting for live reconnect before submitting.
                    </div>
                  )}
                  <button
                    onClick={handleExecutePaper}
                    disabled={!wsHealthy}
                    className={wsHealthy ? 'btn btn-primary' : 'btn'}
                    style={{ marginTop: '6px', padding: '10px', fontWeight: 700 }}
                  >
                    {wsHealthy ? '2. SUBMIT VERIFIED PAPER ORDER' : '2. FEED RECONNECTING: SUBMISSION PAUSED'}
                  </button>
                </>
              )}
            </div>
          )}

          {statusMsg && (
            <div style={{ padding: '10px', borderRadius: '4px', fontSize: '12px', background: statusMsg.type === 'success' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)', color: statusMsg.type === 'success' ? '#34d399' : '#fca5a5' }}>
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Open Positions + Recent Order History */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase' }}>
              Live Open Paper Positions ({portfolio?.positions?.length || 0})
            </h3>
            <button
              onClick={async () => {
                const r = await fetch('/api/paper/reconcile', { method: 'POST' });
                const j = await r.json();
                if (j.data) onNotice?.(`Reconciled: ${j.data.status} (${j.data.openPositions} pos, $${j.data.usedMargin} margin)`, 'info');
              }}
              className="btn"
              style={{ padding: '3px 8px', fontSize: '10px' }}
            >
              Reconcile Positions
            </button>
          </div>
          {(portfolio?.pendingOrders?.length || 0) > 0 && (
            <div style={{ padding: '8px', background: 'rgba(245,158,11,0.08)', borderRadius: '4px', border: '1px solid rgba(245,158,11,0.3)', fontSize: '11px' }}>
              <div style={{ fontWeight: 700, color: '#fbbf24', marginBottom: '4px' }}>Working Pending Orders ({portfolio.pendingOrders.length})</div>
              {portfolio.pendingOrders.map(po => (
                <div key={po.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '3px' }}>
                  <span>{po.symbol} {po.orderType} {po.side} {po.qty} @ {po.triggerPrice} ({po.timeInForce})</span>
                  <button
                    onClick={async () => {
                      await fetch(`/api/paper/orders/${po.id}`, { method: 'DELETE' });
                      onRefreshPortfolio?.();
                    }}
                    className="btn"
                    style={{ padding: '2px 6px', fontSize: '10px', color: '#ef4444' }}
                  >
                    Cancel
                  </button>
                </div>
              ))}
            </div>
          )}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '8px' }}>Symbol</th>
                  <th style={{ padding: '8px' }}>Side</th>
                  <th style={{ padding: '8px' }}>Qty</th>
                  <th style={{ padding: '8px' }}>Entry / Mark</th>
                  <th style={{ padding: '8px' }}>SL / TP</th>
                  <th style={{ padding: '8px' }}>Unrealized</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {(portfolio?.positions || []).map(pos => {
                  const trailEnabled = Boolean(pos.trailingStop?.enabled);
                  const slVal = slDrafts[pos.id] !== undefined ? slDrafts[pos.id] : (pos.stopLoss ?? '');
                  return (
                  <tr key={pos.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                    <td style={{ padding: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <AssetEmblem symbol={pos.symbol} size={18} />
                        <button
                          type="button"
                          onClick={() => onOpenChart?.(pos.symbol)}
                          style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', fontWeight: 700, cursor: 'pointer', padding: 0, textAlign: 'left' }}
                          title={`Inspect ${pos.symbol} live chart`}
                        >
                          {pos.symbol}
                        </button>
                      </div>
                      <span style={{ fontSize: '9px', color: 'var(--text-muted)' }}>
                        {pos.source || 'PAPER'} {pos.breakevenLocked ? '• PROFIT LOCKED' : ''} {trailEnabled ? '• AUTO TRAIL' : ''}
                      </span>
                    </td>
                    <td style={{ padding: '8px', color: pos.side === 'BUY' ? '#10b981' : '#ef4444', fontWeight: 700 }}>{pos.side}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{pos.qty}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{pos.entryPrice} → {pos.markPrice}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '4px' }}>
                        <input
                          aria-label={`Stop loss for ${pos.symbol}`}
                          type="number"
                          step="any"
                          value={slVal}
                          onChange={(e) => setSlDrafts(prev => ({ ...prev, [pos.id]: e.target.value }))}
                          style={{ width: '78px', padding: '2px 4px', fontSize: '11px', background: 'var(--bg-secondary)', color: '#f87171', border: '1px solid var(--border-color)', borderRadius: '3px', fontFamily: 'var(--font-mono)' }}
                        />
                        <button
                          onClick={() => handleUpdatePositionSl(pos.id, { stopLoss: Number(slVal) }, `Updated ${pos.symbol} SL -> ${slVal}`)}
                          className="btn"
                          style={{ padding: '2px 5px', fontSize: '10px' }}
                          title="Move SL (supports trailing past entry into profit)"
                        >
                          Set SL
                        </button>
                      </div>
                      <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                        <span style={{ color: '#10b981', fontSize: '10px' }}>TP: {pos.takeProfit ?? '--'}</span>
                        <button
                          onClick={() => handleLockProfitTrail(pos)}
                          className="btn"
                          style={{ padding: '1px 5px', fontSize: '9px', borderColor: '#06b6d4', color: '#22d3ee' }}
                          title="Trail Stop Loss closer to market / lock profit"
                        >
                          Trail SL
                        </button>
                        <button
                          onClick={() => handleUpdatePositionSl(
                            pos.id,
                            { trailingStop: { enabled: !trailEnabled, trailDistanceR: 0.75, activateAtR: 1.0 } },
                            `${pos.symbol} Auto-Trail ${!trailEnabled ? 'ENABLED' : 'PAUSED'}`
                          )}
                          className="btn"
                          style={{
                            padding: '1px 5px',
                            fontSize: '9px',
                            borderColor: trailEnabled ? '#10b981' : 'var(--border-color)',
                            color: trailEnabled ? '#34d399' : 'var(--text-muted)'
                          }}
                        >
                          {trailEnabled ? 'Auto-Trail ON' : 'Auto-Trail'}
                        </button>
                      </div>
                    </td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: pos.unrealizedPnl >= 0 ? '#10b981' : '#ef4444' }}>
                      {pos.unrealizedPnl >= 0 ? `+$${pos.unrealizedPnl}` : `-$${Math.abs(pos.unrealizedPnl)}`} {pos.currentR != null ? `(${pos.currentR}R)` : ''}
                    </td>
                    <td style={{ padding: '8px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button onClick={() => handlePartialClose(pos.id)} className="btn" style={{ padding: '3px 7px', fontSize: '10px', marginRight: '4px' }}>50% TP</button>
                      <button onClick={() => handleClosePos(pos.id)} className="btn" style={{ padding: '3px 8px', fontSize: '11px' }}>Close</button>
                    </td>
                  </tr>
                  );
                })}
                {(!portfolio?.positions || portfolio.positions.length === 0) && (
                  <tr>
                    <td colSpan={7} style={{ padding: '16px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      No active paper positions. Auto-Algo Trader &amp; manual Risk-Checked orders appear here live.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <h4 style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginTop: '6px' }}>
            Recent Filled Order Ledger ({portfolio?.recentOrders?.length || 0})
          </h4>
          <div style={{ maxHeight: '150px', overflowY: 'auto', fontSize: '11px' }}>
            {(portfolio?.recentOrders || []).slice(0, 12).map(o => (
              <div key={o.id} style={{ padding: '5px 8px', borderBottom: '1px solid rgba(255,255,255,0.04)', display: 'flex', justifyContent: 'space-between', fontFamily: 'var(--font-mono)' }}>
                <span><strong>{o.symbol}</strong> {o.side} {o.qty} @ {o.entryPrice} ({o.source})</span>
                <span style={{ color: 'var(--text-muted)' }}>FP:{o.fingerprint}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Institutional Analytics Strip + Configurable Strategy Registry */}
      {portfolio?.analytics && (
        <div className="card">
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '10px', color: 'var(--accent-cyan)' }}>
            Institutional Portfolio Risk &amp; Performance Analytics ({portfolio.analytics.totalTrades} Closed Trades • {portfolio.analytics.status})
          </h4>
          <div className="responsive-6col" style={{ fontSize: '12px' }}>
            <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>PROFIT FACTOR</span><strong style={{ fontFamily: 'var(--font-mono)' }}>{portfolio.analytics.profitFactor ?? '--'}</strong></div>
            <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>SHARPE / SORTINO</span><strong style={{ fontFamily: 'var(--font-mono)' }}>{portfolio.analytics.sharpeRatio ?? 0} / {portfolio.analytics.sortinoRatio ?? 0}</strong></div>
            <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>CALMAR / SQN</span><strong style={{ fontFamily: 'var(--font-mono)' }}>{portfolio.analytics.calmarRatio ?? 0} / {portfolio.analytics.sqn ?? 0}</strong></div>
            <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>MAX DRAWDOWN</span><strong style={{ fontFamily: 'var(--font-mono)', color: '#ef4444' }}>{portfolio.analytics.maxDrawdownPct ?? 0}%</strong></div>
            <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>95% HIST VAR</span><strong style={{ fontFamily: 'var(--font-mono)', color: '#f59e0b' }}>{portfolio.analytics.var95Pct ?? 0}%</strong></div>
            <div><span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>EXPECTANCY</span><strong style={{ fontFamily: 'var(--font-mono)' }}>${portfolio.analytics.expectancy ?? 0}</strong></div>
          </div>
          {(exposure || execQuality || eqCurve.length > 0) && (
            <div className="responsive-3col" style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid var(--border-color)', fontSize: '11px' }}>
              {exposure && (
                <div>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>GROSS / NET EXPOSURE</span>
                  <strong style={{ fontFamily: 'var(--font-mono)' }}>${(exposure.grossNotional || 0).toLocaleString()} / ${(exposure.netExposure ?? exposure.netNotional ?? 0).toLocaleString()}</strong>
                </div>
              )}
              {execQuality && (
                <div>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>EXEC QUALITY (SLIPPAGE / FEES)</span>
                  <strong style={{ fontFamily: 'var(--font-mono)' }}>{execQuality.avgSlippageBps ?? 0} bps • ${execQuality.totalCommission ?? 0} ({execQuality.filledOrders ?? 0} fills)</strong>
                </div>
              )}
              {eqCurve.length > 0 && (
                <div>
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'block' }}>CLOSED EQUITY CURVE</span>
                  <strong style={{ fontFamily: 'var(--font-mono)' }}>{eqCurve.length} pts • ${eqCurve[eqCurve.length - 1]?.equity?.toLocaleString?.() ?? '--'}</strong>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {stratPerf.length > 0 && (
        <div className="card">
          <h4 style={{ fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '8px' }}>
            Strategy Attribution Performance
          </h4>
          <div className="responsive-3col" style={{ fontSize: '11px' }}>
            {stratPerf.slice(0, 6).map((sp) => {
              const pnlVal = Number(sp.netPnl ?? sp.totalPnl ?? 0);
              return (
                <div key={sp.id || sp.strategyId || sp.name} style={{ padding: '7px 9px', background: 'var(--bg-secondary)', borderRadius: '4px' }}>
                  <div style={{ fontWeight: 700 }}>{sp.name || sp.id || sp.strategyId}</div>
                  <div style={{ fontFamily: 'var(--font-mono)', color: pnlVal >= 0 ? '#10b981' : '#ef4444' }}>
                    {sp.trades} trades • Win {sp.winRate}% • ${pnlVal.toFixed(2)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase' }}>
            Algorithmic Strategy Registry &amp; Builder ({strategies.filter(s => s.enabled).length}/{strategies.length} Active)
          </h3>
          <form onSubmit={handleCreateStrategy} style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <input placeholder="New strategy name..." value={newStrat.name} onChange={e => setNewStrat({ ...newStrat, name: e.target.value })} style={{ padding: '4px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }} />
            <select value={newStrat.category} onChange={e => setNewStrat({ ...newStrat, category: e.target.value })} style={{ padding: '4px 6px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '11px' }}>
              <option value="SMC_ICT">SMC/ICT</option>
              <option value="BREAKOUT">Breakout</option>
              <option value="TREND_FOLLOWING">Trend Following</option>
              <option value="MEAN_REVERSION">Mean Reversion</option>
            </select>
            <button type="submit" className="btn btn-primary" style={{ padding: '4px 10px', fontSize: '11px' }}>+ Add Strategy</button>
          </form>
        </div>
        <div className="responsive-2col">
          {strategies.map(st => (
            <div key={st.id} style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: `1px solid ${st.enabled ? 'rgba(16,185,129,0.4)' : 'var(--border-color)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
              <div>
                <div style={{ fontSize: '12px', fontWeight: 700 }}>{st.name} <span style={{ fontSize: '10px', color: 'var(--accent-cyan)' }}>v{st.version}</span></div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', margin: '3px 0' }}>{st.description}</div>
                <div style={{ fontSize: '10px', fontFamily: 'var(--font-mono)' }}>
                  Min Score: {st.minConfluence} • Min R:R {st.minRRR} • {st.stopRule}
                  {st.smcRequired ? ' • SMC Guard' : ''}
                  {st.sessionFilter ? ` • ${st.sessionFilter}` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', gap: '4px', alignItems: 'center', flexWrap: 'wrap' }}>
                <button onClick={() => setEditingStrat({ ...st })} className="btn" style={{ padding: '3px 7px', fontSize: '10px' }}>Edit</button>
                <button onClick={() => handleDuplicateStrategy(st.id)} className="btn" style={{ padding: '3px 7px', fontSize: '10px' }}>Clone</button>
                <button onClick={() => handleToggleStrategy(st)} className="btn" style={{ padding: '3px 8px', fontSize: '10px', color: st.enabled ? '#34d399' : '#94a3b8' }}>
                  {st.enabled ? 'ENABLED' : 'DISABLED'}
                </button>
                <button onClick={() => handleDeleteStrategy(st.id)} className="btn" style={{ padding: '3px 7px', fontSize: '10px', color: '#ef4444' }}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
        {editingStrat && (
          <form onSubmit={handleSaveEditedStrategy} style={{ marginTop: '8px', padding: '10px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', border: '1px solid var(--accent-cyan)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px', fontSize: '11px' }}>
            <div>
              <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>NAME</label>
              <input value={editingStrat.name} onChange={e => setEditingStrat({ ...editingStrat, name: e.target.value })} style={{ width: '100%', padding: '5px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>MIN SCORE</label>
              <input type="number" min="40" max="100" value={editingStrat.minConfluence} onChange={e => setEditingStrat({ ...editingStrat, minConfluence: e.target.value })} style={{ width: '100%', padding: '5px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>MIN R:R</label>
              <input type="number" step="0.1" min="1" max="10" value={editingStrat.minRRR} onChange={e => setEditingStrat({ ...editingStrat, minRRR: e.target.value })} style={{ width: '100%', padding: '5px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label style={{ fontSize: '9px', color: 'var(--text-muted)' }}>SESSION FILTER</label>
              <select value={editingStrat.sessionFilter || 'ALL_SESSIONS'} onChange={e => setEditingStrat({ ...editingStrat, sessionFilter: e.target.value })} style={{ width: '100%', padding: '5px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL_SESSIONS">ALL SESSIONS</option>
                <option value="LONDON_NY">LONDON + NY</option>
                <option value="NY_ONLY">NY KILLZONE</option>
              </select>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input type="checkbox" checked={Boolean(editingStrat.smcRequired)} onChange={e => setEditingStrat({ ...editingStrat, smcRequired: e.target.checked })} />
              Require SMC Confluence
            </label>
            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
              <button type="submit" className="btn btn-primary" style={{ padding: '5px 10px', fontSize: '11px' }}>Save Rules</button>
              <button type="button" onClick={() => setEditingStrat(null)} className="btn" style={{ padding: '5px 8px', fontSize: '11px' }}>Cancel</button>
            </div>
          </form>
        )}
      </div>

      {/* Portfolio Correlation Matrix + Shadow Mode Execution Ledger */}
      <div className="responsive-2col">
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Portfolio Return Correlation Matrix ({corrMatrix?.timeframe || '1H'})
          </h3>
          {corrMatrix?.matrix?.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    {corrMatrix.symbols.map(s => <th key={s}>{s}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {corrMatrix.matrix.map(row => (
                    <tr key={row.symbol}>
                      <td><strong>{row.symbol}</strong></td>
                      {row.correlations.map(cell => (
                        <td key={cell.symbol} className="mono" style={{ color: cell.value == null ? 'var(--text-muted)' : cell.value > 0.65 ? '#F06464' : cell.value < -0.35 ? '#20C997' : 'var(--text-main)' }}>
                          {cell.value == null ? '--' : cell.value.toFixed(2)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Loading live multi-asset Pearson correlation matrix...</div>
          )}
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-gold)' }}>
              Shadow Execution Ledger ({shadowTrades.length})
            </h3>
            {onSetOperatingMode && (
              <button
                type="button"
                className="btn"
                style={{ padding: '3px 8px', fontSize: '10px', borderColor: executionState?.operatingMode === 'SHADOW' ? '#20C9A6' : undefined }}
                onClick={() => onSetOperatingMode(executionState?.operatingMode === 'SHADOW' ? 'MANUAL' : 'SHADOW')}
              >
                {executionState?.operatingMode === 'SHADOW' ? 'Exit Shadow Mode' : 'Activate Shadow Mode'}
              </button>
            )}
          </div>
          {shadowTrades.length === 0 ? (
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Shadow Mode evaluates closed-bar strategy signals in real time without modifying paper cash or equity.
            </div>
          ) : (
            <div style={{ maxHeight: '180px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11px' }}>
              {shadowTrades.slice(0, 12).map(st => (
                <div key={st.id} style={{ padding: '6px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', display: 'flex', justifyContent: 'space-between' }}>
                  <span><strong>{st.symbol}</strong> {st.side} @ {st.entryPrice} (Score {st.score})</span>
                  <span className="mono" style={{ color: st.status === 'SHADOW_WIN' ? '#20C997' : st.status === 'SHADOW_LOSS' ? '#F06464' : '#D6B46A' }}>
                    {st.status} {st.pnlR ? `(${st.pnlR}R)` : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
