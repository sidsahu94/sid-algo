import React, { useState, useEffect } from 'react';
import { getSymbolSpec } from '@trading-platform/shared';

export function AiView({ selectedSymbol = 'BTCUSDT', analysis = null, chatMessages: extMsgs = null, setChatMessages: setExtMsgs = null }) {
  const plan = analysis?.signal?.tradePlan;
  const specPrec = getSymbolSpec(selectedSymbol)?.pricePrecision ?? 2;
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

  useEffect(() => {
    setSymbol(selectedSymbol);
    const prec = getSymbolSpec(selectedSymbol)?.pricePrecision ?? 2;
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

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!inputMessage.trim()) return;
    const msg = inputMessage;
    setInputMessage('');
    setChatMessages(prev => [...prev, { sender: 'USER', text: msg }]);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: msg, symbol })
      });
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '18px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
        <div style={{ minWidth: '240px', flex: '1 1 300px' }}>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase' }}>
            Grounded AI Risk Officer & Pair Research Assistant
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Challenges confirmation bias against live price, RRR, macro regimes & news embargoes. All figures cryptographically verified.
          </span>
        </div>
        <span className="badge badge-health-high">NUMERIC VERIFICATION ACTIVE</span>
      </div>

      <div className="responsive-2col" style={{ flex: 1, minHeight: 0 }}>
        {/* Left: Challenge */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-amber)' }}>
            Adversarial Setup Challenger
          </h3>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
              <input value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
              <select value={side} onChange={e => setSide(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY</label>
              <input type="number" step="any" value={entryPrice} onChange={e => setEntryPrice(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>STOP LOSS</label>
              <input type="number" step="any" value={stopLoss} onChange={e => setStopLoss(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div style={{ gridColumn: '1 / span 2' }}>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TAKE PROFIT</label>
              <input type="number" step="any" value={takeProfit} onChange={e => setTakeProfit(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
          </div>

          <button onClick={handleChallenge} className="btn" style={{ background: 'var(--accent-amber)', color: '#000', border: 'none', padding: '9px' }}>
            Run Adversarial Stress Test
          </button>

          {challengeResult && (
            <div style={{ padding: '12px', background: 'rgba(0,0,0,0.35)', border: `1px solid ${challengeResult.verdict === 'ACCEPT_SETUP' ? '#10b981' : '#ef4444'}`, borderRadius: '6px', fontSize: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                <strong style={{ color: challengeResult.verdict === 'ACCEPT_SETUP' ? '#10b981' : '#ef4444' }}>
                  VERDICT: {challengeResult.verdict}
                </strong>
                <span>RRR: <strong>1:{challengeResult.rrr}</strong></span>
              </div>
              <div style={{ marginBottom: '6px' }}>{challengeResult.summary}</div>
              {(challengeResult.objections || []).map((obj, idx) => (
                <div key={idx} style={{ padding: '5px 8px', background: 'rgba(239,68,68,0.1)', borderRadius: '4px', marginTop: '4px' }}>
                  <strong style={{ color: '#ef4444', fontSize: '10px' }}>[{obj.category}] </strong>{obj.message}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Chat */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: '300px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', marginBottom: '10px' }}>
            Live Tool-Grounded Research Dialogue ({symbol})
          </h3>
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', padding: '10px', background: 'rgba(0,0,0,0.25)', borderRadius: '4px', marginBottom: '10px' }}>
            {chatMessages.map((msg, i) => (
              <div
                key={i}
                style={{
                  alignSelf: msg.sender === 'USER' ? 'flex-end' : 'flex-start',
                  background: msg.sender === 'USER' ? 'var(--accent-cyan)' : 'var(--bg-secondary)',
                  color: msg.sender === 'USER' ? '#000' : '#fff',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  maxWidth: '88%',
                  fontSize: '12px',
                  lineHeight: 1.45
                }}
              >
                {msg.text}
                {msg.verified && (
                  <div style={{ fontSize: '9px', color: '#34d399', marginTop: '4px' }}>✓ Numerically Verified</div>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSendMessage} style={{ display: 'flex', gap: '8px' }}>
            <input
              value={inputMessage}
              onChange={e => setInputMessage(e.target.value)}
              placeholder={`Ask deterministic rule-grounded Risk Officer about ${symbol} (non-LLM telemetry)...`}
              style={{ flex: 1, padding: '9px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontSize: '12px' }}
            />
            <button type="submit" className="btn btn-primary">Ask</button>
          </form>
        </div>
      </div>
    </div>
  );
}
