import React, { useState, useEffect, useCallback, useRef } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';
import { EmaObserverChart } from './EmaObserverChart.jsx';

const ALL_TIMEFRAMES = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D'];

function stateBadgeStyle(state) {
  switch (state) {
    case 'CONFIRMED': return { bg: 'rgba(32, 201, 151, 0.16)', border: '#20c997', color: '#20c997' };
    case 'FORMING': return { bg: 'rgba(56, 189, 248, 0.16)', border: '#38bdf8', color: '#38bdf8' };
    case 'DETECTED': return { bg: 'rgba(214, 180, 106, 0.16)', border: '#d6b46a', color: '#d6b46a' };
    case 'FAILED':
    case 'INVALIDATED': return { bg: 'rgba(240, 100, 100, 0.16)', border: '#f06464', color: '#f06464' };
    default: return { bg: 'rgba(148, 163, 184, 0.14)', border: '#64748b', color: '#94a3b8' };
  }
}

function feedBadgeStyle(status) {
  if (status === 'LIVE') return { bg: 'rgba(32, 201, 151, 0.16)', color: '#20c997', border: '#20c997' };
  if (status === 'DELAYED') return { bg: 'rgba(214, 180, 106, 0.16)', color: '#d6b46a', border: '#d6b46a' };
  return { bg: 'rgba(240, 100, 100, 0.16)', color: '#f06464', border: '#f06464' };
}

function regimeBadgeStyle(regime) {
  switch (regime) {
    case 'SIDEWAYS': return { bg: 'rgba(245, 158, 11, 0.18)', color: '#fbbf24', border: '#f59e0b' };
    case 'TRANSITIONING': return { bg: 'rgba(56, 189, 248, 0.16)', color: '#38bdf8', border: '#38bdf8' };
    case 'DIRECTIONAL': return { bg: 'rgba(32, 201, 151, 0.16)', color: '#20c997', border: '#20c997' };
    default: return { bg: 'rgba(148, 163, 184, 0.15)', color: '#94a3b8', border: '#64748b' };
  }
}

let sharedAudioCtx = null;

function playGentleChime() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {});
    }
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(740, sharedAudioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(988, sharedAudioCtx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.05, sharedAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, sharedAudioCtx.currentTime + 0.24);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + 0.25);
  } catch {}
}

const EMA_SENSITIVITY_PRESETS = {
  CONSERVATIVE: {
    label: 'Conservative (Fewer, Stronger Alerts)',
    proximityPct: 0.15,
    touchTolerancePct: 0.02,
    sustainedConfirmBars: 3,
    rejectionWickRatio: 1.5,
    minSidewaysRejectionStrength: 65,
    cooldownSeconds: 60
  },
  BALANCED: {
    label: 'Balanced (Default)',
    proximityPct: 0.20,
    touchTolerancePct: 0.03,
    sustainedConfirmBars: 2,
    rejectionWickRatio: 1.2,
    minSidewaysRejectionStrength: 55,
    cooldownSeconds: 30
  },
  SENSITIVE: {
    label: 'Sensitive (Early Zone Notices)',
    proximityPct: 0.28,
    touchTolerancePct: 0.05,
    sustainedConfirmBars: 2,
    rejectionWickRatio: 1.0,
    minSidewaysRejectionStrength: 45,
    cooldownSeconds: 15
  }
};

export function EmaObserverView({
  watchlist = [],
  userPrefs = {},
  lastEmaAlert = null,
  lastEmaSnapshot = null,
  wsStatus = 'connected',
  authenticated = true,
  onNotice
}) {
  const isBeginner = userPrefs?.experienceLevel === 'BEGINNER';
  const [tab, setTab] = useState('DASHBOARD'); // DASHBOARD | CHART | ALERTS | VALIDATION | SETTINGS
  const [statusData, setStatusData] = useState(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState(null);
  const [configDraft, setConfigDraft] = useState(null);
  const [savingConfig, setSavingConfig] = useState(false);

  // Chart & Dashboard TF state
  const [dashboardTf, setDashboardTf] = useState(null);
  const [chartSymbol, setChartSymbol] = useState('XAUUSD');
  const [chartTf, setChartTf] = useState('5m');
  const [chartBundle, setChartBundle] = useState(null);
  const [chartError, setChartError] = useState(null);
  const [evaluating, setEvaluating] = useState(false);

  // Alert Centre + Detail state
  const [alertCategory, setAlertCategory] = useState('ALL');
  const [alertStateFilter, setAlertStateFilter] = useState('ALL');
  const [alertEmaFilter, setAlertEmaFilter] = useState('ALL');
  const [alertRegimeFilter, setAlertRegimeFilter] = useState('ALL');
  const [alertDeliveryFilter, setAlertDeliveryFilter] = useState('ALL');
  const [alertSymbolFilter, setAlertSymbolFilter] = useState('ALL');
  const [alertTfFilter, setAlertTfFilter] = useState('ALL');
  const [alertDateFilter, setAlertDateFilter] = useState('ALL'); // ALL | TODAY | 24H
  const [alertsList, setAlertsList] = useState([]);
  const [alertsAuthRequired, setAlertsAuthRequired] = useState(false);
  const [alertsError, setAlertsError] = useState(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [newInstrumentInput, setNewInstrumentInput] = useState('');

  // Historical Validation state
  const [valSymbol, setValSymbol] = useState('XAUUSD');
  const [valTf, setValTf] = useState('5m');
  const [valRunning, setValRunning] = useState(false);
  const [valResult, setValResult] = useState(null);
  const lastAlertIdRef = useRef(null);

  const loadStatus = useCallback(async () => {
    setStatusError(null);
    try {
      const res = await fetch('/api/ema-observer/status', { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
      if (json.data) {
        setStatusData(json.data);
        setConfigDraft((prev) => prev || json.data.config);
        setUnreadCount(json.data.notifications?.unreadCount || 0);
      }
    } catch (err) {
      setStatusError(err?.message || 'Unable to load EMA observer status');
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadChartBundle = useCallback(async (sym, tf) => {
    setChartError(null);
    try {
      const res = await fetch(`/api/ema-observer/candles/${encodeURIComponent(sym)}?timeframe=${encodeURIComponent(tf)}&limit=300`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
      if (json.data) setChartBundle(json.data);
    } catch (err) {
      setChartError(err?.message || `Unable to load chart candles for ${sym}`);
    }
  }, []);

  const loadAlerts = useCallback(async () => {
    setAlertsError(null);
    if (!authenticated) {
      setAlertsAuthRequired(true);
      setAlertsList([]);
      return;
    }
    try {
      const params = new URLSearchParams();
      if (alertSymbolFilter !== 'ALL') params.set('symbol', alertSymbolFilter);
      if (alertTfFilter !== 'ALL') params.set('timeframe', alertTfFilter);
      if (alertCategory !== 'ALL') params.set('category', alertCategory);
      if (alertEmaFilter !== 'ALL') params.set('emaType', alertEmaFilter);
      if (alertRegimeFilter !== 'ALL') params.set('regime', alertRegimeFilter);
      if (alertDeliveryFilter !== 'ALL') params.set('deliveryState', alertDeliveryFilter);
      if (alertStateFilter !== 'ALL') params.set('state', alertStateFilter);
      if (alertDateFilter === '24H') params.set('dateFrom', String(Date.now() - 86400000));
      if (alertDateFilter === 'TODAY') {
        const start = new Date();
        start.setUTCHours(0, 0, 0, 0);
        params.set('dateFrom', String(start.getTime()));
      }
      const res = await fetch(`/api/ema-observer/alerts?${params.toString()}`, { credentials: 'include' });
      if (res.status === 401) {
        setAlertsAuthRequired(true);
        setAlertsList([]);
        return;
      }
      setAlertsAuthRequired(false);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || `HTTP ${res.status}`);
      if (json.data) {
        setAlertsList(json.data.events || []);
        setUnreadCount(json.data.unreadCount || 0);
      }
    } catch (err) {
      setAlertsError(err?.message || 'Unable to load alert history');
    }
  }, [authenticated, alertSymbolFilter, alertTfFilter, alertCategory, alertEmaFilter, alertRegimeFilter, alertDeliveryFilter, alertStateFilter, alertDateFilter]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    loadChartBundle(chartSymbol, chartTf);
  }, [chartSymbol, chartTf, loadChartBundle]);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts, authenticated]);

  // Apply real-time WS snapshots smoothly in-memory without spamming full 300-bar REST refetches
  useEffect(() => {
    if (!lastEmaSnapshot) return;
    setStatusData((prev) => {
      if (!prev) return prev;
      const cards = prev.cards.map((c) => {
        if (c.symbol !== lastEmaSnapshot.symbol) return c;
        const nextByTf = { ...c.byTimeframe, [lastEmaSnapshot.timeframe]: lastEmaSnapshot };
        return {
          ...c,
          byTimeframe: nextByTf,
          primary: c.primaryTimeframe === lastEmaSnapshot.timeframe ? lastEmaSnapshot : c.primary
        };
      });
      return { ...prev, cards };
    });

    if (lastEmaSnapshot.symbol === chartSymbol && lastEmaSnapshot.timeframe === chartTf) {
      let needRolloverFetch = false;
      setChartBundle((prev) => {
        if (!prev || !Array.isArray(prev.candles) || prev.candles.length === 0) {
          needRolloverFetch = true;
          return prev;
        }
        const latestBar = prev.candles[prev.candles.length - 1];
        const snapPrice = lastEmaSnapshot.livePrice;
        if (Number.isFinite(snapPrice) && latestBar) {
          const nextCandles = [...prev.candles];
          const updatedBar = {
            ...latestBar,
            close: snapPrice,
            high: Math.max(latestBar.high, snapPrice),
            low: Math.min(latestBar.low, snapPrice)
          };
          nextCandles[nextCandles.length - 1] = updatedBar;
          const nextE10 = Array.isArray(prev.ema10Series) ? [...prev.ema10Series] : [];
          const nextE200 = Array.isArray(prev.ema200Series) ? [...prev.ema200Series] : [];
          if (Number.isFinite(lastEmaSnapshot.ema10?.value) && nextE10.length > 0) {
            nextE10[nextE10.length - 1] = lastEmaSnapshot.ema10.value;
          }
          if (Number.isFinite(lastEmaSnapshot.ema200?.value) && nextE200.length > 0) {
            nextE200[nextE200.length - 1] = lastEmaSnapshot.ema200.value;
          }
          if (latestBar.closeTime && Date.now() > latestBar.closeTime + 2000) {
            needRolloverFetch = true;
          }
          return {
            ...prev,
            snapshot: lastEmaSnapshot,
            candles: nextCandles,
            ema10Series: nextE10,
            ema200Series: nextE200
          };
        }
        return { ...prev, snapshot: lastEmaSnapshot };
      });
      if (needRolloverFetch) {
        loadChartBundle(chartSymbol, chartTf);
      }
    }
  }, [lastEmaSnapshot, chartSymbol, chartTf, loadChartBundle]);

  // Apply real-time WS alerts + optional sound / browser notification + delivery ACK
  useEffect(() => {
    if (!lastEmaAlert || lastEmaAlert.id === lastAlertIdRef.current) return;
    lastAlertIdRef.current = lastEmaAlert.id;

    setUnreadCount((c) => c + 1);
    if (lastEmaAlert.event) {
      setAlertsList((prev) => [lastEmaAlert.event, ...prev.filter((e) => e.id !== lastEmaAlert.event.id)].slice(0, 200));
    }

    if (lastEmaAlert.playSound) playGentleChime();
    if (lastEmaAlert.browserNotify && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(lastEmaAlert.title, { body: lastEmaAlert.message });
      } catch {}
    }

    if (authenticated) {
      fetch(`/api/ema-observer/notifications/${encodeURIComponent(lastEmaAlert.id)}/ack`, {
        method: 'POST',
        credentials: 'include'
      }).catch(() => {});
    }
  }, [lastEmaAlert, authenticated]);

  const handleSelectAlertDetail = async (evtOrId) => {
    const id = typeof evtOrId === 'string' ? evtOrId : evtOrId?.id;
    if (!id) return;
    try {
      const res = await fetch(`/api/ema-observer/alerts/${encodeURIComponent(id)}`, { credentials: 'include' });
      const json = await res.json();
      if (json.data) {
        setSelectedEvent(json.data);
        return;
      }
    } catch {}
    if (typeof evtOrId === 'object') setSelectedEvent(evtOrId);
  };

  const handleSaveConfig = async () => {
    if (!configDraft) return;
    setSavingConfig(true);
    try {
      const res = await fetch('/api/ema-observer/config', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(configDraft)
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Failed to save settings');
      setConfigDraft(json.data);
      onNotice?.('Saved Shubham Gadekar EMA observation settings', 'success');
      await loadStatus();
    } catch (err) {
      onNotice?.(err.message, 'error');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleEvaluateNow = async () => {
    setEvaluating(true);
    try {
      if (authenticated) {
        const res = await fetch('/api/ema-observer/evaluate', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ symbol: chartSymbol, timeframe: chartTf })
        });
        if (res.status === 401) {
          onNotice?.('Sign in to trigger alert emissions; refreshing live market snapshots cleanly.', 'info');
        }
      }
      await Promise.all([loadChartBundle(chartSymbol, chartTf), loadAlerts(), loadStatus()]);
      onNotice?.(`Refreshed ${chartSymbol} (${chartTf}) 10 EMA & MAGNETIC LINE observation`, 'info');
    } catch {} finally {
      setEvaluating(false);
    }
  };

  const handleMarkAllRead = async () => {
    if (!authenticated) {
      setUnreadCount(0);
      return;
    }
    try {
      const res = await fetch('/api/ema-observer/alerts/read-all', { method: 'POST', credentials: 'include' });
      if (res.ok) setUnreadCount(0);
    } catch {}
  };

  const requestBrowserNotify = async () => {
    if (typeof Notification === 'undefined') {
      onNotice?.('Browser notifications are not supported in this context', 'info');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setConfigDraft((prev) => prev ? { ...prev, channels: { ...prev.channels, browser: true } } : prev);
      onNotice?.('Browser notifications enabled', 'success');
    }
  };

  const cfg = configDraft || statusData?.config;
  const instrumentChoices = Array.from(new Set([...(cfg?.instruments || []), ...watchlist.map((w) => w.symbol)])).filter(Boolean);
  const cards = statusData?.cards || [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px', maxWidth: '1440px', margin: '0 auto', width: '100%' }}>
      {/* Strategy Owner Identity Banner */}
      <div className="panel" style={{ padding: '16px', background: 'var(--bg-card)', border: '1px solid var(--border-color)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '11px', fontWeight: 500, color: 'var(--accent-gold)' }}>
                Strategy Owner · Shubham Gadekar
              </span>
              <span className={`badge ${wsStatus === 'connected' ? 'badge-live' : 'badge-synthetic'}`}>
                <span className="pulse-dot" />
                {wsStatus === 'connected' ? 'REAL-TIME STREAM' : 'RECONNECTING'}
              </span>
              {cfg?.modifiedConfig && (
                <span className="badge badge-synthetic">MODIFIED EMA PERIODS</span>
              )}
            </div>
            <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 600, color: 'var(--text-main)' }}>
              10 EMA Rejection + 200 EMA Magnetic Line
            </h1>
            <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
              Automated Market Observation &amp; Alert Platform · <strong style={{ color: 'var(--accent-silver)', fontWeight: 500 }}>Zero BUY/SELL Recommendations · Final Decision Always Remains With User</strong>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
            <div className="mono" style={{ display: 'flex', gap: '8px', fontSize: '11px', fontFamily: 'var(--font-mono)', background: 'var(--bg-secondary)', padding: '6px 10px', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
              <span style={{ color: 'var(--accent-red)', fontWeight: 600 }}>● {cfg?.ema10Period || 10} EMA</span>
              <span style={{ color: 'var(--border-strong)' }}>|</span>
              <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>● {cfg?.ema200Period || 200} Magnetic Line</span>
            </div>
            <button type="button" className="btn" onClick={handleEvaluateNow} disabled={evaluating} style={{ fontSize: '12px' }}>
              {evaluating ? 'Scanning…' : 'Scan Now'}
            </button>
          </div>
        </div>

        {/* Core 4 Observation Modules Status Strip (Screenshot 2 Architecture) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '8px', marginTop: '12px' }}>
          {[
            { label: '10 EMA Monitor', active: cfg?.active && (cfg.enable10EmaProximity || cfg.enable10EmaBullishRejection || cfg.enable10EmaBearishRejection || cfg.enable10EmaCrossover || cfg.enable10EmaTouch) !== false },
            { label: 'Magnetic Line Tracker', active: cfg?.active && cfg.showMagneticLineObservations !== false },
            { label: 'Candle Behaviour Scanner', active: cfg?.active && cfg.enableCandlePatterns !== false },
            { label: 'Multi-Timeframe Alerts', active: cfg?.active && (cfg?.timeframes?.length || 0) > 0, detail: (cfg?.timeframes || []).join(', ') }
          ].map((mod) => (
            <div key={mod.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '7px 10px', background: 'var(--bg-secondary)', borderRadius: '4px', border: '1px solid var(--border-color)', fontSize: '11px' }}>
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>{mod.label}</div>
                {mod.detail && <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{mod.detail}</div>}
              </div>
              <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 7px', borderRadius: '3px', background: mod.active ? 'rgba(32,201,151,0.16)' : 'rgba(148,163,184,0.15)', color: mod.active ? 'var(--accent-green)' : 'var(--text-muted)' }}>
                {mod.active ? 'Active' : 'Paused'}
              </span>
            </div>
          ))}
        </div>

        {/* 7-Stage Magnetic Line Lifecycle Strip */}
        {(() => {
          const activeSnaps = cards.map((c) => c.primary).filter(Boolean);
          const signalTexts = [
            lastEmaAlert?.title || '',
            lastEmaAlert?.category || '',
            ...alertsList.slice(0, 8).map((a) => `${a.category || ''} ${a.title || ''}`),
            ...activeSnaps.map((s) => `${s.proximityStatus || ''} ${s.interactionState?.ema200?.lifecycleState || ''} ${s.emaRelationship?.alignment || ''}`)
          ].join(' ').toUpperCase();
          const stages = [
            { id: 'EMA10_APPROACH_200', label: '1. EMA 10 Approaching 200', hit: signalTexts.includes('CONVERGING') || signalTexts.includes('EMA10_APPROACHING_200') || activeSnaps.some((s) => s.emaRelationship?.available && Math.abs(s.emaRelationship.spreadPct) < 0.2) },
            { id: 'PRICE_APPROACH_200', label: '2. Price Approaching 200', hit: signalTexts.includes('APPROACHING') || signalTexts.includes('NEAR_MAGNETIC') || activeSnaps.some((s) => Number.isFinite(s.ema200?.distance?.pctDistance) && Math.abs(s.ema200.distance.pctDistance) <= 0.35) },
            { id: 'TOUCH_200', label: '3. Touch', hit: signalTexts.includes('TOUCH_200') || signalTexts.includes('TOUCHED') },
            { id: 'REJECTION_200', label: '4. Rejection', hit: signalTexts.includes('REJECTION_200') || signalTexts.includes('REJECTION') },
            { id: 'CROSS_200', label: '5. Cross', hit: signalTexts.includes('CROSS_200') || signalTexts.includes('CROSSOVER') },
            { id: 'BREAK_SUSTAIN', label: '6. Break & Sustain', hit: signalTexts.includes('SUSTAIN') || signalTexts.includes('BREAK_AND_SUSTAIN') },
            { id: 'FAILED_SUSTAIN', label: '7. Failed Sustain', hit: signalTexts.includes('FAILED_SUSTAIN') || signalTexts.includes('FAILED SUSTAIN') }
          ];
          return (
            <div style={{ marginTop: '8px', padding: '8px 10px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap', gap: '6px' }}>
                <span style={{ fontSize: '10px', fontWeight: 700, letterSpacing: '0.06em', color: 'var(--ema200-text)' }}>
                  200 EMA MAGNETIC LINE LIFECYCLE
                </span>
                <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                  Red 10 EMA + Magnetic 200 EMA live telemetry states
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '6px' }}>
                {stages.map((st) => (
                  <div
                    key={st.id}
                    style={{
                      padding: '5px 8px',
                      borderRadius: '3px',
                      border: `1px solid ${st.hit ? 'var(--ema200-text)' : 'var(--border-color)'}`,
                      background: st.hit ? 'rgba(234, 229, 218, 0.08)' : 'var(--bg-secondary)',
                      fontSize: '10px',
                      fontWeight: st.hit ? 700 : 500,
                      color: st.hit ? 'var(--ema200-text)' : 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '4px'
                    }}
                  >
                    <span>{st.label}</span>
                    {st.hit && <span style={{ fontSize: '9px', color: 'var(--accent-cyan)', fontFamily: 'var(--font-mono)' }}>LIVE</span>}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Plain-English Beginner Orientation Accordion */}
        <details open={isBeginner} style={{ marginTop: '10px', padding: '8px 12px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '12px' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--accent-gold)' }}>
            How This Strategy Works (Beginner Guide: Zero Auto-Trading)
          </summary>
          <div style={{ marginTop: '8px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px', fontSize: '11px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            <div><strong style={{ color: '#ef4444' }}>1. 10 EMA (Red Line):</strong> Short-term trend pulse. Watches price pulling back, touching, or rejecting cleanly off the fast average.</div>
            <div><strong style={{ color: 'var(--ema200-text)' }}>2. 200 EMA MAGNETIC LINE:</strong> Long-term major baseline. Tracks price approaching, touching, or extending away from the 200 EMA.</div>
            <div><strong style={{ color: 'var(--accent-cyan)' }}>3. Smart Sideways Filter:</strong> Automatically mutes choppy, repetitive 10 EMA touches while still showing strong wicks &amp; 200 EMA events.</div>
          </div>
        </details>

        {/* Navigation Tabs */}
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '12px', borderTop: '1px solid var(--border-color)', paddingTop: '10px' }}>
          {[
            { id: 'DASHBOARD', label: 'Strategy Dashboard' },
            { id: 'CHART', label: 'EMA Chart Workspace' },
            { id: 'ALERTS', label: `Alert Centre${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
            { id: 'VALIDATION', label: 'Historical Validation' },
            { id: 'SETTINGS', label: 'Alert Configuration' }
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              style={{
                padding: '6px 12px',
                borderRadius: '6px',
                border: `1px solid ${tab === t.id ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                background: tab === t.id ? 'rgba(32, 201, 166, 0.16)' : 'var(--bg-secondary)',
                color: tab === t.id ? 'var(--accent-cyan)' : 'var(--text-main)',
                fontWeight: 700,
                fontSize: '12px',
                cursor: 'pointer'
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: STRATEGY DASHBOARD */}
      {tab === 'DASHBOARD' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {statusError && (
            <div className="panel" style={{ padding: '12px', borderColor: 'var(--accent-red)', color: 'var(--accent-red)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '12px' }}>
              <span>Failed to load EMA observer feeds: {statusError}</span>
              <button type="button" className="btn" onClick={loadStatus} style={{ fontSize: '11px' }}>Retry</button>
            </div>
          )}
          {statusLoading && cards.length === 0 ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
              {[1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: '190px', borderRadius: '4px' }} />)}
            </div>
          ) : null}
          {cards.length > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '8px 12px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
              <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)' }}>
                Dashboard Timeframe View (Independent per TF):
              </span>
              <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                {(cfg?.timeframes || ALL_TIMEFRAMES).map((tf) => {
                  const activeTf = (dashboardTf && cfg?.timeframes?.includes(dashboardTf)) ? dashboardTf : (cfg?.timeframes?.[0] || '5m');
                  const isSel = tf === activeTf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setDashboardTf(tf)}
                      style={{
                        padding: '3px 9px',
                        borderRadius: '3px',
                        border: `1px solid ${isSel ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                        background: isSel ? 'rgba(32, 201, 166, 0.16)' : 'var(--bg-card)',
                        color: isSel ? 'var(--accent-cyan)' : 'var(--text-muted)',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      {tf}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '10px' }}>
            {cards.map((card) => {
              const activeDashTf = (dashboardTf && cfg?.timeframes?.includes(dashboardTf)) ? dashboardTf : card.primaryTimeframe;
              const snap = card.byTimeframe?.[activeDashTf] || card.primary;
              if (!snap) return null;
              const prec = getSymbolSpec(card.symbol)?.pricePrecision ?? 2;
              const fStyle = feedBadgeStyle(snap.feedHealth?.status);
              const mag = snap.ema200?.distance;
              const rel = snap.emaRelationship;

              return (
                <div key={card.symbol} className="panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-main)' }}>{card.symbol} <span className="mono" style={{ fontSize: '11px', color: 'var(--accent-gold)' }}>({activeDashTf})</span></div>
                      <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Monitoring: {(cfg?.timeframes || []).join(' · ')}</div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="mono" style={{ fontSize: '15px', fontWeight: 600, fontFamily: 'var(--font-mono)', color: 'var(--text-main)' }}>
                        {Number.isFinite(snap.livePrice) ? snap.livePrice.toFixed(prec) : '--'}
                      </div>
                      <span style={{ fontSize: '10px', fontWeight: 600, padding: '2px 6px', borderRadius: '4px', background: fStyle.bg, color: fStyle.color, border: `1px solid ${fStyle.border}` }}>
                        {snap.feedHealth?.status || 'UNKNOWN'}
                      </span>
                    </div>
                  </div>

                  {/* Red 10 EMA & White 200 EMA MAGNETIC LINE */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', background: 'var(--bg-secondary)', padding: '8px', borderRadius: '6px', border: '1px solid var(--border-color)', fontFamily: 'var(--font-mono)' }}>
                    <div>
                      <div style={{ fontSize: '10px', color: '#ef4444', fontWeight: 700 }}>10 EMA (Red)</div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#ef4444' }}>
                        {snap.ema10?.available ? snap.ema10.value.toFixed(prec) : `Warm (${snap.ema10?.barsCount || 0}/10)`}
                      </div>
                      {Number.isFinite(snap.ema10?.distPct) && (
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {snap.ema10.distAbs?.toFixed(prec)} ({snap.ema10.distPct >= 0 ? '+' : ''}{snap.ema10.distPct}%)
                        </div>
                      )}
                    </div>
                    <div>
                      <div style={{ fontSize: '10px', color: 'var(--ema200-text)', fontWeight: 700 }}>MAGNETIC LINE (200)</div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--ema200-text)' }}>
                        {snap.ema200?.available ? snap.ema200.value.toFixed(prec) : `Warm (${snap.ema200?.barsCount || 0}/200)`}
                      </div>
                      {mag ? (
                        <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                          {mag.absDistance.toFixed(prec)} ({mag.pctDistance >= 0 ? '+' : ''}{mag.pctDistance}%) · {mag.movementDirection === 'TOWARDS_MAGNETIC_LINE' ? 'Towards' : (mag.movementDirection === 'AWAY_FROM_MAGNETIC_LINE' ? 'Away' : 'Flat')}
                        </div>
                      ) : (
                        <div style={{ fontSize: '10px', color: 'var(--accent-amber)' }}>Insufficient history</div>
                      )}
                    </div>
                  </div>

                  {/* 10 EMA vs 200 EMA Magnetic Line Relationship */}
                  {rel?.available && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', padding: '4px 8px', background: 'var(--bg-secondary)', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
                      <span style={{ color: rel.alignment === 'BULLISH_STACK' ? 'var(--accent-green)' : (rel.alignment === 'BEARISH_STACK' ? 'var(--accent-red)' : 'var(--accent-gold)'), fontWeight: 600 }}>
                        {rel.alignment === 'CONVERGING_AT_MAGNETIC' ? '10 & 200 Converging' : (rel.alignment === 'BULLISH_STACK' ? '10 EMA > 200 Magnetic' : '10 EMA < 200 Magnetic')}
                      </span>
                      <span className="mono" style={{ color: 'var(--text-muted)' }}>
                        Spread {rel.spreadPct >= 0 ? '+' : ''}{rel.spreadPct}% ({rel.trendSpreadDirection})
                      </span>
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', gap: '6px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Status: <strong style={{ color: 'var(--text-main)' }}>{snap.proximityStatus?.replaceAll('_', ' ')}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '3px 9px', fontSize: '11px' }}
                      onClick={() => { setChartSymbol(card.symbol); setChartTf(activeDashTf); setTab('CHART'); }}
                    >
                      Open Chart
                    </button>
                  </div>

                  {/* Market Regime Indicator + Composite Explanation */}
                  {snap.marketRegime && (() => {
                    const rStyle = regimeBadgeStyle(snap.marketRegime.currentRegime || snap.marketRegime.regime);
                    const regName = snap.marketRegime.currentRegime || snap.marketRegime.regime;
                    return (
                      <div style={{ padding: '6px 8px', borderRadius: '5px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', fontSize: '10px', display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ fontWeight: 700, padding: '1px 6px', borderRadius: '4px', background: rStyle.bg, color: rStyle.color, border: `1px solid ${rStyle.border}` }}>
                            REGIME: {regName}
                          </span>
                          <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                            Evidence: {snap.marketRegime.evidenceScore}/100 · {snap.interactionState?.ema10?.lifecycleState || 'REARMED'}
                          </span>
                        </div>
                        {Array.isArray(snap.marketRegime.contributingConditions) && snap.marketRegime.contributingConditions.length > 0 && (
                          <div style={{ color: 'var(--text-muted)' }}>
                            {snap.marketRegime.contributingConditions[0]}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {snap.latestEvent && (
                    <div
                      onClick={() => { handleSelectAlertDetail(snap.latestEvent); setTab('ALERTS'); }}
                      style={{ fontSize: '11px', padding: '6px 8px', borderRadius: '4px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', cursor: 'pointer' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '6px' }}>
                        <strong style={{ color: 'var(--text-main)' }}>{snap.latestEvent.eventType.replaceAll('_', ' ')}</strong>
                        <span style={{ fontSize: '9px', color: stateBadgeStyle(snap.latestEvent.state).color }}>{snap.latestEvent.state}</span>
                      </div>
                      <div style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {snap.latestEvent.timeframe} · {snap.latestEvent.candleStatus} · {new Date(snap.latestEvent.eventTimestamp).toLocaleTimeString()}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Recent Alerts Preview */}
          <div className="panel" style={{ padding: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <strong style={{ fontSize: '13px', color: 'var(--text-main)' }}>Recent EMA &amp; Magnetic Line Observations</strong>
              <button type="button" className="btn" style={{ padding: '3px 9px', fontSize: '11px' }} onClick={() => setTab('ALERTS')}>
                View All Alerts
              </button>
            </div>
            {alertsAuthRequired ? (
              <div style={{ fontSize: '12px', color: 'var(--accent-gold)', padding: '12px 0' }}>
                Guest preview active: Sign in or unlock your session to view live personal alert delivery logs.
              </div>
            ) : alertsList.length === 0 ? (
              <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '12px 0' }}>
                No alerts recorded yet for active instruments/timeframes. Monitoring continuously in real time.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {alertsList.slice(0, 8).map((evt) => {
                  const st = stateBadgeStyle(evt.state);
                  return (
                    <div
                      key={evt.id}
                      onClick={() => { handleSelectAlertDetail(evt); setTab('ALERTS'); }}
                      style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', cursor: 'pointer', fontSize: '11px' }}
                    >
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--text-main)' }}>{evt.symbol}</strong>
                        <span style={{ color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>{evt.timeframe}</span>
                        <span>{evt.eventType.replaceAll('_', ' ')}</span>
                        <span style={{ color: 'var(--text-muted)' }}>({evt.candleBehaviour?.primaryPattern || evt.candleStatus})</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '4px', background: st.bg, color: st.color, border: `1px solid ${st.border}`, fontWeight: 700 }}>{evt.state}</span>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{new Date(evt.eventTimestamp).toLocaleTimeString()}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CHART WORKSPACE */}
      {tab === 'CHART' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="panel" style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                aria-label="Observer chart instrument"
                value={chartSymbol}
                onChange={(e) => setChartSymbol(e.target.value)}
                style={{ padding: '5px 10px', fontSize: '12px', fontWeight: 700, background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
              >
                {instrumentChoices.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <div style={{ display: 'flex', gap: '3px', flexWrap: 'wrap' }}>
                {ALL_TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    onClick={() => setChartTf(tf)}
                    style={{
                      padding: '4px 8px',
                      borderRadius: '3px',
                      border: '1px solid var(--border-color)',
                      fontSize: '11px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: chartTf === tf ? 'var(--accent-cyan)' : 'var(--bg-card)',
                      color: chartTf === tf ? 'var(--on-accent)' : 'var(--text-muted)'
                    }}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Click any marker dot on chart to inspect full candle &amp; EMA details.
            </div>
          </div>

          {chartBundle?.snapshot?.marketRegime && (() => {
            const r = chartBundle.snapshot.marketRegime;
            const rName = r.currentRegime || r.regime;
            const rs = regimeBadgeStyle(rName);
            return (
              <div className="panel" style={{ padding: '8px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', fontSize: '11px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 800, padding: '2px 8px', borderRadius: '4px', background: rs.bg, color: rs.color, border: `1px solid ${rs.border}` }}>
                    MARKET REGIME: {rName}
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}>Rule Evidence: <strong style={{ color: 'var(--text-main)' }}>{r.evidenceScore}/100</strong></span>
                  <span style={{ color: 'var(--text-muted)' }}>10 EMA Interaction: <strong>{chartBundle.snapshot.interactionState?.ema10?.lifecycleState || 'REARMED'}</strong></span>
                </div>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
                  {(r.contributingConditions || []).join(' · ') || 'Rule-based composite regime active'}
                </div>
              </div>
            );
          })()}

          {chartError && (
            <div className="mb-3 rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {chartError}
            </div>
          )}
          <div style={{ height: '500px', minHeight: '420px' }}>
            <EmaObserverChart
              symbol={chartSymbol}
              timeframe={chartTf}
              candles={chartBundle?.candles || []}
              ema10Series={chartBundle?.ema10Series || []}
              ema200Series={chartBundle?.ema200Series || []}
              markers={chartBundle?.markers || []}
              snapshot={chartBundle?.snapshot || null}
              ema200WarmingUp={Boolean(chartBundle?.snapshot?.ema200?.warmingUp)}
              barsCount={chartBundle?.candles?.length || 0}
              selectedMarkerId={selectedEvent?.id}
              onSelectMarker={handleSelectAlertDetail}
            />
          </div>

          {selectedEvent && (
            <AlertDetailCard event={selectedEvent} onClose={() => setSelectedEvent(null)} />
          )}
        </div>
      )}

      {/* TAB 3: ALERT CENTRE & DETAIL PANEL */}
      {tab === 'ALERTS' && (
        <div style={{ display: 'grid', gridTemplateColumns: selectedEvent ? 'repeat(auto-fit, minmax(320px, 1fr))' : '1fr', gap: '12px' }}>
          <div className="panel" style={{ padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <strong style={{ fontSize: '14px', color: 'var(--text-main)' }}>Observation Alert Centre</strong>
              <button type="button" className="btn" style={{ padding: '4px 10px', fontSize: '11px' }} onClick={handleMarkAllRead}>
                Mark All Read ({unreadCount})
              </button>
            </div>

            {/* Category & State Filter Pills */}
            <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
              {[
                { label: 'All Alerts', cat: 'ALL', st: 'ALL' },
                { label: '10 EMA Alerts', cat: '10EMA', st: 'ALL' },
                { label: 'Magnetic Line Alerts', cat: 'MAGNETIC_LINE', st: 'ALL' },
                { label: 'Candle Behaviour', cat: 'CANDLE', st: 'ALL' },
                { label: 'Confirmed', cat: 'ALL', st: 'CONFIRMED' },
                { label: 'Forming', cat: 'ALL', st: 'FORMING' },
                { label: 'Failed / Invalidated', cat: 'ALL', st: 'FAILED_OR_INVALIDATED' }
              ].map((f) => {
                const active = alertCategory === f.cat && alertStateFilter === f.st;
                return (
                  <button
                    key={f.label}
                    type="button"
                    onClick={() => { setAlertCategory(f.cat); setAlertStateFilter(f.st); }}
                    style={{
                      padding: '4px 9px',
                      borderRadius: '5px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: `1px solid ${active ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                      background: active ? 'rgba(32,201,166,0.16)' : 'var(--bg-secondary)',
                      color: active ? 'var(--accent-cyan)' : 'var(--text-muted)'
                    }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Secondary filters: Delivery Status, EMA Type, Regime, Instrument, Timeframe, Date */}
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <select value={alertDeliveryFilter} onChange={(e) => setAlertDeliveryFilter(e.target.value)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL">All Delivery States</option>
                <option value="DELIVERED">Delivered Alerts</option>
                <option value="SUPPRESSED">Suppressed (Filtered)</option>
                <option value="DUPLICATE">Duplicate Prevented</option>
                <option value="EXPIRED">Expired</option>
              </select>
              <select value={alertEmaFilter} onChange={(e) => setAlertEmaFilter(e.target.value)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL">Both EMAs</option>
                <option value="10EMA">10 EMA Only</option>
                <option value="MAGNETIC_LINE">200 MAGNETIC LINE</option>
              </select>
              <select value={alertRegimeFilter} onChange={(e) => setAlertRegimeFilter(e.target.value)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL">All Regimes</option>
                <option value="SIDEWAYS">SIDEWAYS</option>
                <option value="TRANSITIONING">TRANSITIONING</option>
                <option value="DIRECTIONAL">DIRECTIONAL</option>
              </select>
              <select value={alertSymbolFilter} onChange={(e) => setAlertSymbolFilter(e.target.value)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL">All Instruments</option>
                {instrumentChoices.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={alertTfFilter} onChange={(e) => setAlertTfFilter(e.target.value)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL">All Timeframes</option>
                {ALL_TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
              </select>
              <select value={alertDateFilter} onChange={(e) => setAlertDateFilter(e.target.value)} style={{ padding: '4px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="ALL">All Dates</option>
                <option value="TODAY">Today (UTC)</option>
                <option value="24H">Last 24 Hours</option>
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '540px', overflowY: 'auto' }}>
              {alertsAuthRequired ? (
                <div style={{ fontSize: '12px', color: 'var(--accent-gold)', padding: '14px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                  Authentication Required: Sign in or unlock your session to inspect the full Alert Centre history, suppression reasons, and delivery logs.
                </div>
              ) : alertsError ? (
                <div style={{ fontSize: '12px', color: 'var(--accent-red)', padding: '14px 0' }}>
                  Failed to load observation alerts: {alertsError}
                </div>
              ) : alertsList.length === 0 ? (
                <div style={{ fontSize: '12px', color: 'var(--text-muted)', padding: '14px 0' }}>
                  No observation events match the selected filters.
                </div>
              ) : alertsList.map((evt) => {
                const st = stateBadgeStyle(evt.state);
                const selected = selectedEvent?.id === evt.id;
                return (
                  <div
                    key={evt.id}
                    onClick={() => handleSelectAlertDetail(evt)}
                    style={{
                      padding: '9px 11px',
                      borderRadius: '6px',
                      cursor: 'pointer',
                      background: selected ? 'rgba(32, 201, 166, 0.08)' : 'var(--bg-secondary)',
                      border: `1px solid ${selected ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '4px'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '12px', flexWrap: 'wrap' }}>
                        <strong style={{ color: 'var(--text-main)' }}>{evt.symbol}</strong>
                        <span style={{ color: 'var(--accent-gold)', fontFamily: 'var(--font-mono)' }}>{evt.timeframe}</span>
                        <strong style={{ color: 'var(--text-main)' }}>{evt.eventType.replaceAll('_', ' ')}</strong>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '4px', background: st.bg, color: st.color, border: `1px solid ${st.border}`, fontWeight: 700 }}>
                          {evt.state}
                        </span>
                        {evt.deliveryState && evt.deliveryState !== 'DELIVERED' && (
                          <span style={{ fontSize: '9px', padding: '1px 6px', borderRadius: '4px', background: 'rgba(245,158,11,0.16)', color: '#fbbf24', border: '1px solid #f59e0b', fontWeight: 700 }}>
                            {evt.deliveryState}
                          </span>
                        )}
                        <span style={{ fontSize: '9px', color: regimeBadgeStyle(evt.marketRegime).color }}>{evt.marketRegime || 'DIRECTIONAL'}</span>
                        <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{evt.candleStatus}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {evt.confirmationDetails}
                    </div>
                    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '10px', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                      <span>Price: {evt.currentPrice}</span>
                      <span style={{ color: '#ef4444' }}>10 EMA: {evt.ema10 ?? '--'}</span>
                      <span style={{ color: 'var(--ema200-text)' }}>MAGNETIC: {evt.ema200 ?? 'Warming'}</span>
                      <span>{new Date(evt.eventTimestamp).toLocaleString()}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {selectedEvent && (
            <AlertDetailCard event={selectedEvent} onClose={() => setSelectedEvent(null)} />
          )}
        </div>
      )}

          {/* TAB 4: HISTORICAL VALIDATION (WALK-FORWARD FILTER & REGIME REPLAY) */}
      {tab === 'VALIDATION' && (
        <div className="panel" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <strong style={{ fontSize: '15px', color: 'var(--text-main)' }}>Historical Regime &amp; Smart Filter Validation (Walk-Forward)</strong>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Zero look-ahead bar-by-bar replay comparing unfiltered detections vs. filtered alerts and sideways stability. No win-rate or profit claims are generated.
              </div>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <select value={valSymbol} onChange={(e) => setValSymbol(e.target.value)} style={{ padding: '5px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                {instrumentChoices.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={valTf} onChange={(e) => setValTf(e.target.value)} style={{ padding: '5px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                {ALL_TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                disabled={valRunning}
                onClick={async () => {
                  setValRunning(true);
                  try {
                    let res = authenticated
                      ? await fetch('/api/ema-observer/validate', {
                          method: 'POST',
                          credentials: 'include',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ symbol: valSymbol, timeframe: valTf, configPatch: cfg || {} })
                        })
                      : await fetch(`/api/ema-observer/validate?symbol=${encodeURIComponent(valSymbol)}&timeframe=${encodeURIComponent(valTf)}`, { credentials: 'include' });
                    if (res.status === 401) {
                      res = await fetch(`/api/ema-observer/validate?symbol=${encodeURIComponent(valSymbol)}&timeframe=${encodeURIComponent(valTf)}`, { credentials: 'include' });
                    }
                    const json = await res.json();
                    if (json.data) setValResult(json.data);
                    else if (!res.ok) onNotice?.(json.error?.message || 'Validation request failed', 'error');
                  } catch (err) {
                    onNotice?.(err.message || 'Validation failed', 'error');
                  } finally {
                    setValRunning(false);
                  }
                }}
              >
                {valRunning ? 'Replaying...' : 'Run Walk-Forward Replay'}
              </button>
            </div>
          </div>

          {valResult && !valResult.insufficientData && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '8px', fontFamily: 'var(--font-mono)' }}>
                {[
                  ['Bars Evaluated', `${valResult.barsEvaluated} (${valResult.outOfSampleBars} OOS)`],
                  ['Sideways Regime %', `${valResult.regimes.sidewaysPct}% (${valResult.regimes.sidewaysBars} bars)`],
                  ['Directional Regime %', `${valResult.regimes.directionalPct}% (${valResult.regimes.directionalBars} bars)`],
                  ['Avg Sideways Duration', `${valResult.regimes.averageSidewaysDurationBars} bars`],
                  ['Raw Alerts (Unfiltered)', valResult.filtering.alertsBeforeFiltering],
                  ['Delivered After Filter', `${valResult.filtering.alertsAfterFiltering} (-${valResult.filtering.noiseReductionPct}%)`],
                  ['Sideways Noise Filtered', valResult.filtering.suppressedSidewaysCount],
                  ['Duplicates Prevented', valResult.filtering.duplicatesPrevented],
                  ['Significant Retained', valResult.filtering.importantEventsRetained],
                  ['Magnetic Line Retained', valResult.filtering.magneticEventsRetained],
                  ['Regime Transitions', valResult.regimes.transitionsCount],
                  ['Regime Stability', `${valResult.regimes.regimeStabilityPct}%`]
                ].map(([label, value]) => (
                  <div key={label} style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
                    <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{label}</div>
                    <strong style={{ fontSize: '13px', color: 'var(--text-main)' }}>{value}</strong>
                  </div>
                ))}
              </div>
              <div style={{ fontSize: '11px', color: 'var(--accent-gold)' }}>
                {valResult.disclaimer}
              </div>
            </div>
          )}
          {valResult?.insufficientData && (
            <div style={{ fontSize: '12px', color: '#fbbf24' }}>
              Insufficient historical bars ({valResult.barsEvaluated}) for walk-forward validation on {valSymbol} ({valTf}).
            </div>
          )}
        </div>
      )}

      {/* TAB 5: ALERT CONFIGURATION */}
      {tab === 'SETTINGS' && cfg && (
        <div className="panel" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <strong style={{ fontSize: '15px', color: 'var(--text-main)' }}>Observation &amp; Alert Configuration</strong>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Pick a preset or fine-tune instruments, timeframes, and alert rules.
              </div>
            </div>
            <button type="button" className="btn btn-primary" disabled={savingConfig} onClick={handleSaveConfig}>
              {savingConfig ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
            <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-muted)' }}>Quick Sensitivity Preset:</span>
            {Object.entries(EMA_SENSITIVITY_PRESETS).map(([presetKey, preset]) => (
              <button
                key={presetKey}
                type="button"
                className="btn"
                style={{ fontSize: '11px', padding: '4px 10px' }}
                onClick={() => {
                  const { label: _lbl, ...patch } = preset;
                  setConfigDraft((prev) => ({ ...(prev || cfg), ...patch }));
                  onNotice?.(`Applied ${presetKey.toLowerCase()} preset (click Save Configuration to persist)`, 'info');
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Instruments & Independent Timeframes */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '12px' }}>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '8px' }}>Monitored Instruments</div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
                {instrumentChoices.map((sym) => {
                  const selected = cfg.instruments.includes(sym);
                  return (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => {
                        const next = selected ? cfg.instruments.filter((x) => x !== sym) : [...cfg.instruments, sym];
                        if (next.length > 0) setConfigDraft({ ...cfg, instruments: next });
                      }}
                      style={{
                        padding: '4px 8px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: `1px solid ${selected ? 'var(--accent-cyan)' : 'var(--border-color)'}`,
                        background: selected ? 'rgba(32,201,166,0.16)' : 'var(--bg-card)',
                        color: selected ? 'var(--accent-cyan)' : 'var(--text-muted)'
                      }}
                    >
                      {sym}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  value={newInstrumentInput}
                  onChange={(e) => setNewInstrumentInput(e.target.value.toUpperCase())}
                  placeholder="Add symbol (e.g. SOLUSDT)"
                  style={{ flex: 1, padding: '5px 8px', fontSize: '11px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px' }}
                />
                <button
                  type="button"
                  className="btn"
                  style={{ fontSize: '11px', padding: '5px 10px' }}
                  onClick={() => {
                    const clean = newInstrumentInput.trim().toUpperCase().replace(/[/_-]/g, '');
                    if (!clean) return;
                    if (!cfg.instruments.includes(clean)) {
                      setConfigDraft({ ...cfg, instruments: [...cfg.instruments, clean] });
                    }
                    setNewInstrumentInput('');
                  }}
                >
                  + Add
                </button>
              </div>
            </div>

            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--text-main)', marginBottom: '8px' }}>
                Independent Timeframes (Only Selected TFs Notify)
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                {ALL_TIMEFRAMES.map((tf) => {
                  const selected = cfg.timeframes.includes(tf);
                  return (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => {
                        const next = selected ? cfg.timeframes.filter((x) => x !== tf) : [...cfg.timeframes, tf];
                        if (next.length > 0) setConfigDraft({ ...cfg, timeframes: next });
                      }}
                      style={{
                        padding: '5px 10px',
                        borderRadius: '4px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                        border: `1px solid ${selected ? 'var(--accent-gold)' : 'var(--border-color)'}`,
                        background: selected ? 'rgba(214,180,106,0.18)' : 'var(--bg-card)',
                        color: selected ? 'var(--accent-gold)' : 'var(--text-muted)'
                      }}
                    >
                      {tf}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '11px' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={cfg.enableFormingAlerts} onChange={(e) => setConfigDraft({ ...cfg, enableFormingAlerts: e.target.checked })} />
                  Live Forming-Candle Alerts (Provisional)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={cfg.enableClosedAlerts} onChange={(e) => setConfigDraft({ ...cfg, enableClosedAlerts: e.target.checked })} />
                  Closed-Candle Confirmed Alerts
                </label>
              </div>
            </div>
          </div>

          {/* Orientation Controls & Event Type Toggles */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '12px' }}>
            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: '#ef4444' }}>10 EMA Alerts (Red)</div>
              {[
                ['enable10EmaProximity', '10 EMA Proximity'],
                ['enable10EmaTouch', '10 EMA Touch'],
                ['enable10EmaBullishRejection', '10 EMA Bullish Rejection'],
                ['enable10EmaBearishRejection', '10 EMA Bearish Rejection'],
                ['enable10EmaCrossover', '10 EMA Crossover'],
                ['enable10EmaSustainedBreakout', '10 EMA Sustained Breakout'],
                ['enable10EmaFailedBreakout', '10 EMA Failed Breakout / Rejection']
              ].map(([k, lbl]) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={Boolean(cfg[k])} onChange={(e) => setConfigDraft({ ...cfg, [k]: e.target.checked })} />
                  {lbl}
                </label>
              ))}
            </div>

            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ema200-text)' }}>200 EMA MAGNETIC LINE Alerts</div>
              {[
                ['enableMagneticProximity', 'Magnetic Line Proximity'],
                ['enableMagneticTouch', 'Magnetic Line Touch'],
                ['enableMagneticBullishRejection', 'Magnetic Line Bullish Rejection'],
                ['enableMagneticBearishRejection', 'Magnetic Line Bearish Rejection'],
                ['enableMagneticCrossover', 'Magnetic Line Crossover'],
                ['enableMagneticMovingTowards', 'Moving Towards Magnetic Line'],
                ['enableMagneticMovingAway', 'Moving Away from Magnetic Line']
              ].map(([k, lbl]) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={Boolean(cfg[k])} onChange={(e) => setConfigDraft({ ...cfg, [k]: e.target.checked })} />
                  {lbl}
                </label>
              ))}
            </div>

            <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent-gold)' }}>Candle, Lifecycle &amp; View Filters</div>
              {[
                ['enableCandlePatterns', 'Candle Pattern Observations'],
                ['enableFollowThrough', 'Follow-Through Confirmation Alerts'],
                ['enableFailedRejection', 'Failed Rejection / Invalidation Alerts'],
                ['showBullishObservations', 'Include Bullish-Side Observations'],
                ['showBearishObservations', 'Include Bearish-Side Observations'],
                ['showMagneticLineObservations', 'Include 200 EMA Magnetic Observations'],
                ['requireFollowThrough', 'Require Follow-Through Before Confirming Rejections']
              ].map(([k, lbl]) => (
                <label key={k} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={Boolean(cfg[k])} onChange={(e) => setConfigDraft({ ...cfg, [k]: e.target.checked })} />
                  {lbl}
                </label>
              ))}
            </div>
          </div>

          {/* Thresholds + Protected Defaults + Notification Delivery */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
            {[
              ['proximityPct', 'Proximity Threshold (%)', 'Distance within which approaching alerts fire', '0.01'],
              ['touchTolerancePct', 'Touch Tolerance (%)', 'Buffer around EMA line considered an active touch', '0.01'],
              ['sustainedConfirmBars', 'Sustained Confirm Candles', 'Closed candles beyond 10 EMA required (>= 2)', '1'],
              ['rejectionWickRatio', 'Min Rejection Wick / Body', 'Lower/upper wick vs body ratio for rejection', '0.1'],
              ['magneticLookbackBars', 'Magnetic Lookback Bars', 'Bars measured for towards / away distance delta', '1'],
              ['cooldownSeconds', 'Alert Cooldown (Seconds)', 'Minimum seconds before repeating same event state', '5']
            ].map(([k, lbl, hint, step]) => (
              <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '11px' }}>
                <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>{lbl}</span>
                <input
                  type="number"
                  step={step}
                  value={cfg[k]}
                  onChange={(e) => setConfigDraft({ ...cfg, [k]: Number(e.target.value) })}
                  style={{ padding: '5px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }}
                />
                <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{hint}</span>
              </label>
            ))}
          </div>

          {/* Expandable Advanced Sideways Detection, Cooldowns & Rearming Controls */}
          <details style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
            <summary style={{ cursor: 'pointer', fontSize: '12px', fontWeight: 700, color: 'var(--accent-gold)' }}>
              Advanced Sideways Market Detection, Interaction Rearming &amp; Multi-Axis Candle Cooldowns
            </summary>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px', marginTop: '10px' }}>
              {[
                ['emaFlattenWindow', '10 EMA Flattening Window', 'Bars over which 10 EMA slope is normalized', '1'],
                ['emaSlopeAtrThreshold', 'Slope Flatness (ATR Norm)', 'Max ATR-normalized slope considered flat', '0.01'],
                ['repeatedCrossingThreshold', 'Repeated Crossing Threshold', 'Min 10 EMA crossings inside lookback window', '1'],
                ['consolidationLookback', 'Consolidation Lookback Bars', 'Recent bar window checked for tight compression', '1'],
                ['rangeCompressionThreshold', 'Range Compression (x ATR)', 'Max box high-low range relative to ATR', '0.1'],
                ['atrPeriod', 'ATR Period', 'Volatility calculation lookback period', '1'],
                ['atrContractionThreshold', 'ATR Contraction Ratio', 'Current ATR / baseline ATR contraction cutoff', '0.02'],
                ['regimeConfirmCandles', 'Sideways Enter Confirm Bars', 'Closed bars to confirm SIDEWAYS entry (hysteresis)', '1'],
                ['regimeExitConfirmCandles', 'Sideways Exit Confirm Bars', 'Closed bars to confirm leaving SIDEWAYS', '1'],
                ['minSidewaysRejectionStrength', 'Sideways Strong Rej Min Score', 'Min 0-100 rejection score kept during SIDEWAYS', '1'],
                ['rearmDistancePct', 'Interaction Rearm Distance (%)', 'Price distance required to unlock fresh retest', '0.05'],
                ['rearmMinCandles', 'Interaction Rearm Min Bars', 'Closed candles outside zone before rearming', '1'],
                ['cooldownCandles10Ema', '10 EMA Base Cooldown (Bars)', 'Default candle cooldown for normal 10 EMA events', '1'],
                ['cooldownCandlesSideways10Ema', '10 EMA Sideways Cooldown (Bars)', 'Candle cooldown for 10 EMA noise in SIDEWAYS', '1'],
                ['cooldownCandlesMagnetic', 'Magnetic Line Cooldown (Bars)', 'Independent candle cooldown for 200 EMA line', '1']
              ].map(([k, lbl, hint, step]) => (
                <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '11px' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>{lbl}</span>
                  <input
                    type="number"
                    step={step}
                    value={cfg[k] ?? ''}
                    onChange={(e) => setConfigDraft({ ...cfg, [k]: Number(e.target.value) })}
                    style={{ padding: '5px 8px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }}
                  />
                  <span style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{hint}</span>
                </label>
              ))}
            </div>
            <div style={{ marginTop: '10px', display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '12px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.enableFreshRetest !== false} onChange={(e) => setConfigDraft({ ...cfg, enableFreshRetest: e.target.checked })} />
                Fresh Retest After Zone Exit
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.enableRegimeChangeAlerts !== false} onChange={(e) => setConfigDraft({ ...cfg, enableRegimeChangeAlerts: e.target.checked })} />
                Notify on Regime Transitions
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={Boolean(cfg.reduceMagneticProxTouchInSideways)} onChange={(e) => setConfigDraft({ ...cfg, reduceMagneticProxTouchInSideways: e.target.checked })} />
                Optional: Reduce Magnetic Line Proximity/Touch During Sideways
              </label>
            </div>
          </details>

          {/* Notification Delivery & Protected Period Lock */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', padding: '10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap', fontSize: '12px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.channels?.inApp} onChange={(e) => setConfigDraft({ ...cfg, channels: { ...cfg.channels, inApp: e.target.checked } })} />
                In-App Notifications
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}>
                <input type="checkbox" checked={cfg.channels?.sound} onChange={(e) => setConfigDraft({ ...cfg, channels: { ...cfg.channels, sound: e.target.checked } })} />
                Audio Alert Chime
              </label>
              <button type="button" className="btn" style={{ padding: '3px 9px', fontSize: '11px' }} onClick={requestBrowserNotify}>
                {cfg.channels?.browser ? 'Browser Push Enabled' : 'Enable Browser Notifications'}
              </button>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'var(--text-muted)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={cfg.allowPeriodCustomization}
                onChange={(e) => setConfigDraft({
                  ...cfg,
                  allowPeriodCustomization: e.target.checked,
                  ...(e.target.checked ? {} : { ema10Period: 10, ema200Period: 200 })
                })}
              />
              Unlock Protected Default Periods (10 / 200)
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

function AlertDetailCard({ event, onClose }) {
  if (!event) return null;
  const st = stateBadgeStyle(event.state);
  const cb = event.candleBehaviour;

  return (
    <div className="panel" style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px', alignSelf: 'start' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
        <div>
          <div style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 700 }}>
            ALERT DETAIL · SHUBHAM GADEKAR
          </div>
          <strong style={{ fontSize: '15px', color: 'var(--text-main)' }}>
            {event.symbol} ({event.timeframe}) · {event.eventType.replaceAll('_', ' ')}
          </strong>
        </div>
        {onClose && (
          <button type="button" className="btn" style={{ padding: '3px 8px', fontSize: '11px' }} onClick={onClose}>Close</button>
        )}
      </div>

      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '4px', background: st.bg, color: st.color, border: `1px solid ${st.border}`, fontWeight: 700 }}>
          STATE: {event.state}
        </span>
        {event.deliveryState && (
          <span className="badge">DELIVERY: {event.deliveryState}</span>
        )}
        <span className="badge">REGIME: {event.marketRegime || 'DIRECTIONAL'}</span>
        <span className="badge">FILTER: {event.sidewaysFilterStatus || 'NORMAL'}</span>
        <span className="badge">{event.candleStatus} CANDLE</span>
        <span className="badge">FEED: {event.dataFeedStatus}</span>
      </div>
      {event.suppressionReason && (
        <div style={{ fontSize: '11px', padding: '6px 9px', borderRadius: '5px', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.35)', color: '#fbbf24' }}>
          Suppression Reason: <strong>{event.suppressionReason}</strong>
        </div>
      )}

      <div style={{ fontSize: '12px', color: 'var(--text-main)', padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '4px', border: '1px solid var(--border-color)' }}>
        {event.confirmationDetails}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '8px', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
        <div style={{ padding: '7px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>Market Price</div>
          <strong style={{ color: 'var(--text-main)' }}>{event.currentPrice}</strong>
        </div>
        <div style={{ padding: '7px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>
          <div style={{ color: '#ef4444', fontSize: '10px' }}>10 EMA &amp; Dist</div>
          <strong style={{ color: '#ef4444' }}>{event.ema10 ?? '--'}</strong>
          <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>{event.dist10Abs ?? '--'} ({event.dist10Pct ?? '--'}%)</div>
        </div>
        <div style={{ padding: '7px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>
          <div style={{ color: 'var(--ema200-text)', fontSize: '10px' }}>MAGNETIC LINE (200)</div>
          <strong style={{ color: 'var(--ema200-text)' }}>{event.ema200 ?? 'Warming up'}</strong>
          <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>{event.dist200Abs ?? '--'} ({event.dist200Pct ?? '--'}%)</div>
        </div>
        <div style={{ padding: '7px', background: 'var(--bg-secondary)', borderRadius: '5px' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: '10px' }}>Timestamps</div>
          <div>Evt: {new Date(event.eventTimestamp).toLocaleTimeString()}</div>
          <div>Open: {event.candleOpenTimestamp ? new Date(event.candleOpenTimestamp).toLocaleTimeString() : '--'}</div>
        </div>
      </div>

      {cb && (
        <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px', border: '1px solid var(--border-color)', fontSize: '11px' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '4px' }}>
            Candle Structure &amp; Behaviour ({cb.primaryPattern?.replaceAll('_', ' ')})
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '6px', fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>
            <span>Dir: <strong style={{ color: 'var(--text-main)' }}>{cb.direction}</strong></span>
            <span>Body/Range: <strong style={{ color: 'var(--text-main)' }}>{(cb.bodyToRangeRatio * 100).toFixed(0)}%</strong></span>
            <span>Wick/Body: <strong style={{ color: 'var(--text-main)' }}>{cb.wickToBodyRatio}x</strong></span>
            <span>Close Pos: <strong style={{ color: 'var(--text-main)' }}>{(cb.closingPosition * 100).toFixed(0)}%</strong></span>
            <span>Rej Strength: <strong style={{ color: 'var(--accent-gold)' }}>{cb.rejectionStrength}/100</strong></span>
            <span>Patterns: <strong style={{ color: 'var(--text-main)' }}>{(cb.patterns || []).join(', ') || 'NONE'}</strong></span>
          </div>
        </div>
      )}

      {Array.isArray(event.lifecycleHistory) && event.lifecycleHistory.length > 0 && (
        <div style={{ fontSize: '11px' }}>
          <div style={{ fontWeight: 700, color: 'var(--text-muted)', marginBottom: '4px' }}>Lifecycle Transitions</div>
          {event.lifecycleHistory.map((step, i) => (
            <div key={i} style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px', padding: '4px 0', borderBottom: '1px solid var(--border-color)', fontSize: '10px' }}>
              <span style={{ flex: '1 1 200px', minWidth: 0, wordBreak: 'break-word' }}><strong>{step.state}</strong> ({step.candleStatus}): {step.details}</span>
              <span style={{ color: 'var(--text-muted)', flexShrink: 0 }}>{new Date(step.timestamp).toLocaleTimeString()}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
