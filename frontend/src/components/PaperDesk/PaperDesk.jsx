import React, { useState, useEffect } from 'react';

export function PaperDesk({ selectedSymbol, analysis, portfolio, onRefreshPortfolio }) {
  const plan = analysis?.signal?.tradePlan;
  const [symbol, setSymbol] = useState(selectedSymbol || 'BTCUSDT');
  const [side, setSide] = useState(plan?.side || 'BUY');
  const [entryPrice, setEntryPrice] = useState(plan?.entry || analysis?.currentPrice || 0);
  const [stopLoss, setStopLoss] = useState(plan?.stopLoss || 0);
  const [takeProfit, setTakeProfit] = useState(plan?.takeProfit || 0);
  const [sizedResult, setSizedResult] = useState(null);
  const [riskCheck, setRiskCheck] = useState(null);
  const [statusMsg, setStatusMsg] = useState(null);
  const [riskConfig, setRiskConfig] = useState(null);

  useEffect(() => {
    setSymbol(selectedSymbol);
    if (plan) {
      setSide(plan.side);
      setEntryPrice(plan.entry);
      setStopLoss(plan.stopLoss);
      setTakeProfit(plan.takeProfit);
    } else if (analysis?.currentPrice) {
      setEntryPrice(analysis.currentPrice);
    }
    setSizedResult(null);
    setRiskCheck(null);
    setStatusMsg(null);
  }, [selectedSymbol, analysis]);

  useEffect(() => {
    fetch('/api/risk/config').then(r => r.json()).then(j => {
      if (j.data) setRiskConfig(j.data);
    }).catch(() => {});
  }, []);

  const handleSizeAndCheck = async () => {
    setStatusMsg(null);
    try {
      const sizeRes = await fetch('/api/risk/size', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol, side, entry: Number(entryPrice), stopLoss: Number(stopLoss), takeProfit: Number(takeProfit) })
      });
      const sizeJson = await sizeRes.json();
      if (!sizeJson.data?.valid) {
        setSizedResult(sizeJson.data || { valid: false, reason: sizeJson.error?.message });
        setRiskCheck(null);
        return;
      }
      setSizedResult(sizeJson.data);

      const chkRes = await fetch('/api/risk/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          side,
          qty: sizeJson.data.qty,
          entryPrice: sizeJson.data.entry,
          stopLoss: sizeJson.data.stopLoss,
          takeProfit: sizeJson.data.takeProfit
        })
      });
      const chkJson = await chkRes.json();
      setRiskCheck(chkJson.data);
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    }
  };

  const handleExecutePaper = async () => {
    if (!sizedResult || !riskCheck?.passed) return;
    try {
      const res = await fetch('/api/paper/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol,
          side,
          qty: sizedResult.qty,
          entryPrice: sizedResult.entry,
          stopLoss: sizedResult.stopLoss,
          takeProfit: sizedResult.takeProfit,
          confluenceScore: analysis?.signal?.score || 75,
          confirmed: true
        })
      });
      const json = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: json.error?.message || 'Blocked' });
      } else {
        setStatusMsg({ type: 'success', text: `Executed PAPER ${side} ${sizedResult.qty} ${symbol} @ ${sizedResult.entry} (FP: ${json.data.order.fingerprint})` });
        setRiskCheck(null);
        if (onRefreshPortfolio) onRefreshPortfolio();
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: err.message });
    }
  };

  const handleClosePos = async (posId) => {
    await fetch(`/api/paper/positions/${posId}/close`, { method: 'POST' });
    if (onRefreshPortfolio) onRefreshPortfolio();
  };

  const handleFlattenAll = async () => {
    await fetch('/api/paper/flatten', { method: 'POST' });
    if (onRefreshPortfolio) onRefreshPortfolio();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '18px 22px', gap: '18px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div>
          <h2 style={{ fontSize: '17px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Paper Execution Desk & 11-Gate Risk Firewall
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            day-trader-skill Budget Sizer + SHA-256 Order Fingerprinting + Live MTM P&L Monitor (Paper Mode Default)
          </span>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <span className="badge badge-synthetic">PAPER ONLY • NO REAL CAPITAL AT RISK</span>
          {(portfolio?.positions?.length || 0) > 0 && (
            <button onClick={handleFlattenAll} className="btn" style={{ borderColor: '#ef4444', color: '#ef4444' }}>
              Flatten All ({portfolio.positions.length})
            </button>
          )}
        </div>
      </div>

      {/* Portfolio KPI Strip */}
      {portfolio && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '12px' }}>
          <div className="card">
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ACCOUNT EQUITY</div>
            <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>${portfolio.equity.toLocaleString()}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>AVAILABLE CASH</div>
            <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>${portfolio.cash.toLocaleString()}</div>
          </div>
          <div className="card">
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>OPEN MTM P&L</div>
            <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)', color: portfolio.unrealizedPnl >= 0 ? '#10b981' : '#ef4444' }}>
              {portfolio.unrealizedPnl >= 0 ? `+$${portfolio.unrealizedPnl}` : `-$${Math.abs(portfolio.unrealizedPnl)}`}
            </div>
          </div>
          <div className="card">
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>DAILY REALIZED</div>
            <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)', color: portfolio.dailyRealizedPnl >= 0 ? '#10b981' : '#ef4444' }}>
              {portfolio.dailyRealizedPnl >= 0 ? `+$${portfolio.dailyRealizedPnl}` : `-$${Math.abs(portfolio.dailyRealizedPnl)}`}
            </div>
          </div>
          <div className="card">
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TRADES TODAY</div>
            <div style={{ fontSize: '20px', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
              {portfolio.tradesToday} / {riskConfig?.max_trades_per_day || 6}
            </div>
          </div>
        </div>
      )}

      {/* Main 2-Col: Ticket Builder & Open Positions */}
      <div style={{ display: 'grid', gridTemplateColumns: '420px 1fr', gap: '18px' }}>
        {/* Left: Risk-Checked Order Ticket */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase', color: 'var(--accent-cyan)' }}>
            Order Ticket & Pre-Trade Risk Firewall
          </h3>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SYMBOL</label>
              <input value={symbol} onChange={e => setSymbol(e.target.value.toUpperCase())} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }} />
            </div>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>SIDE</label>
              <select value={side} onChange={e => setSide(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px' }}>
                <option value="BUY">BUY (LONG)</option>
                <option value="SELL">SELL (SHORT)</option>
              </select>
            </div>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>ENTRY PRICE</label>
              <input type="number" step="any" value={entryPrice} onChange={e => setEntryPrice(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>STOP LOSS</label>
              <input type="number" step="any" value={stopLoss} onChange={e => setStopLoss(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div style={{ gridColumn: '1 / span 2' }}>
              <label style={{ fontSize: '10px', color: 'var(--text-muted)' }}>TAKE PROFIT TARGET</label>
              <input type="number" step="any" value={takeProfit} onChange={e => setTakeProfit(e.target.value)} style={{ width: '100%', padding: '7px', background: 'var(--bg-secondary)', color: '#fff', border: '1px solid var(--border-color)', borderRadius: '4px', fontFamily: 'var(--font-mono)' }} />
            </div>
          </div>

          <button onClick={handleSizeAndCheck} className="btn btn-primary" style={{ padding: '9px' }}>
            1. Size Position & Run 11-Gate Risk Check
          </button>

          {sizedResult && !sizedResult.valid && (
            <div style={{ padding: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid #ef4444', borderRadius: '4px', fontSize: '12px', color: '#fca5a5' }}>
              <strong>Sizing Refused:</strong> {sizedResult.reason}
            </div>
          )}

          {sizedResult && sizedResult.valid && riskCheck && (
            <div style={{ padding: '12px', background: 'rgba(0,0,0,0.35)', borderRadius: '6px', border: `1px solid ${riskCheck.passed ? '#10b981' : '#ef4444'}`, fontSize: '12px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ color: riskCheck.passed ? '#10b981' : '#ef4444' }}>FIREWALL VERDICT: {riskCheck.verdict}</strong>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: '10px', color: 'var(--text-muted)' }}>FP: {riskCheck.fingerprint}</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '4px' }}>
                <div>Computed Size: <strong>{sizedResult.qty} units</strong></div>
                <div>Limiting Cap: <strong>{sizedResult.limitingFactor}</strong></div>
                <div>Max Loss @ SL: <strong style={{ color: '#ef4444' }}>${sizedResult.maxLossUsd}</strong></div>
                <div>Reward @ TP: <strong style={{ color: '#10b981' }}>${sizedResult.targetProfitUsd} ({sizedResult.rrr}R)</strong></div>
              </div>

              {riskCheck.reasons?.length > 0 && (
                <div style={{ color: '#fca5a5', marginTop: '4px' }}>
                  {riskCheck.reasons.map((r, i) => <div key={i}>• {r}</div>)}
                </div>
              )}

              {riskCheck.passed && (
                <button
                  onClick={handleExecutePaper}
                  style={{ marginTop: '6px', padding: '10px', background: '#10b981', color: '#030712', border: 'none', borderRadius: '4px', fontWeight: 800, cursor: 'pointer' }}
                >
                  2. YES — SUBMIT VERIFIED PAPER ORDER
                </button>
              )}
            </div>
          )}

          {statusMsg && (
            <div style={{ padding: '10px', borderRadius: '4px', fontSize: '12px', background: statusMsg.type === 'success' ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)', color: statusMsg.type === 'success' ? '#34d399' : '#fca5a5' }}>
              {statusMsg.text}
            </div>
          )}
        </div>

        {/* Right: Open Paper Positions & History */}
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase' }}>
            Live Open Paper Positions ({portfolio?.positions?.length || 0})
          </h3>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '8px' }}>Symbol</th>
                  <th style={{ padding: '8px' }}>Side</th>
                  <th style={{ padding: '8px' }}>Qty</th>
                  <th style={{ padding: '8px' }}>Entry</th>
                  <th style={{ padding: '8px' }}>Mark</th>
                  <th style={{ padding: '8px' }}>SL / TP</th>
                  <th style={{ padding: '8px' }}>Unrealized</th>
                  <th style={{ padding: '8px', textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {(portfolio?.positions || []).map(pos => (
                  <tr key={pos.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                    <td style={{ padding: '8px', fontWeight: 700 }}>{pos.symbol}</td>
                    <td style={{ padding: '8px', color: pos.side === 'BUY' ? '#10b981' : '#ef4444', fontWeight: 700 }}>{pos.side}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{pos.qty}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{pos.entryPrice}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)' }}>{pos.markPrice}</td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', fontSize: '11px' }}>
                      <span style={{ color: '#ef4444' }}>{pos.stopLoss}</span> / <span style={{ color: '#10b981' }}>{pos.takeProfit}</span>
                    </td>
                    <td style={{ padding: '8px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: pos.unrealizedPnl >= 0 ? '#10b981' : '#ef4444' }}>
                      {pos.unrealizedPnl >= 0 ? `+$${pos.unrealizedPnl}` : `-$${Math.abs(pos.unrealizedPnl)}`} ({pos.currentR}R)
                    </td>
                    <td style={{ padding: '8px', textAlign: 'right' }}>
                      <button onClick={() => handleClosePos(pos.id)} className="btn" style={{ padding: '3px 8px', fontSize: '11px' }}>
                        Close
                      </button>
                    </td>
                  </tr>
                ))}
                {(!portfolio?.positions || portfolio.positions.length === 0) && (
                  <tr>
                    <td colSpan={8} style={{ padding: '18px', textAlign: 'center', color: 'var(--text-muted)' }}>
                      No active paper positions. Auto-close SL/TP and auto-journal logging engage automatically when filled.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
