/**
 * Market, WebSocket, AutoTrader & Alert State Store
 * Fixes BUG-02 (Vite WS proxy URL + sinceSeq recovery), race-condition AbortController on symbol/TF switch,
 * timeframe-safe analysis updates, bar rollover on ticks, watchlist add/remove, and global error/alert toasts.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { TIMEFRAME_MS } from '@trading-platform/shared';

const DEFAULT_USER_PREFS = {
  preferredMarket: 'ALL',
  experienceLevel: 'BEGINNER',
  tradingStyle: 'INTRADAY',
  chartLayout: 'SIMPLE',
  executionPreference: 'MANUAL_ONLY',
  riskProfile: 'MODERATE',
  signalPreference: 'BOTH',
  accentColor: '#20C9A6',
  density: 'COMFORTABLE',
  bullColor: '#20C997',
  bearColor: '#F06464',
  showGrid: true,
  showVolume: true,
  sidebarCollapsed: false,
  favoriteSymbols: ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XAGUSD', 'EURUSD', 'GBPUSD'],
  recentSymbols: ['XAUUSD']
};

function loadInitialPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem('sid_algo_prefs_v1') || '{}');
    return { ...DEFAULT_USER_PREFS, ...raw };
  } catch {
    return DEFAULT_USER_PREFS;
  }
}

function loadInitialUrlMarket() {
  if (typeof window === 'undefined') return { symbol: null, tf: null };
  try {
    const sp = new URLSearchParams(window.location.search || '');
    const sym = sp.get('symbol')?.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '') || null;
    const tfRaw = sp.get('tf')?.trim();
    const tf = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'].includes(tfRaw) ? tfRaw : null;
    return { symbol: sym, tf };
  } catch {
    return { symbol: null, tf: null };
  }
}

export function useMarketStore() {
  const initialUrl = loadInitialUrlMarket();
  const [selectedSymbol, setSelectedSymbol] = useState(initialUrl.symbol || 'XAUUSD');
  const [selectedTimeframe, setSelectedTimeframe] = useState(initialUrl.tf || '5m');
  const [userPrefs, setUserPrefs] = useState(loadInitialPrefs);
  const [watchlist, setWatchlist] = useState([]);
  const [candles, setCandles] = useState([]);
  const [activeTick, setActiveTick] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [paperPortfolio, setPaperPortfolio] = useState(null);
  const [autoTraderStatus, setAutoTraderStatus] = useState(null);
  const [executionState, setExecutionState] = useState(null);
  const [authState, setAuthState] = useState({
    authRequired: true,
    authenticated: false,
    operatorUnlocked: false,
    user: null,
    sessionLoaded: false,
    guestExplore: typeof sessionStorage !== 'undefined' && sessionStorage.getItem('sid_guest_explore') === '1'
  });
  const [wsNonce, setWsNonce] = useState(0);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [lastEmaAlert, setLastEmaAlert] = useState(null);
  const [lastEmaSnapshot, setLastEmaSnapshot] = useState(null);
  const [dataHealth, setDataHealth] = useState(0);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [lastMessageTs, setLastMessageTs] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [theme, setTheme] = useState(() => localStorage.getItem('sid_algo_theme') || 'dark');
  const [chatMessages, setChatMessages] = useState([
    {
      sender: 'AI_OFFICER',
      text: 'Adversarial Risk Officer online. Live tool grounding and numeric verification pass active.'
    }
  ]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('sid_algo_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent-cyan', userPrefs.accentColor || '#20C9A6');
    document.documentElement.dataset.density = userPrefs.density || 'COMFORTABLE';
    try {
      localStorage.setItem('sid_algo_prefs_v1', JSON.stringify(userPrefs));
    } catch {}
  }, [userPrefs]);

  const updateUserPrefs = useCallback((patch) => {
    setUserPrefs((prev) => {
      const next = { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) };
      if (authState.user || authState.operatorUnlocked || !authState.authRequired) {
        fetch('/api/account/preferences', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next)
        }).catch(() => {});
      }
      return next;
    });
  }, [authState.user, authState.operatorUnlocked, authState.authRequired]);

  const selectInstrument = useCallback((sym) => {
    const clean = String(sym || '').toUpperCase().trim();
    if (!clean) return;
    setSelectedSymbol(clean);
    setUserPrefs((prev) => ({
      ...prev,
      recentSymbols: [clean, ...(prev.recentSymbols || []).filter((s) => s !== clean)].slice(0, 6)
    }));
  }, []);

  const toggleFavoriteSymbol = useCallback((sym) => {
    const clean = String(sym || '').toUpperCase().trim();
    if (!clean) return;
    setUserPrefs((prev) => {
      const favs = prev.favoriteSymbols || [];
      const next = favs.includes(clean) ? favs.filter((s) => s !== clean) : [...favs, clean];
      return { ...prev, favoriteSymbols: next };
    });
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);
  const [overlays, setOverlays] = useState({
    ema: true,
    bollinger: false,
    rsi: true,
    smc: true,
    orb: true,
    plan: true,
    sr: true,
    kronos: false,
    footprint: false
  });

  const selectedSymbolRef = useRef(selectedSymbol);
  const selectedTimeframeRef = useRef(selectedTimeframe);
  const lastSeqRef = useRef(0);
  const epochRef = useRef(null);
  const wasDisconnectedRef = useRef(false);
  const wsRef = useRef(null);

  useEffect(() => {
    selectedSymbolRef.current = selectedSymbol;
  }, [selectedSymbol]);

  useEffect(() => {
    selectedTimeframeRef.current = selectedTimeframe;
  }, [selectedTimeframe]);

  const pushToast = useCallback((text, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ id, text, type }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const refreshWatchlist = useCallback(async () => {
    try {
      const res = await fetch('/api/watchlist');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (json.data) setWatchlist(json.data);
    } catch (err) {
      console.warn('Failed to fetch watchlist:', err);
    }
  }, []);

  const addSymbol = useCallback(async (symbol) => {
    const clean = (symbol || '').toUpperCase().replace(/[/_-]/g, '').trim();
    if (!clean) return;
    try {
      const res = await fetch('/api/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: clean })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || `Failed to add ${clean}`);
      await refreshWatchlist();
      setSelectedSymbol(clean);
      pushToast(`Subscribed live stream for ${clean}`, 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  }, [refreshWatchlist, pushToast]);

  const removeSymbol = useCallback(async (symbol) => {
    const clean = (symbol || '').toUpperCase().trim();
    if (!clean) return;
    try {
      const res = await fetch(`/api/watchlist/${encodeURIComponent(clean)}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || `Failed to remove ${clean}`);
      await refreshWatchlist();
      if (selectedSymbolRef.current === clean && json.data?.length > 0) {
        setSelectedSymbol(json.data[0]);
      }
      pushToast(`Removed ${clean} from watchlist`, 'info');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  }, [refreshWatchlist, pushToast]);

  const loadCandles = useCallback(async (symbol, tf, signal = undefined) => {
    try {
      const res = await fetch(`/api/candles/${encodeURIComponent(symbol)}?timeframe=${tf}&limit=200`, { signal });
      if (!res.ok) throw new Error(`Candles HTTP ${res.status}`);
      const json = await res.json();
      if (json.data && symbol === selectedSymbolRef.current && tf === selectedTimeframeRef.current) {
        setCandles(json.data);
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      const p = typeof window !== 'undefined' ? window.location.pathname : '/';
      if (!['/', '/login', '/register', '/forgot-password', '/terms', '/privacy'].includes(p)) {
        pushToast(`Failed loading ${symbol} candles: ${err.message}`, 'error');
      }
    }
  }, [pushToast]);

  const loadAnalysis = useCallback(async (symbol, tf, refresh = false, signal = undefined) => {
    try {
      const res = await fetch(`/api/analysis/${encodeURIComponent(symbol)}?timeframe=${tf}${refresh ? '&refresh=1' : ''}`, { signal });
      if (!res.ok) throw new Error(`Analysis HTTP ${res.status}`);
      const json = await res.json();
      if (json.data && symbol === selectedSymbolRef.current && tf === selectedTimeframeRef.current) {
        setAnalysis(json.data);
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      const p = typeof window !== 'undefined' ? window.location.pathname : '/';
      if (!['/', '/login', '/register', '/forgot-password', '/terms', '/privacy'].includes(p)) {
        pushToast(`Analysis error for ${symbol}: ${err.message}`, 'error');
      }
    }
  }, [pushToast]);

  const checkHealth = useCallback(async (symbol, signal = undefined) => {
    try {
      const res = await fetch(`/api/data-health/${encodeURIComponent(symbol)}`, { signal });
      if (!res.ok) return;
      const json = await res.json();
      if (json.score !== undefined && symbol === selectedSymbolRef.current) setDataHealth(json.score);
    } catch {
      // Abort-safe
    }
  }, []);

  const refreshPortfolio = useCallback(async () => {
    try {
      const res = await fetch('/api/paper/portfolio', { credentials: 'include' });
      if (res.status === 401) {
        setAuthState({ authRequired: true, authenticated: false });
        return;
      }
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setPaperPortfolio(json.data);
    } catch (err) {
      console.warn('Failed to load paper portfolio:', err);
    }
  }, []);

  const refreshAuthSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session', { credentials: 'include' });
      if (!res.ok) return null;
      const json = await res.json();
      if (json.data) {
        const nextUser = json.data.user || null;
        if (nextUser?.preferences) {
          setUserPrefs((prev) => ({ ...prev, ...nextUser.preferences }));
        }
        const next = {
          authRequired: Boolean(json.data.authRequired),
          authenticated: Boolean(json.data.authenticated),
          operatorUnlocked: Boolean(json.data.operatorUnlocked),
          user: nextUser,
          sessionLoaded: true,
          guestExplore: typeof sessionStorage !== 'undefined' && sessionStorage.getItem('sid_guest_explore') === '1'
        };
        setAuthState(next);
        return next;
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const refreshAutoTrader = useCallback(async () => {
    try {
      const res = await fetch('/api/autotrader/status', { credentials: 'include' });
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setAutoTraderStatus(json.data);
    } catch {
      // Ignore transient error
    }
  }, []);

  const refreshExecutionState = useCallback(async () => {
    try {
      const res = await fetch('/api/execution/state', { credentials: 'include' });
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setExecutionState(json.data);
    } catch {
      // Ignore transient error
    }
  }, []);

  const registerUser = useCallback(async ({ email, name, password }) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, name, password })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Registration failed');
    try { sessionStorage.removeItem('sid_guest_explore'); } catch {}
    const u = json.data?.user || null;
    if (u?.preferences) setUserPrefs((prev) => ({ ...prev, ...u.preferences }));
    setAuthState((prev) => ({
      ...prev,
      authenticated: true,
      user: u,
      sessionLoaded: true,
      guestExplore: false
    }));
    setWsNonce((n) => n + 1);
    refreshPortfolio();
    refreshAutoTrader();
    refreshExecutionState();
    pushToast(`Welcome to SID ALGO, ${u?.name || 'Trader'}`, 'success');
    return json.data;
  }, [refreshPortfolio, refreshAutoTrader, refreshExecutionState, pushToast]);

  const loginUser = useCallback(async ({ email, password }) => {
    const res = await fetch('/api/auth/user-login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Login failed');
    try { sessionStorage.removeItem('sid_guest_explore'); } catch {}
    const u = json.data?.user || null;
    if (u?.preferences) setUserPrefs((prev) => ({ ...prev, ...u.preferences }));
    setAuthState((prev) => ({
      ...prev,
      authenticated: true,
      user: u,
      sessionLoaded: true,
      guestExplore: false
    }));
    setWsNonce((n) => n + 1);
    refreshPortfolio();
    refreshAutoTrader();
    refreshExecutionState();
    pushToast(`Signed in as ${u?.name || u?.email}`, 'success');
    return u;
  }, [refreshPortfolio, refreshAutoTrader, refreshExecutionState, pushToast]);

  const verifyEmail = useCallback(async (code) => {
    const res = await fetch('/api/auth/verify-email', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Verification failed');
    const u = json.data?.user || null;
    setAuthState((prev) => ({ ...prev, user: u }));
    pushToast('Email verified successfully', 'success');
    return u;
  }, [pushToast]);

  const resendVerification = useCallback(async () => {
    const res = await fetch('/api/auth/resend-verification', { method: 'POST', credentials: 'include' });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Could not reissue verification code');
    return json.data;
  }, []);

  const forgotPassword = useCallback(async (email) => {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Password recovery request failed');
    return json.data;
  }, []);

  const resetPassword = useCallback(async ({ email, token, newPassword }) => {
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, token, newPassword })
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || 'Password reset failed');
    const u = json.data?.user || null;
    setAuthState((prev) => ({ ...prev, authenticated: true, user: u, guestExplore: false }));
    pushToast('Password reset and session unlocked', 'success');
    return u;
  }, [pushToast]);

  const completeOnboarding = useCallback(async (payload = {}) => {
    updateUserPrefs(payload);
    if (payload.tradingStyle) {
      if (payload.tradingStyle === 'SCALPING') setSelectedTimeframe('1m');
      else if (payload.tradingStyle === 'INTRADAY') setSelectedTimeframe('5m');
      else if (payload.tradingStyle === 'SWING') setSelectedTimeframe('1H');
      else if (payload.tradingStyle === 'POSITION') setSelectedTimeframe('1D');
    }
    try {
      const res = await fetch('/api/account/onboarding', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        const json = await res.json();
        if (json.data?.user) {
          setAuthState((prev) => ({ ...prev, user: json.data.user }));
        }
      }
    } catch {}
    try { localStorage.setItem('sid_algo_onboarded', '1'); } catch {}
  }, [updateUserPrefs]);

  const enterGuestExplorer = useCallback(() => {
    try { sessionStorage.setItem('sid_guest_explore', '1'); localStorage.removeItem('sid_explicit_logout'); } catch {}
    setAuthState((prev) => ({ ...prev, guestExplore: true }));
  }, []);

  const loginOperator = useCallback(async (token) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error?.message || 'Authentication failed');
    }
    try { sessionStorage.removeItem('sid_guest_explore'); } catch {}
    setAuthState((prev) => ({
      ...prev,
      authRequired: Boolean(json.data?.authRequired),
      authenticated: Boolean(json.data?.authenticated),
      operatorUnlocked: true,
      user: json.data?.user ?? prev.user,
      guestExplore: false
    }));
    setWsNonce(n => n + 1);
    refreshPortfolio();
    refreshAutoTrader();
    refreshExecutionState();
    pushToast('Operator session unlocked', 'success');
    return true;
  }, [refreshPortfolio, refreshAutoTrader, refreshExecutionState, pushToast]);

  const logoutOperator = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    try { sessionStorage.removeItem('sid_guest_explore'); localStorage.setItem('sid_explicit_logout', '1'); } catch {}
    setAuthState(prev => ({ ...prev, authenticated: !prev.authRequired, operatorUnlocked: false, user: null, guestExplore: false }));
    setPaperPortfolio(null);
    pushToast('Session signed out', 'info');
  }, [pushToast]);

  const setOperatingMode = useCallback(async (operatingMode) => {
    try {
      const res = await fetch('/api/execution/mode', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatingMode })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Mode switch failed');
      setExecutionState(json.data);
      pushToast(`Operating mode set to ${json.data?.operatingMode}`, 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  }, [pushToast]);

  const toggleAutoTrader = useCallback(async () => {
    try {
      const res = await fetch('/api/autotrader/toggle', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        throw new Error('Operator authentication required');
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Toggle failed');
      setAutoTraderStatus(json.data);
      pushToast(`Auto-Algo Bot ${json.data?.config?.enabled ? 'ACTIVATED' : 'PAUSED'}`, 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    (async () => {
      const session = await refreshAuthSession();
      refreshWatchlist();
      refreshExecutionState();
      if (session && (!session.authRequired || session.authenticated)) {
        refreshPortfolio();
        refreshAutoTrader();
      }
    })();
    const timer = setInterval(() => {
      refreshWatchlist();
      checkHealth(selectedSymbolRef.current);
    }, 10000);
    return () => clearInterval(timer);
  }, [refreshAuthSession, refreshWatchlist, refreshPortfolio, refreshAutoTrader, refreshExecutionState, checkHealth]);

  // Clear stale chart/analysis immediately on switch & abort obsolete in-flight requests
  useEffect(() => {
    const controller = new AbortController();
    setActiveTick(null);
    setCandles([]);
    setAnalysis(null);
    loadCandles(selectedSymbol, selectedTimeframe, controller.signal);
    loadAnalysis(selectedSymbol, selectedTimeframe, false, controller.signal);
    checkHealth(selectedSymbol, controller.signal);

    // Clear symbol filter so all Home cards, Watchlist, Topbar, and active Chart tick in real time
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ action: 'subscribe', symbols: [] }));
      } catch {}
    }

    return () => controller.abort();
  }, [selectedSymbol, selectedTimeframe, loadCandles, loadAnalysis, checkHealth]);

  // Persistent WebSocket with /ws Vite proxy support, exponential backoff, and reconnect backfill
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const baseWsUrl = import.meta.env?.VITE_WS_URL || `${protocol}//${window.location.host}/ws`;

    let ws = null;
    let reconnectTimeout = null;
    let attempt = 0;
    let isMounted = true;

    function connect() {
      if (!isMounted) return;
      setWsStatus('connecting');
      const params = [];
      if (lastSeqRef.current > 0) params.push(`sinceSeq=${lastSeqRef.current}`);
      if (epochRef.current) params.push(`epoch=${encodeURIComponent(epochRef.current)}`);
      const urlWithSeq = params.length > 0 ? `${baseWsUrl}?${params.join('&')}` : baseWsUrl;

      try {
        ws = new WebSocket(urlWithSeq);
        wsRef.current = ws;

        ws.onopen = () => {
          if (!isMounted) return;
          attempt = 0;
          setWsStatus('connected');
          try {
            ws.send(JSON.stringify({ action: 'subscribe', symbols: [] }));
          } catch {}

          // Post-reconnect backfill of missed bars & state
          if (wasDisconnectedRef.current) {
            wasDisconnectedRef.current = false;
            loadCandles(selectedSymbolRef.current, selectedTimeframeRef.current);
            loadAnalysis(selectedSymbolRef.current, selectedTimeframeRef.current);
            if (!authState.authRequired || authState.authenticated) refreshPortfolio();
          }
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          setLastMessageTs(Date.now());
          try {
            const payload = JSON.parse(event.data);
            if (payload.type === 'resync_required') {
              lastSeqRef.current = 0;
              if (payload.epoch) epochRef.current = payload.epoch;
              loadCandles(selectedSymbolRef.current, selectedTimeframeRef.current);
              loadAnalysis(selectedSymbolRef.current, selectedTimeframeRef.current);
              if (!authState.authRequired || authState.authenticated) refreshPortfolio();
              return;
            }
            if (payload.epoch && epochRef.current && payload.epoch !== epochRef.current) {
              lastSeqRef.current = 0;
            }
            if (payload.epoch) epochRef.current = payload.epoch;
            if (payload.seq) lastSeqRef.current = Math.max(lastSeqRef.current, payload.seq);

            if (payload.type === 'tick') {
              const tick = payload.data;
              if (!wsRef.current._pendingTicks) {
                wsRef.current._pendingTicks = new Map();
              }
              wsRef.current._pendingTicks.set(tick.symbol, tick);

              if (!wsRef.current._tickFlushHandle) {
                const flushTicks = () => {
                  const batch = wsRef.current?._pendingTicks;
                  if (wsRef.current) {
                    wsRef.current._tickFlushHandle = null;
                    wsRef.current._tickFlushKind = null;
                  }
                  if (!isMounted || !batch || batch.size === 0) return;

                  const entries = Array.from(batch.values());
                  batch.clear();
                  const activeMap = new Map(entries.map((t) => [t.symbol, t]));
                  const selTick = activeMap.get(selectedSymbolRef.current);

                  if (selTick) {
                    const normalizedTick = {
                      ...selTick,
                      dataMode: selTick.dataMode || (selTick.isSynthetic ? 'SYNTHETIC' : 'LIVE')
                    };
                    setActiveTick(normalizedTick);
                    if (!selTick.isSynthetic && normalizedTick.dataMode === 'LIVE') {
                      setDataHealth((h) => (h < 60 ? 92 : h));
                    }
                    const stepMs = TIMEFRAME_MS[selectedTimeframeRef.current] || 60000;
                    const bucketTs = Math.floor((selTick.timestamp || Date.now()) / stepMs) * stepMs;

                    setCandles((prev) => {
                      if (prev.length === 0) return prev;
                      const updated = [...prev];
                      const last = updated[updated.length - 1];
                      if (bucketTs > last.timestamp) {
                        updated.push({
                          symbol: selTick.symbol,
                          timeframe: selectedTimeframeRef.current,
                          timestamp: bucketTs,
                          closeTime: bucketTs + stepMs,
                          open: selTick.price,
                          high: selTick.price,
                          low: selTick.price,
                          close: selTick.price,
                          volume: selTick.size || 0,
                          state: 'FORMING',
                          isSynthetic: Boolean(selTick.isSynthetic)
                        });
                        return updated.slice(-200);
                      }
                      if (bucketTs === last.timestamp) {
                        updated[updated.length - 1] = {
                          ...last,
                          close: selTick.price,
                          high: Math.max(last.high, selTick.price),
                          low: Math.min(last.low, selTick.price),
                          volume: (last.volume || 0) + (selTick.size || 0)
                        };
                      }
                      return updated;
                    });
                  }

                  setWatchlist((prev) =>
                    prev.map((item) => {
                      const t = activeMap.get(item.symbol);
                      if (!t) return item;
                      return {
                        ...item,
                        price: t.price,
                        changePct: t.changePct ?? item.changePct,
                        timestamp: t.timestamp ?? item.timestamp,
                        feed: t.feed ?? item.feed,
                        dataHealth: (!t.isSynthetic && (!t.dataMode || t.dataMode === 'LIVE') && (item.dataHealth ?? 0) < 60)
                          ? 92
                          : item.dataHealth,
                        dataMode: t.dataMode || (t.isSynthetic ? 'SYNTHETIC' : 'LIVE')
                      };
                    })
                  );
                };

                const useRaf = typeof requestAnimationFrame === 'function' && (typeof document === 'undefined' || !document.hidden);
                wsRef.current._tickFlushKind = useRaf ? 'raf' : 'timeout';
                wsRef.current._tickFlushHandle = useRaf
                  ? requestAnimationFrame(flushTicks)
                  : setTimeout(flushTicks, 16);
              }
            } else if (payload.type === 'candle.forming' || payload.type === 'candle.closed' || payload.type === 'candle.revised') {
              const candle = payload.data;
              if (candle.symbol === selectedSymbolRef.current && candle.timeframe === selectedTimeframeRef.current) {
                setCandles((prev) => {
                  const idx = prev.findIndex((c) => c.timestamp === candle.timestamp);
                  if (idx >= 0) {
                    const updated = [...prev];
                    if (payload.type === 'candle.forming') {
                      const cur = prev[idx];
                      updated[idx] = {
                        ...candle,
                        high: Math.max(cur.high, candle.high),
                        low: Math.min(cur.low, candle.low)
                      };
                    } else {
                      updated[idx] = candle;
                    }
                    return updated;
                  }
                  return [...prev, candle].sort((a, b) => a.timestamp - b.timestamp).slice(-200);
                });
              }
            } else if (payload.type === 'analysis.update') {
              const upd = payload.data;
              if (upd.symbol === selectedSymbolRef.current && upd.timeframe === selectedTimeframeRef.current) {
                setAnalysis(upd);
              }
              if (upd.timeframe === '5m') {
                setWatchlist((prev) =>
                  prev.map((item) =>
                    item.symbol === upd.symbol
                      ? {
                          ...item,
                          signalState: upd.signal?.state || item.signalState,
                          confluenceScore: upd.signal?.score ?? item.confluenceScore,
                          direction: upd.signal?.direction || item.direction
                        }
                      : item
                  )
                );
              }
            } else if (payload.type === 'paper.portfolio') {
              setPaperPortfolio(payload.data);
            } else if (payload.type === 'execution.state') {
              setExecutionState(payload.data);
            } else if (payload.type === 'autotrader.status') {
              setAutoTraderStatus(payload.data);
            } else if (payload.type === 'autotrader.decision') {
              const dec = payload.data;
              setAutoTraderStatus((prev) => prev ? {
                ...prev,
                recentDecisions: [dec, ...(prev.recentDecisions || [])].slice(0, 30)
              } : prev);
              if (dec.action === 'EXECUTED') {
                pushToast(`AutoTrader: ${dec.reason}`, 'success');
              }
            } else if (payload.type === 'alert.fired') {
              setUnreadAlerts((c) => c + 1);
              pushToast(payload.data?.message || 'Alert triggered', 'info');
            } else if (payload.type === 'ema_observer.alert') {
              setUnreadAlerts((c) => c + 1);
              setLastEmaAlert(payload.data);
              pushToast(payload.data?.title || '10/200 EMA Observation', 'info');
            } else if (payload.type === 'ema_observer.snapshot') {
              setLastEmaSnapshot(payload.data);
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          if (!isMounted) return;
          wasDisconnectedRef.current = true;
          setWsStatus('disconnected');
          const base = Math.min(30000, 1000 * Math.pow(2, attempt++));
          const jitter = Math.floor(Math.random() * 500);
          reconnectTimeout = setTimeout(connect, base + jitter);
        };

        ws.onerror = () => {
          if (ws) ws.close();
        };
      } catch {
        if (isMounted) {
          setWsStatus('disconnected');
          reconnectTimeout = setTimeout(connect, 3000);
        }
      }
    }

    connect();

    return () => {
      isMounted = false;
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (ws?._tickFlushHandle) {
        if (ws._tickFlushKind === 'raf' && typeof cancelAnimationFrame === 'function') {
          cancelAnimationFrame(ws._tickFlushHandle);
        } else {
          clearTimeout(ws._tickFlushHandle);
        }
      }
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      }
      wsRef.current = null;
    };
  }, [wsNonce, loadCandles, loadAnalysis, refreshPortfolio, pushToast]);

  const toggleOverlay = (name) => {
    setOverlays((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  return {
    selectedSymbol,
    setSelectedSymbol: selectInstrument,
    selectedTimeframe,
    setSelectedTimeframe,
    userPrefs,
    updateUserPrefs,
    toggleFavoriteSymbol,
    watchlist,
    addSymbol,
    removeSymbol,
    candles,
    activeTick,
    analysis,
    loadAnalysis,
    paperPortfolio,
    refreshPortfolio,
    autoTraderStatus,
    toggleAutoTrader,
    refreshAutoTrader,
    executionState,
    refreshExecutionState,
    setOperatingMode,
    authState,
    registerUser,
    loginUser,
    verifyEmail,
    resendVerification,
    forgotPassword,
    resetPassword,
    completeOnboarding,
    enterGuestExplorer,
    loginOperator,
    logoutOperator,
    unreadAlerts,
    setUnreadAlerts,
    lastEmaAlert,
    lastEmaSnapshot,
    dataHealth,
    wsStatus,
    lastMessageTs,
    overlays,
    toggleOverlay,
    toasts,
    pushToast,
    dismissToast,
    theme,
    toggleTheme,
    chatMessages,
    setChatMessages
  };
}
