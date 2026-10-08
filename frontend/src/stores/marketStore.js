/**
 * Market Store (State Management)
 * Handles live WebSocket streaming, active symbol state, and candles cache.
 */

import { useState, useEffect, useCallback } from 'react';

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

  // Connect WebSocket
  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    let ws = null;
    let reconnectTimeout = null;

    function connect() {
      setWsStatus('connecting');
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        setWsStatus('connected');
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);

          if (payload.type === 'tick') {
            const tick = payload.data;
            // Update active tick if matching selected symbol
            if (tick.symbol === selectedSymbol) {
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
            if (candle.symbol === selectedSymbol) {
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
          // ignore parsing error
        }
      };

      ws.onclose = () => {
        setWsStatus('disconnected');
        reconnectTimeout = setTimeout(connect, 3000);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
      if (ws) ws.close();
    };
  }, [selectedSymbol]);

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
    toggleOverlay
  };
}
