import { useState, useEffect, useCallback } from 'react';

/**
 * Shared React hook for Kronos foundation-model K-line status & forecast requests.
 * Keeps status polling, auth-required events, and explicit offline errors consistent across AiView and Chart screens.
 */
export function useKronosForecast({ symbol = 'BTCUSDT', timeframe = '5m', autoFetchStatus = true } = {}) {
  const [status, setStatus] = useState(null);
  const [forecast, setForecast] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai/kronos/status', { credentials: 'include' });
      const json = await res.json().catch(() => null);
      if (json?.data) {
        setStatus(json.data);
      }
      return json?.data || null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (autoFetchStatus) {
      fetchStatus();
    }
  }, [autoFetchStatus, fetchStatus]);

  useEffect(() => {
    setForecast((prev) => (prev && prev.symbol === symbol && prev.timeframe === timeframe ? prev : null));
    setError(null);
  }, [symbol, timeframe]);

  const runForecast = useCallback(async ({
    predLen = 16,
    modelKey = status?.defaultModel || 'kronos-mini',
    temperature = 0.8,
    topP = 0.9,
    sampleCount = 1
  } = {}) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/kronos/forecast', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          timeframe,
          predLen,
          modelKey,
          temperature,
          topP,
          sampleCount
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        const msg = 'Sign in required to run neural K-line forecasts.';
        setError(msg);
        return null;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.data) {
        const msg = json?.error?.message || `Kronos worker unavailable (HTTP ${res.status}).`;
        setError(msg);
        await fetchStatus();
        return null;
      }
      setForecast(json.data);
      await fetchStatus();
      return json.data;
    } catch (err) {
      setError(err.message || 'Network error contacting Kronos service.');
      return null;
    } finally {
      setLoading(false);
    }
  }, [symbol, timeframe, status?.defaultModel, fetchStatus]);

  return {
    status,
    forecast,
    loading,
    error,
    fetchStatus,
    runForecast,
    clearForecast: () => setForecast(null)
  };
}
