import { useState, useEffect, useCallback } from 'react';

/**
 * Fetches live OHLC Footprint (Bid x Ask cluster, bar delta, POC, diagonal imbalance)
 * whenever the user enables the Footprint overlay on a chart.
 */
export function useFootprint({ symbol = 'BTCUSDT', timeframe = '5m', enabled = false } = {}) {
  const [footprint, setFootprint] = useState(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!enabled || !symbol) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/market/${encodeURIComponent(symbol)}/footprint?timeframe=${encodeURIComponent(timeframe)}&limit=24`);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data) {
        setFootprint(json.data);
      }
    } catch {
      // Preserve explicit unavailable state without throwing runtime errors
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, enabled]);

  useEffect(() => {
    if (!enabled) {
      setFootprint(null);
      return undefined;
    }
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  return { footprint, loading, refresh };
}
