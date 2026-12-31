import React, { useState, useEffect } from 'react';
import { SidCgiGraphic } from '../Shell/Icons.jsx';
import { useKronosForecast } from '../../hooks/useKronosForecast.js';

export function AiView({ selectedSymbol = 'BTCUSDT', analysis = null, chatMessages: extMsgs = null, setChatMessages: setExtMsgs = null, onOpenChart }) {
  const plan = analysis?.signal?.tradePlan;
  const specPrec = getSymbolSpecFallback(selectedSymbol);
  const [symbol, setSymbol] = useState(selectedSymbol);
  const [side, setSide] = useState(plan?.side || 'BUY');
  const initEntry = plan?.entry || analysis?.currentPrice || 51000;
  const initAtr = analysis?.indicators?.atr14 || initEntry * 0.01;
  const [entryPrice, setEntryPrice] = useState(initEntry);
  const [stopLoss, setStopLoss] = useState(plan?.stopLoss || Number((initEntry - initAtr * 1.5).toFixed(specPrec)));
  const [takeProfit, setTakeProfit] = useState(plan?.takeProfit || Number((initEntry + initAtr * 3.0).toFixed(specPrec)));
  const [challengeResult, setChallengeResult] = useState(null);
  const [localMsgs, setLocalMsgs] = useState([
    {
      sender: 'AI_OFFICER',
      text: 'Adversarial Risk Officer online. Live tool grounding and numeric verification pass active.'
    }
  ]);
  const chatMessages = extMsgs || localMsgs;
  const setChatMessages = setExtMsgs || setLocalMsgs;
  const [inputMessage, setInputMessage] = useState('');
  const [kronosTf, setKronosTf] = useState('5m');
  const [kronosHorizon, setKronosHorizon] = useState(16);
  const [kronosModel, setKronosModel] = useState('kronos-mini');
  const { status: kronosStatus, forecast: kronosForecast, loading: kronosLoading, error: kronosError, runForecast: runKronosForecast } = useKronosForecast({
    symbol,
    timeframe: kronosTf,
    autoFetchStatus: true
  });

  useEffect(() => {
    setSymbol(selectedSymbol);
    const prec = getSymbolSpecFallback(selectedSymbol);
    if (plan && analysis?.symbol === selectedSymbol) {
      setSide(plan.side || 'BUY');
      setEntryPrice(plan.entry);
      setStopLoss(plan.stopLoss);
      setTakeProfit(plan.takeProfit);
    } else if (analysis?.symbol === selectedSymbol && analysis?.currentPrice) {
      const px = Number(analysis.currentPrice);
      const atr = Number(analysis.indicators?.atr14) || px * 0.01;
      const isSell = side === 'SELL';
      setEntryPrice(Number(px.toFixed(prec)));
      setStopLoss(Number((isSell ? px + atr * 1.5 : px - atr * 1.5).toFixed(prec)));
      setTakeProfit(Number((isSell ? px - atr * 3.0 : px + atr * 3.0).toFixed(prec)));
    }
    setChallengeResult(null);
  }, [selectedSymbol, analysis?.symbol, analysis?.currentPrice, plan, side]);

  const handleChallenge = async () => {
    try {
      const res = await fetch('/api/ai/challenge-setup', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          side,
          entryPrice: Number(entryPrice),
          stopLoss: Number(stopLoss),
          takeProfit: Number(takeProfit),
          confluenceScore: analysis?.signal?.score || 70
        })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
        return;
      }
      const json = await res.json();
      if (!res.ok) {
        setChallengeResult({ objections: [{ severity: 'HIGH', category: 'API_ERROR', message: json.error?.message || 'Challenge failed' }], overallVerdict: 'ERROR' });
        return;
      }
      if (json.data) setChallengeResult(json.data);
    } catch (err) {
      setChallengeResult({ objections: [{ severity: 'HIGH', category: 'NETWORK_ERROR', message: err.message }], overallVerdict: 'ERROR' });
    }
  };

  const sendQuery = async (text) => {
    const msg = String(text || '').trim();
    if (!msg) return;
    setInputMessage('');
    setChatMessages(prev => [...prev, { sender: 'USER', text: msg }]);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, symbol })
      });
      if (res.status === 401) {
        window.dispatchEvent(new CustomEvent('sid:auth-required'));
      }
      const json = await res.json();
      setChatMessages(prev => [
        ...prev,
        {
          sender: 'AI_OFFICER',
          text: json.data?.response || json.error?.message || 'Unable to compute grounded response.',
          verified: json.data?.verified
        }
      ]);
    } catch (err) {
      setChatMessages(prev => [...prev, { sender: 'AI_OFFICER', text: `Error: ${err.message}` }]);
    }
  };

  const handleSendMessage = (e) => {
    e.preventDefault();
    sendQuery(inputMessage);
  };

  const liveRisk = Math.abs(Number(entryPrice) - Number(stopLoss));
  const liveReward = Math.abs(Number(takeProfit) - Number(entryPrice));
  const previewRRR = liveRisk > 0 ? (liveReward / liveRisk).toFixed(2) : '--';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '16px 20px', gap: '16px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div className="sid-band sid-band-petrol" style={{ border: '1px solid var(--border-strong)', borderRadius: '4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', minWidth: '240px', flex: '1 1 320px' }}>
          <SidCgiGraphic variant="regime" width={114} height={58} />
          <div>
            <div className="sid-eyebrow">Quantitative Regime &amp; Setup Challenge</div>
            <h2 className="sid-editorial-title" style={{ marginTop: '2px' }}>
              Analytics, Adversarial Risk Officer &amp; Kronos
            </h2>
            <div className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '3px', display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              <span>Focus: <strong style={{ color: 'var(--accent-cyan)' }}>{symbol}</strong></span>
              <span>Regime: <strong style={{ color: 'var(--accent-gold)' }}>{analysis?.structure?.trend || '--'}</strong></span>
              <span>ATR(14): <strong>{analysis?.indicators?.atr14 ?? '--'}</strong></span>
              <span>ADX(14): <strong>{analysis?.indicators?.adx14 ?? '--'}</strong></span>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
          {onOpenChart && (
            <button type="button" onClick={() => onOpenChart(symbol)} className="btn btn-primary">
              Inspect {symbol} Chart
            </button>
          )}
          <span className="badge badge-health-high">Numeric Verification Active</span>
        </div>
      </div>

      <div className="responsive-2col" style={{ flex: 1, minHeight: 0 }}>
        {/* Left: Challenger */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--accent-violet)' }}>
              Adversarial Setup Challenger
            </h3>
            <span className="mono" style={{ fontSize: '12px', color: 'var(--accent-cyan)', fontWeight: 600 }}>Est. R:R {previewRRR}R</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label htmlFor="ai-sym" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Symbol</label>
              <input id="ai-sym" name="ai-symbol" autoComplete="off" value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div>
              <label htmlFor="ai-side" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Side</label>
              <select id="ai-side" value={side} onChange={e => setSide(e.target.value)} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }}>
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
            </div>
            <div>
              <label htmlFor="ai-entry" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Entry</label>
              <input id="ai-entry" type="number" step="any" className="mono" value={entryPrice} onChange={e => setEntryPrice(e.target.value)} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div>
              <label htmlFor="ai-sl" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Stop loss</label>
              <input id="ai-sl" type="number" step="any" className="mono" value={stopLoss} onChange={e => setStopLoss(e.target.value)} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
            <div style={{ gridColumn: '1 / span 2' }}>
              <label htmlFor="ai-tp" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Take profit</label>
              <input id="ai-tp" type="number" step="any" className="mono" value={takeProfit} onChange={e => setTakeProfit(e.target.value)} style={{ width: '100%', padding: '7px 8px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px' }} />
            </div>
          </div>

          <button type="button" onClick={handleChallenge} className="btn" style={{ background: 'var(--accent-gold)', color: 'var(--on-accent)', border: 'none', fontWeight: 600, minHeight: '36px' }}>
            Run Adversarial Stress Test
          </button>

          {challengeResult && (
            <div style={{ padding: '12px', background: 'var(--bg-secondary)', border: `1px solid ${challengeResult.verdict === 'ACCEPT_SETUP' ? 'var(--accent-green)' : 'var(--accent-red)'}`, borderRadius: '8px', fontSize: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                <strong style={{ color: challengeResult.verdict === 'ACCEPT_SETUP' ? 'var(--accent-green)' : 'var(--accent-red)', fontWeight: 600 }}>
                  Verdict: {challengeResult.verdict}
                </strong>
                <span className="mono">RRR <strong>1:{challengeResult.rrr}</strong></span>
              </div>
              <div style={{ marginBottom: '6px' }}>{challengeResult.summary}</div>
              {(challengeResult.objections || []).map((obj, idx) => (
                <div key={idx} style={{ padding: '6px 8px', background: 'rgba(240, 100, 100, 0.12)', borderRadius: '6px', marginTop: '4px' }}>
                  <strong style={{ color: 'var(--accent-red)', fontSize: '11px' }}>[{obj.category}] </strong>{obj.message}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Chat */}
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '320px', padding: '14px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
          <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '10px', color: 'var(--accent-cyan)' }}>
            Live Tool-Grounded Research Dialogue ({symbol})
          </h3>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
            {[`What is the trend on ${symbol}?`, 'Any upcoming RED news embargo?', 'Check support and resistance levels'].map(q => (
              <button key={q} type="button" onClick={() => sendQuery(q)} className="btn" style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}>
                {q}
              </button>
            ))}
          </div>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px', marginBottom: '10px' }}>
            {chatMessages.map((msg, i) => (
              <div
                key={i}
                style={{
                  alignSelf: msg.sender === 'USER' ? 'flex-end' : 'flex-start',
                  background: msg.sender === 'USER' ? 'var(--accent-cyan)' : 'var(--bg-card)',
                  color: msg.sender === 'USER' ? 'var(--on-accent)' : 'var(--text-main)',
                  border: msg.sender === 'USER' ? 'none' : '1px solid var(--border-color)',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  maxWidth: '88%',
                  fontSize: '12px',
                  lineHeight: 1.45
                }}
              >
                {msg.text}
                {msg.verified && (
                  <div style={{ fontSize: '10px', color: 'var(--accent-green)', marginTop: '4px', fontWeight: 500 }}>Numerically verified</div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '8px' }}>
            <label htmlFor="ai-chat-input" style={{ position: 'absolute', left: '-9999px' }}>Ask AI Risk Officer</label>
            <input
              id="ai-chat-input"
              name="ai-question"
              autoComplete="off"
              value={inputMessage}
              onChange={e => setInputMessage(e.target.value)}
              placeholder={`Ask deterministic Risk Officer about ${symbol}…`}
              style={{ flex: 1, padding: '8px 10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}
            />
            <button type="submit" className="btn btn-primary">Ask</button>
          </form>
        </div>
      </div>

      {/* Kronos Foundation Model K-Line Forecast Panel */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '14px', background: 'var(--bg-petrol)', border: '1px solid var(--border-strong)', borderRadius: '3px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div>
            <h3 style={{ fontSize: '14px', fontWeight: 600, color: 'var(--accent-gold)' }}>
              Kronos Foundation Model K-Line Forecast ({symbol})
            </h3>
            <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
              Autoregressive OHLCV transformer powered by shiyu-coder/Kronos using verified historical bars (analytical research only).
            </span>
          </div>
          <span className={`badge ${kronosStatus?.available ? 'badge-health-high' : 'badge-health-med'}`}>
            {kronosStatus?.available ? `WORKER ${kronosStatus.state || 'READY'} (${kronosStatus.device || 'cpu'})` : (kronosStatus?.state || 'CHECKING WORKER')}
          </span>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div>
            <label htmlFor="kronos-model" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Model Variant</label>
            <select id="kronos-model" value={kronosModel} onChange={(e) => setKronosModel(e.target.value)} style={{ padding: '6px 10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}>
              <option value="kronos-mini">Kronos-mini (4.1M · Fast CPU)</option>
              <option value="kronos-small">Kronos-small (24.7M)</option>
              <option value="kronos-base">Kronos-base (102.3M)</option>
            </select>
          </div>
          <div>
            <label htmlFor="kronos-tf" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Timeframe</label>
            <select id="kronos-tf" value={kronosTf} onChange={(e) => setKronosTf(e.target.value)} style={{ padding: '6px 10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}>
              {['1m', '5m', '15m', '30m', '1H', '4H', '1D'].map((tf) => (
                <option key={tf} value={tf}>{tf}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="kronos-horizon" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Forecast Bars</label>
            <select id="kronos-horizon" value={kronosHorizon} onChange={(e) => setKronosHorizon(Number(e.target.value))} style={{ padding: '6px 10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '12px' }}>
              {[8, 12, 16, 24, 36].map((n) => (
                <option key={n} value={n}>{n} candles</option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={kronosLoading}
            onClick={() => runKronosForecast({ predLen: kronosHorizon, modelKey: kronosModel })}
            className="btn btn-primary"
            style={{ minHeight: '34px' }}
          >
            {kronosLoading ? 'Running Kronos Inference…' : 'Generate K-Line Forecast'}
          </button>
        </div>

        {kronosError && (
          <div style={{ padding: '10px 12px', borderRadius: '6px', background: 'rgba(240, 100, 100, 0.12)', border: '1px solid rgba(240, 100, 100, 0.4)', fontSize: '12px', color: 'var(--accent-red)' }}>
            {kronosError}
          </div>
        )}

        {!kronosStatus?.available && !kronosError && kronosStatus?.error && (
          <div style={{ padding: '10px 12px', borderRadius: '6px', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', fontSize: '12px', color: 'var(--text-muted)' }}>
            {kronosStatus.error}
          </div>
        )}

        {kronosForecast && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
              <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Anchor Close ({kronosForecast.inputBars} bars)</div>
                <div className="mono" style={{ fontSize: '13px', fontWeight: 700 }}>{kronosForecast.anchorClose?.toFixed(specPrec)}</div>
              </div>
              <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Projected End Close</div>
                <div className="mono" style={{ fontSize: '13px', fontWeight: 700, color: kronosForecast.expectedReturnPct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)' }}>
                  {kronosForecast.forecastCloseEnd?.toFixed(specPrec)} ({kronosForecast.expectedReturnPct >= 0 ? '+' : ''}{kronosForecast.expectedReturnPct}%)
                </div>
              </div>
              <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Projected High / Low</div>
                <div className="mono" style={{ fontSize: '12px', fontWeight: 600 }}>
                  {kronosForecast.projectedHigh?.toFixed(specPrec)} / {kronosForecast.projectedLow?.toFixed(specPrec)}
                </div>
              </div>
              <div style={{ padding: '8px 10px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>Engine &amp; Latency</div>
                <div className="mono" style={{ fontSize: '12px', fontWeight: 600 }}>
                  {kronosForecast.modelName} · {kronosForecast.latencyMs}ms
                </div>
              </div>
            </div>

            <div style={{ overflowX: 'auto', maxHeight: '190px' }}>
              <table className="data-table">
                <thead>
                  <tr><th>Bar</th><th>Time (UTC)</th><th>Open</th><th>High</th><th>Low</th><th>Close</th></tr>
                </thead>
                <tbody>
                  {(kronosForecast.forecast || []).slice(0, 12).map((bar, idx) => (
                    <tr key={bar.timestamp || idx}>
                      <td className="mono">+{idx + 1}</td>
                      <td className="mono">{new Date(bar.timestamp).toISOString().slice(11, 16)}</td>
                      <td className="mono">{bar.open.toFixed(specPrec)}</td>
                      <td className="mono">{bar.high.toFixed(specPrec)}</td>
                      <td className="mono">{bar.low.toFixed(specPrec)}</td>
                      <td className="mono" style={{ color: bar.close >= bar.open ? 'var(--accent-green)' : 'var(--accent-red)' }}>{bar.close.toFixed(specPrec)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function getSymbolSpecFallback(sym) {
  if (!sym) return 2;
  if (/JPY$/.test(sym)) return 3;
  if (/USD$/.test(sym) && !/^XAU|^XAG|^BTC|^ETH|^SOL|^XRP|^BNB/.test(sym)) return 5;
  return 2;
}
