/**
 * Market, WebSocket, AutoTrader & Alert State Store
 * Fixes BUG-02 (Vite WS proxy URL + sinceSeq recovery), race-condition AbortController on symbol/TF switch,
 * timeframe-safe analysis updates, bar rollover on ticks, watchlist add/remove, and global error/alert toasts.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { TIMEFRAME_MS } from '@trading-platform/shared';

export function useMarketStore() {
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [selectedTimeframe, setSelectedTimeframe] = useState('5m');
  const [watchlist, setWatchlist] = useState([]);
  const [candles, setCandles] = useState([]);
  const [activeTick, setActiveTick] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [paperPortfolio, setPaperPortfolio] = useState(null);
  const [autoTraderStatus, setAutoTraderStatus] = useState(null);
  const [executionState, setExecutionState] = useState(null);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [dataHealth, setDataHealth] = useState(0);
  const [wsStatus, setWsStatus] = useState('connecting');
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
    sr: true
  });

  const selectedSymbolRef = useRef(selectedSymbol);
  const selectedTimeframeRef = useRef(selectedTimeframe);
  const lastSeqRef = useRef(0);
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
      if (err.name !== 'AbortError') pushToast(`Failed loading ${symbol} candles: ${err.message}`, 'error');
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
      if (err.name !== 'AbortError') pushToast(`Analysis error for ${symbol}: ${err.message}`, 'error');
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
      const res = await fetch('/api/paper/portfolio');
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setPaperPortfolio(json.data);
    } catch (err) {
      console.warn('Failed to load paper portfolio:', err);
    }
  }, []);

  const refreshAutoTrader = useCallback(async () => {
    try {
      const res = await fetch('/api/autotrader/status');
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setAutoTraderStatus(json.data);
    } catch {
      // Ignore transient error
    }
  }, []);

  const refreshExecutionState = useCallback(async () => {
    try {
      const res = await fetch('/api/execution/state');
      if (!res.ok) return;
      const json = await res.json();
      if (json.data) setExecutionState(json.data);
    } catch {
      // Ignore transient error
    }
  }, []);

  const setOperatingMode = useCallback(async (operatingMode) => {
    try {
      const res = await fetch('/api/execution/mode', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operatingMode })
      });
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
      const res = await fetch('/api/autotrader/toggle', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Toggle failed');
      setAutoTraderStatus(json.data);
      pushToast(`Auto-Algo Bot ${json.data?.config?.enabled ? 'ACTIVATED' : 'PAUSED'}`, 'success');
    } catch (err) {
      pushToast(err.message, 'error');
    }
  }, [pushToast]);

  useEffect(() => {
    refreshWatchlist();
    refreshPortfolio();
    refreshAutoTrader();
    refreshExecutionState();
    const timer = setInterval(() => {
      refreshWatchlist();
      checkHealth(selectedSymbolRef.current);
    }, 10000);
    return () => clearInterval(timer);
  }, [refreshWatchlist, refreshPortfolio, refreshAutoTrader, refreshExecutionState, checkHealth]);

  // Clear stale chart/analysis immediately on switch & abort obsolete in-flight requests
  useEffect(() => {
    const controller = new AbortController();
    setActiveTick(null);
    setCandles([]);
    setAnalysis(null);
    loadCandles(selectedSymbol, selectedTimeframe, controller.signal);
    loadAnalysis(selectedSymbol, selectedTimeframe, false, controller.signal);
    checkHealth(selectedSymbol, controller.signal);

    // Filter live WS stream per active symbol when connected
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify({ action: 'subscribe', symbols: [selectedSymbol] }));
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
      const urlWithSeq = lastSeqRef.current > 0 ? `${baseWsUrl}?sinceSeq=${lastSeqRef.current}` : baseWsUrl;

      try {
        ws = new WebSocket(urlWithSeq);
        wsRef.current = ws;

        ws.onopen = () => {
          if (!isMounted) return;
          attempt = 0;
          setWsStatus('connected');
          try {
            ws.send(JSON.stringify({ action: 'subscribe', symbols: [selectedSymbolRef.current] }));
          } catch {}

          // Post-reconnect backfill of missed bars & state
          if (wasDisconnectedRef.current) {
            wasDisconnectedRef.current = false;
            loadCandles(selectedSymbolRef.current, selectedTimeframeRef.current);
            loadAnalysis(selectedSymbolRef.current, selectedTimeframeRef.current);
            refreshPortfolio();
          }
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          try {
            const payload = JSON.parse(event.data);
            if (payload.seq) lastSeqRef.current = Math.max(lastSeqRef.current, payload.seq);

            if (payload.type === 'tick') {
              const tick = payload.data;
              if (tick.symbol === selectedSymbolRef.current) {
                setActiveTick(tick);
                const stepMs = TIMEFRAME_MS[selectedTimeframeRef.current] || 60000;
                const bucketTs = Math.floor((tick.timestamp || Date.now()) / stepMs) * stepMs;

                setCandles((prev) => {
                  if (prev.length === 0) return prev;
                  const updated = [...prev];
                  const last = updated[updated.length - 1];
                  if (bucketTs > last.timestamp) {
                    // Clean live bar rollover when crossing timeframe bucket boundary
                    updated.push({
                      symbol: tick.symbol,
                      timeframe: selectedTimeframeRef.current,
                      timestamp: bucketTs,
                      closeTime: bucketTs + stepMs,
                      open: tick.price,
                      high: tick.price,
                      low: tick.price,
                      close: tick.price,
                      volume: tick.size || 0,
                      state: 'FORMING',
                      isSynthetic: Boolean(tick.isSynthetic)
                    });
                    return updated.slice(-200);
                  }
                  if (bucketTs === last.timestamp) {
                    updated[updated.length - 1] = {
                      ...last,
                      close: tick.price,
                      high: Math.max(last.high, tick.price),
                      low: Math.min(last.low, tick.price)
                    };
                  }
                  return updated;
                });
              }

              setWatchlist((prev) =>
                prev.map((item) =>
                  item.symbol === tick.symbol
                    ? {
                        ...item,
                        price: tick.price,
                        changePct: tick.changePct ?? item.changePct,
                        dataMode: tick.dataMode || (tick.isSynthetic ? 'SYNTHETIC' : 'LIVE')
                      }
                    : item
                )
              );
            } else if (payload.type === 'candle.forming' || payload.type === 'candle.closed' || payload.type === 'candle.revised') {
              const candle = payload.data;
              if (candle.symbol === selectedSymbolRef.current && candle.timeframe === selectedTimeframeRef.current) {
                setCandles((prev) => {
                  const idx = prev.findIndex((c) => c.timestamp === candle.timestamp);
                  if (idx >= 0) {
                    const updated = [...prev];
                    updated[idx] = candle;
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
                pushToast(`🤖 AutoTrader: ${dec.reason}`, 'success');
              }
            } else if (payload.type === 'alert.fired') {
              setUnreadAlerts((c) => c + 1);
              pushToast(`🔔 ${payload.data?.message || 'Alert triggered'}`, 'info');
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
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      }
      wsRef.current = null;
    };
  }, [loadCandles, loadAnalysis, refreshPortfolio, pushToast]);

  const toggleOverlay = (name) => {
    setOverlays((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  return {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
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
    setOperatingMode,
    unreadAlerts,
    setUnreadAlerts,
    dataHealth,
    wsStatus,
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
