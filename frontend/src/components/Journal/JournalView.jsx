import React, { useState } from 'react';

export function JournalView() {
  const [trades, setTrades] = useState([
    {
      id: 1,
      symbol: 'BTCUSDT',
      side: 'BUY',
      entryPrice: 65000,
      exitPrice: 66500,
      pnl: 750,
      rMultiple: 3.0,
      quality: { quadrant: 'DESERVED_WIN', processGrade: 'GOOD_PROCESS' },
      mistakes: []
    },
    {
      id: 2,
      symbol: 'XAUUSD',
      side: 'BUY',
      entryPrice: 2350,
      exitPrice: 2345,
      pnl: -250,
      rMultiple: -1.0,
      quality: { quadrant: 'BAD_BEAT', processGrade: 'GOOD_PROCESS' },
      mistakes: []
    },
    {
      id: 3,
      symbol: 'EURUSD',
      side: 'SELL',
      entryPrice: 1.0850,
      exitPrice: 1.0820,
      pnl: 300,
      rMultiple: 1.5,
      quality: { quadrant: 'LUCKY_WIN', processGrade: 'POOR_PROCESS' },
      mistakes: ['MOVED_SL', 'CHASED_MARKET']
    },
    {
      id: 4,
      symbol: 'ETHUSDT',
      side: 'BUY',
      entryPrice: 3500,
      exitPrice: 3420,
      pnl: -400,
      rMultiple: -2.0,
      quality: { quadrant: 'DESERVED_LOSS', processGrade: 'POOR_PROCESS' },
      mistakes: ['OVERLEVERAGED', 'REVENGE_TRADE']
    }
  ]);

  const [filterQuadrant, setFilterQuadrant] = useState('ALL');

  const filteredTrades = filterQuadrant === 'ALL' ? trades : trades.filter(t => t.quality?.quadrant === filterQuadrant);

  const quadrants = {
    DESERVED_WIN: trades.filter(t => t.quality?.quadrant === 'DESERVED_WIN').length,
    BAD_BEAT: trades.filter(t => t.quality?.quadrant === 'BAD_BEAT').length,
    LUCKY_WIN: trades.filter(t => t.quality?.quadrant === 'LUCKY_WIN').length,
    DESERVED_LOSS: trades.filter(t => t.quality?.quadrant === 'DESERVED_LOSS').length
  };

  const handleExportCSV = () => {
    const headers = ['id,symbol,side,entryPrice,exitPrice,pnl,rMultiple,quadrant,mistakes'];
    const rows = trades.map(t => `${t.id},${t.symbol},${t.side},${t.entryPrice},${t.exitPrice},${t.pnl},${t.rMultiple},${t.quality?.quadrant},"${(t.mistakes || []).join(';')}"`);
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', 'trade_journal.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: '20px', gap: '20px', background: 'var(--bg-primary)', overflowY: 'auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
        <div>
          <h2 style={{ fontSize: '18px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Trade Journal & Behavioral Analytics
          </h2>
          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            2x2 Skill vs Luck Quadrants, Mistake Taxonomy, and Tilt Prevention
          </span>
        </div>
        <button
          onClick={handleExportCSV}
          style={{ padding: '8px 16px', background: 'var(--accent-cyan)', color: '#000', border: 'none', borderRadius: '4px', fontWeight: 700, cursor: 'pointer' }}
        >
          Export CSV
        </button>
      </div>

      {/* 2x2 Skill vs Luck Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
        <div
          onClick={() => setFilterQuadrant('DESERVED_WIN')}
          style={{ padding: '16px', background: 'rgba(16, 185, 129, 0.1)', border: '1px solid #10b981', borderRadius: '6px', cursor: 'pointer' }}
        >
          <div style={{ fontSize: '11px', color: '#10b981', fontWeight: 700 }}>GOOD PROCESS + GOOD RESULT</div>
          <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>Deserved Win ({quadrants.DESERVED_WIN})</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Skill execution rewarded. Positive feedback loop.</div>
        </div>

        <div
          onClick={() => setFilterQuadrant('BAD_BEAT')}
          style={{ padding: '16px', background: 'rgba(59, 130, 246, 0.1)', border: '1px solid #3b82f6', borderRadius: '6px', cursor: 'pointer' }}
        >
          <div style={{ fontSize: '11px', color: '#3b82f6', fontWeight: 700 }}>GOOD PROCESS + BAD RESULT</div>
          <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>Bad Beat / Variance ({quadrants.BAD_BEAT})</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Disciplined trade; acceptable market cost of doing business.</div>
        </div>

        <div
          onClick={() => setFilterQuadrant('LUCKY_WIN')}
          style={{ padding: '16px', background: 'rgba(245, 158, 11, 0.1)', border: '1px solid #f59e0b', borderRadius: '6px', cursor: 'pointer' }}
        >
          <div style={{ fontSize: '11px', color: '#f59e0b', fontWeight: 700 }}>BAD PROCESS + GOOD RESULT</div>
          <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>Dangerous Habit ({quadrants.LUCKY_WIN})</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Profitable outcome reinforces flawed execution habits.</div>
        </div>

        <div
          onClick={() => setFilterQuadrant('DESERVED_LOSS')}
          style={{ padding: '16px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid #ef4444', borderRadius: '6px', cursor: 'pointer' }}
        >
          <div style={{ fontSize: '11px', color: '#ef4444', fontWeight: 700 }}>BAD PROCESS + BAD RESULT</div>
          <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '4px' }}>Deserved Loss ({quadrants.DESERVED_LOSS})</div>
          <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>Discipline failure and rule violation penalized.</div>
        </div>
      </div>

      {/* Trade Log Table */}
      <div className="card" style={{ flex: 1 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
          <h3 style={{ fontSize: '13px', fontWeight: 700, textTransform: 'uppercase' }}>
            Trades History {filterQuadrant !== 'ALL' && `(${filterQuadrant})`}
          </h3>
          {filterQuadrant !== 'ALL' && (
            <button
              onClick={() => setFilterQuadrant('ALL')}
              style={{ fontSize: '11px', background: 'transparent', color: 'var(--accent-cyan)', border: 'none', cursor: 'pointer' }}
            >
              Clear Filter
            </button>
          )}
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px', textAlign: 'left' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid var(--border-color)', color: 'var(--text-muted)' }}>
              <th style={{ padding: '8px' }}>ID</th>
              <th style={{ padding: '8px' }}>Symbol</th>
              <th style={{ padding: '8px' }}>Side</th>
              <th style={{ padding: '8px' }}>Entry</th>
              <th style={{ padding: '8px' }}>Exit</th>
              <th style={{ padding: '8px' }}>PnL</th>
              <th style={{ padding: '8px' }}>R-Multiple</th>
              <th style={{ padding: '8px' }}>Quadrant</th>
              <th style={{ padding: '8px' }}>Mistakes</th>
            </tr>
          </thead>
          <tbody>
            {filteredTrades.map(t => (
              <tr key={t.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                <td style={{ padding: '8px' }}>#{t.id}</td>
                <td style={{ padding: '8px', fontWeight: 600 }}>{t.symbol}</td>
                <td style={{ padding: '8px', color: t.side === 'BUY' ? '#10b981' : '#ef4444' }}>{t.side}</td>
                <td style={{ padding: '8px' }}>{t.entryPrice}</td>
                <td style={{ padding: '8px' }}>{t.exitPrice}</td>
                <td style={{ padding: '8px', color: t.pnl >= 0 ? '#10b981' : '#ef4444' }}>${t.pnl}</td>
                <td style={{ padding: '8px', fontWeight: 700, color: t.rMultiple >= 0 ? '#10b981' : '#ef4444' }}>
                  {t.rMultiple >= 0 ? `+${t.rMultiple}` : t.rMultiple} R
                </td>
                <td style={{ padding: '8px' }}>
                  <span className="badge" style={{ background: 'var(--bg-secondary)', fontSize: '10px' }}>
                    {t.quality?.quadrant}
                  </span>
                </td>
                <td style={{ padding: '8px', color: '#f59e0b', fontSize: '11px' }}>
                  {(t.mistakes || []).join(', ') || 'None'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
