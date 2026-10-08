/**
 * Market Store (State Management)
 * Handles live WebSocket streaming, active symbol state, and candles cache.
 */

import { useState, useEffect, useCallback, useRef } from 'react';

export function useMarketStore() {
  const [selectedSymbol, setSelectedSymbol] = useState('BTCUSDT');
  const [selectedTimeframe, setSelectedTimeframe] = useState('1m');
  const [watchlist, setWatchlist] = useState([]);
  const [candles, setCandles] = useState([]);
  const [activeTick, setActiveTick] = useState(null);
  const [dataHealth, setDataHealth] = useState(100);
  const [wsStatus, setWsStatus] = useState('connecting');
  const [overlays, setOverlays] = useState({
    ema: true,
    bollinger: false,
    rsi: true
  });

  const selectedSymbolRef = useRef(selectedSymbol);
  useEffect(() => {
    selectedSymbolRef.current = selectedSymbol;
  }, [selectedSymbol]);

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

  // Fetch Candles
  const loadCandles = useCallback(async (symbol, tf) => {
    try {
      const res = await fetch(`/api/candles/${symbol}?timeframe=${tf}&limit=200`);
      const json = await res.json();
      if (json.data) {
        setCandles(json.data);
      }
    } catch (err) {
      console.warn('Failed to load candles:', err);
    }
  }, []);

  // Fetch Health
  const checkHealth = useCallback(async (symbol) => {
    try {
      const res = await fetch(`/api/data-health/${symbol}`);
      const json = await res.json();
      if (json.score !== undefined) setDataHealth(json.score);
    } catch (err) {
      console.warn('Failed to check health:', err);
    }
  }, []);

  // Initial load
  useEffect(() => {
    refreshWatchlist();
  }, [refreshWatchlist]);

  useEffect(() => {
    loadCandles(selectedSymbol, selectedTimeframe);
    checkHealth(selectedSymbol);
  }, [selectedSymbol, selectedTimeframe, loadCandles, checkHealth]);

  // Connect WebSocket (Single stable lifecycle, no unnecessary reconnects on symbol change)
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Connect directly to backend port 5000 in dev mode to eliminate Vite proxy socket overhead and ECONNABORTED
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
              // Update active tick if matching currently selected symbol
              if (tick.symbol === selectedSymbolRef.current) {
                setActiveTick(tick);
              }
              // Update watchlist live price
              setWatchlist((prev) =>
                prev.map((item) =>
                  item.symbol === tick.symbol
                    ? { ...item, price: tick.price, dataMode: tick.isSynthetic ? 'SYNTHETIC' : 'LIVE' }
                    : item
                )
              );
            } else if (payload.type === 'candle.forming' || payload.type === 'candle.closed') {
              const candle = payload.data;
              if (candle.symbol === selectedSymbolRef.current) {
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
      } catch (err) {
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
  }, []); // Run once on mount

  const toggleOverlay = (name) => {
    setOverlays((prev) => ({ ...prev, [name]: !prev[name] }));
  };

  return {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    watchlist,
    candles,
    activeTick,
    dataHealth,
    wsStatus,
    overlays,
    toggleOverlay,
    refreshWatchlist
  };
}
