/**
 * Market & Algorithmic State Store
 * Manages live WebSocket streaming, candle series, real-time algo analyses, and paper portfolio.
 */

import { useState, useEffect, useCallback, useRef } from 'react';

export function useMarketStore() {
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [selectedTimeframe, setSelectedTimeframe] = useState('5m');
  const [watchlist, setWatchlist] = useState([]);
  const [candles, setCandles] = useState([]);
  const [activeTick, setActiveTick] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [paperPortfolio, setPaperPortfolio] = useState(null);
  const [dataHealth, setDataHealth] = useState(100);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [overlays, setOverlays] = useState({
    ema: true,
    bollinger: false,
    rsi: true,
    smc: true,
    orb: true,
    plan: true
  });

  const selectedSymbolRef = useRef(selectedSymbol);
  const selectedTimeframeRef = useRef(selectedTimeframe);

  useEffect(() => {
    selectedSymbolRef.current = selectedSymbol;
  }, [selectedSymbol]);

  useEffect(() => {
    selectedTimeframeRef.current = selectedTimeframe;
  }, [selectedTimeframe]);

  // Fetch Watchlist
  const refreshWatchlist = useCallback(async () => {
    try {
      const res = await fetch('/api/watchlist');
      const json = await res.json();
      if (json.data) setWatchlist(json.data);
    } catch (err) {
      console.warn('Failed to fetch watchlist:', err);
    }
  }, []);

  // Add Symbol to Watchlist
  const addSymbol = useCallback(async (symbol) => {
    const clean = (symbol || '').toUpperCase().trim();
    if (!clean) return;
    try {
      await fetch('/api/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: clean })
      });
      await refreshWatchlist();
      setSelectedSymbol(clean);
    } catch (err) {
      console.warn('Failed to add symbol:', err);
    }
  }, [refreshWatchlist]);

  // Fetch Candles
  const loadCandles = useCallback(async (symbol, tf) => {
    try {
      const res = await fetch(`/api/candles/${encodeURIComponent(symbol)}?timeframe=${tf}&limit=200`);
      const json = await res.json();
      if (json.data) {
        setCandles(json.data);
      }
    } catch (err) {
      console.warn('Failed to load candles:', err);
    }
  }, []);

  // Fetch Live Algorithmic Analysis
  const loadAnalysis = useCallback(async (symbol, tf, refresh = false) => {
    try {
      const res = await fetch(`/api/analysis/${encodeURIComponent(symbol)}?timeframe=${tf}${refresh ? '&refresh=1' : ''}`);
      const json = await res.json();
      if (json.data) {
        setAnalysis(json.data);
      }
    } catch (err) {
      console.warn('Failed to load analysis:', err);
    }
  }, []);

  // Fetch Health
  const checkHealth = useCallback(async (symbol) => {
    try {
      const res = await fetch(`/api/data-health/${encodeURIComponent(symbol)}`);
      const json = await res.json();
      if (json.score !== undefined) setDataHealth(json.score);
    } catch (err) {
      console.warn('Failed to check health:', err);
    }
  }, []);

  // Fetch Paper Portfolio
  const refreshPortfolio = useCallback(async () => {
    try {
      const res = await fetch('/api/paper/portfolio');
      const json = await res.json();
      if (json.data) setPaperPortfolio(json.data);
    } catch (err) {
      console.warn('Failed to load paper portfolio:', err);
    }
  }, []);

  // Initial load + periodic watchlist sync
  useEffect(() => {
    refreshWatchlist();
    refreshPortfolio();
    const timer = setInterval(() => {
      refreshWatchlist();
    }, 10000);
    return () => clearInterval(timer);
  }, [refreshWatchlist, refreshPortfolio]);

  // Reload candles & algo analysis when symbol or timeframe changes
  useEffect(() => {
    setActiveTick(null);
    loadCandles(selectedSymbol, selectedTimeframe);
    loadAnalysis(selectedSymbol, selectedTimeframe);
    checkHealth(selectedSymbol);
  }, [selectedSymbol, selectedTimeframe, loadCandles, loadAnalysis, checkHealth]);

  // Connect WebSocket once on mount (directly to port 5000 in local dev)
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = window.location.port === '3000'
      ? `ws://${window.location.hostname}:5000/ws`
      : `${protocol}//${window.location.host}/ws`;

    let ws = null;
    let reconnectTimeout = null;
    let isMounted = true;

    function connect() {
      if (!isMounted) return;
      setWsStatus('connecting');

      try {
        ws = new WebSocket(wsUrl);

        ws.onopen = () => {
          if (!isMounted) return;
          setWsStatus('connected');
        };

        ws.onmessage = (event) => {
          if (!isMounted) return;
          try {
            const payload = JSON.parse(event.data);

            if (payload.type === 'tick') {
              const tick = payload.data;
              if (tick.symbol === selectedSymbolRef.current) {
                setActiveTick(tick);
                // Live-update last bar close on chart for smooth real-time tick movement
                setCandles((prev) => {
                  if (prev.length === 0) return prev;
                  const updated = [...prev];
                  const last = { ...updated[updated.length - 1] };
                  last.close = tick.price;
                  last.high = Math.max(last.high, tick.price);
                  last.low = Math.min(last.low, tick.price);
                  updated[updated.length - 1] = last;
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
            } else if (payload.type === 'candle.forming' || payload.type === 'candle.closed') {
              const candle = payload.data;
              if (candle.symbol === selectedSymbolRef.current && candle.timeframe === selectedTimeframeRef.current) {
                setCandles((prev) => {
                  const idx = prev.findIndex((c) => c.timestamp === candle.timestamp);
                  if (idx >= 0) {
                    const updated = [...prev];
                    updated[idx] = candle;
                    return updated;
                  }
                  return [...prev, candle].slice(-200);
                });
              }
            } else if (payload.type === 'analysis.update') {
              const upd = payload.data;
              if (upd.symbol === selectedSymbolRef.current) {
                setAnalysis(upd);
              }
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
            } else if (payload.type === 'paper.portfolio') {
              setPaperPortfolio(payload.data);
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onclose = () => {
          if (!isMounted) return;
          setWsStatus('disconnected');
          reconnectTimeout = setTimeout(connect, 3000);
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
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      }
    };
  }, []);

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
    candles,
    activeTick,
    analysis,
    loadAnalysis,
    paperPortfolio,
    refreshPortfolio,
    dataHealth,
    wsStatus,
    overlays,
    toggleOverlay,
    refreshWatchlist
  };
}
