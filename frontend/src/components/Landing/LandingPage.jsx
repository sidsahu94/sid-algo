import React, { useState, useEffect } from 'react';
import { AmbientHorizonCanvas, AssetEmblem, Icon } from '../Shell/Icons.jsx';

const PREVIEW_SYMBOLS = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'XAGUSD', 'EURUSD'];

const MARKET_ROWS = [
  { group: 'Crypto Spot & Perp', symbols: 'BTCUSDT, ETHUSDT, SOLUSDT, BNBUSDT, XRPUSDT', math: '1.0x multiplier, L2 depth, live exchange Bid x Ask footprint' },
  { group: 'Forex Majors', symbols: 'EURUSD, GBPUSD, USDJPY, AUDUSD', math: 'Quote-to-USD FX conversion with pip and spread sizing' },
  { group: 'Commodities', symbols: 'XAUUSD, XAGUSD, WTI, BRENT', math: 'Contract multipliers (100 oz/lot) with session status tagging' },
  { group: 'Indices & Equities', symbols: 'SPX500, NAS100, SPY, QQQ, NVDA, TSLA, AAPL', math: 'NYSE session gating, early close detection, SEC filings lookup' }
];

const FAQS = [
  {
    q: 'Does SID ALGO execute real-money trades automatically?',
    a: 'No. SID ALGO defaults to ANALYSIS_ONLY and PAPER isolation with live broker routing locked. Automated paper execution and external live routing require explicit operator authorization and server-side credentials.'
  },
  {
    q: 'How does SID ALGO verify market prices and prevent look-ahead?',
    a: 'Every symbol tracks source, quote timestamp, gap continuity, and session state (LIVE, DELAYED, STALE, CLOSED, or OFFLINE). Point-in-time evaluation freezes closed bars via PITView so backtests match live execution.'
  },
  {
    q: 'How does the Risk Firewall protect against oversized or stale orders?',
    a: 'Every manual or automated ticket passes 13 server-side gates including worst-case fresh-quote sizing, stop-loss geometry, daily loss lockouts, NYSE holiday windows, and SHA-256 order fingerprinting.'
  },
  {
    q: 'Can I install SID ALGO as a standalone app?',
    a: 'Yes. SID ALGO ships as an installable Progressive Web App with adaptive layouts for 1440px desktop workstations and 375px mobile screens.'
  }
];

export function LandingPage({
  theme,
  onToggleTheme,
  authenticated,
  user,
  onNavigate,
  onExplorePlatform,
  onInstallApp,
  canInstallPwa
}) {
  const [openFaq, setOpenFaq] = useState(0);
  const [previewSymbol, setPreviewSymbol] = useState('XAUUSD');
  const [watchlistRows, setWatchlistRows] = useState([]);
  const [liveAnalysis, setLiveAnalysis] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadPreview = async () => {
      try {
        const [wlRes, anRes] = await Promise.all([
          fetch('/api/watchlist').then((r) => (r.ok ? r.json() : null)).catch(() => null),
          fetch(`/api/analysis/${encodeURIComponent(previewSymbol)}?timeframe=5m`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        ]);
        if (!active) return;
        if (Array.isArray(wlRes?.data)) setWatchlistRows(wlRes.data);
        if (anRes?.data) setLiveAnalysis(anRes.data);
      } finally {
        if (active) setPreviewLoading(false);
      }
    };
    loadPreview();
    const timer = setInterval(loadPreview, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [previewSymbol]);

  const activeRow = watchlistRows.find((w) => w.symbol === previewSymbol) || null;
  const prec = activeRow?.pricePrecision ?? (previewSymbol === 'EURUSD' ? 5 : 2);
  const livePrice = activeRow?.price ?? liveAnalysis?.currentPrice ?? null;
  const spreadAbs = activeRow?.ask != null && activeRow?.bid != null ? Math.abs(activeRow.ask - activeRow.bid) : null;
  const regimeLabel = liveAnalysis?.regime?.state || liveAnalysis?.emaObserver?.regime || null;
  const setupStatus = liveAnalysis?.decisionSummary?.tradeDecision?.status || liveAnalysis?.signal?.state || null;
  const ema10Val = liveAnalysis?.indicators?.ema10 ?? null;
  const ema200Val = liveAnalysis?.indicators?.ema200 ?? null;
  const updatedStr = activeRow?.timestamp ? new Date(activeRow.timestamp).toLocaleTimeString() : null;

  return (
    <div className="landing-shell">
      {/* Top Navigation (Frosted Glass Sticky Header) */}
      <header style={{ borderBottom: '1px solid var(--border-color)', background: 'var(--glass-bg)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)', position: 'sticky', top: 0, zIndex: 40 }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '60px', paddingTop: '8px', paddingBottom: '8px', gap: '12px', flexWrap: 'wrap' }}>
          <a href="#top" style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none', color: 'var(--text-main)' }}>
            <img src="/icon-192.png" width="28" height="28" alt="SID ALGO" style={{ height: '28px', width: '28px', objectFit: 'contain', borderRadius: '3px' }} />
            <span style={{ fontSize: '14px', fontWeight: 600, letterSpacing: '-0.01em' }}>SID ALGO</span>
          </a>

          <nav aria-label="Landing sections" className="nav-scroll-desktop" style={{ display: 'flex', gap: '24px', fontSize: '13px', color: 'var(--accent-silver)', alignItems: 'center' }}>
            <a href="#capabilities" style={{ color: 'inherit', textDecoration: 'none' }}>Capabilities</a>
            <a href="#architecture" style={{ color: 'inherit', textDecoration: 'none' }}>Data &amp; Risk</a>
            <a href="#security" style={{ color: 'inherit', textDecoration: 'none' }}>Security</a>
            <button type="button" onClick={() => onNavigate('/help')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '13px', touchAction: 'manipulation' }}>Help Guide</button>
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto' }}>
            <button
              type="button"
              onClick={onToggleTheme}
              className="btn"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              style={{ padding: '4px 8px' }}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
            </button>
            {canInstallPwa && (
              <button type="button" onClick={onInstallApp} className="btn btn-gold hide-on-mobile" style={{ fontSize: '12px' }}>
                Install App
              </button>
            )}
            {authenticated && user ? (
              <button type="button" onClick={() => onNavigate('/dashboard')} className="btn btn-primary" style={{ fontSize: '12px' }}>
                Open Workstation
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('/login')}
                  style={{ background: 'none', border: 'none', color: 'var(--accent-silver)', fontSize: '13px', fontWeight: 500, cursor: 'pointer', padding: '6px 8px', touchAction: 'manipulation' }}
                >
                  Sign in
                </button>
                <button type="button" onClick={() => onNavigate('/register')} className="btn btn-primary" style={{ fontSize: '12px' }}>
                  Get Started
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
      {/* Hero Section */}
      <section id="top" className="sid-band-petrol" style={{ borderBottom: '1px solid var(--border-color)', position: 'relative' }}>
      <AmbientHorizonCanvas accentColor="#00C987" />
      <div className="landing-container" style={{ position: 'relative', zIndex: 1, paddingTop: '44px', paddingBottom: '44px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '32px', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="sid-eyebrow">SID ALGO · THE INSTITUTIONAL EDGE</div>
          <h1 style={{ fontSize: 'clamp(28px, 4vw, 44px)', lineHeight: 1.1, fontWeight: 600, letterSpacing: '-0.025em' }}>
            Disciplined market intelligence, structural clarity, and enforced risk limits
          </h1>
          <p style={{ fontSize: '15px', lineHeight: 1.6, color: 'var(--accent-silver)', maxWidth: '540px' }}>
            Monitor live crypto, metals, forex, and equity flows alongside automated 10 EMA + 200 EMA Magnetic Line observations. Inspect orderflow footprint, Kronos K-line continuation, point-in-time backtesting, and strict 13-gate risk controls in one unified terminal.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '4px' }}>
            <button type="button" onClick={onExplorePlatform} className="btn btn-primary" style={{ minHeight: '42px', padding: '8px 20px', fontSize: '13px' }}>
              {authenticated && user ? 'Open Workstation' : 'Explore Live Workspace'}
            </button>
            <button type="button" onClick={() => onNavigate(authenticated && user ? '/dashboard' : '/register')} className="btn" style={{ minHeight: '42px', padding: '8px 16px', fontSize: '13px' }}>
              {authenticated && user ? 'Control Centre' : 'Create Account'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', paddingTop: '12px', borderTop: '1px solid var(--border-color)', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span>Paper sandbox default</span>
            <span>Real-time provider feeds</span>
            <span>SHA-256 signal ledger</span>
          </div>
        </div>

        {/* Live Product Preview Powered by Real Server Telemetry */}
        <div className={`panel ${previewSymbol === 'XAUUSD' ? 'rim-gold' : 'rim-teal'}`} style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', background: 'var(--bg-petrol)', borderRadius: 'var(--radius-sm)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border-color)', paddingBottom: '10px' }}>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
              <AssetEmblem symbol={previewSymbol} size={22} />
              {PREVIEW_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setPreviewSymbol(sym)}
                  className={previewSymbol === sym ? 'btn btn-primary' : 'btn'}
                  style={{ minHeight: '26px', padding: '2px 8px', fontSize: '11px' }}
                >
                  {sym}
                </button>
              ))}
            </div>
            <span className={`badge ${activeRow?.dataMode === 'LIVE' ? 'badge-live' : 'badge-synthetic'}`}>
              {activeRow?.dataMode || (previewLoading ? 'LOADING' : 'SYNCING')}
            </span>
          </div>

          {previewLoading && livePrice === null ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div className="skeleton" style={{ height: '42px', width: '100%' }} />
              <div className="skeleton" style={{ height: '72px', width: '100%' }} />
            </div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <div style={{ padding: '10px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Live feed price ({previewSymbol})</div>
                  <div className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '18px', fontWeight: 600, marginTop: '2px' }}>
                    {livePrice !== null ? Number(livePrice).toFixed(prec) : 'Awaiting tick'}
                  </div>
                </div>
                <div style={{ padding: '10px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px' }}>
                  <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Bid / Ask spread &amp; time</div>
                  <div className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '13px', fontWeight: 600, marginTop: '4px' }}>
                    {spreadAbs !== null ? spreadAbs.toFixed(prec) : '--'} · {updatedStr || '--'}
                  </div>
                </div>
              </div>

              <div style={{ padding: '12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Setup / observation status</span>
                  <span className="mono" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)', fontWeight: 600 }}>
                    {setupStatus || 'ANALYZING'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--text-muted)' }}>10 EMA / 200 EMA (5m)</span>
                  <span className="mono" style={{ fontFamily: 'var(--font-mono)' }}>
                    {ema10Val !== null ? Number(ema10Val).toFixed(prec) : '--'} / {ema200Val !== null ? Number(ema200Val).toFixed(prec) : 'Warming'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span style={{ color: 'var(--text-muted)' }}>Market regime &amp; provider</span>
                  <span className="mono" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-gold)' }}>
                    {regimeLabel || 'Evaluating'} · {activeRow?.source || 'Verified Feed'}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
      </section>

      {/* Capabilities — Architectural Editorial Ledger */}
      <section id="capabilities" className="landing-container" style={{ paddingTop: '36px', paddingBottom: '40px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px', marginBottom: '20px', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
          <div>
            <div className="sid-eyebrow">Platform Architecture</div>
            <h2 style={{ fontSize: 'clamp(20px, 2.4vw, 26px)', fontWeight: 600, letterSpacing: '-0.02em', marginTop: '4px' }}>Simple on the surface, institutional underneath</h2>
          </div>
          <span className="mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>ZERO LOOKAHEAD · AES-256-GCM · SHA-256</span>
        </div>
        <div className="responsive-2col" style={{ gap: '0', border: '1px solid var(--border-color)', borderRadius: '4px', background: 'var(--bg-secondary)', overflow: 'hidden' }}>
          {[
            { num: '01', tag: 'CHARTING & FLOW', title: 'Interactive Chart & Orderflow Footprint', desc: 'Clean candlestick workspace by default with optional overlays: Live Bid x Ask Footprint clusters, Kronos K-line continuation forecast, SMC/ORB levels, and persistent drawing tools.' },
            { num: '02', tag: 'RISK ENGINE', title: '13-Gate Pre-Trade Risk Firewall', desc: 'Server-side USD position sizing, conservative fresh-quote risk checks, daily drawdown lockouts, economic blackout vetoes, and a global kill switch.' },
            { num: '03', tag: 'VALIDATION', title: 'Point-in-Time Backtesting & Time Machine', desc: 'Strict bar-by-bar replay with next-bar-open fills, spread/slippage modeling, 70/30 walk-forward validation, and CUSUM alpha drift monitoring.' },
            { num: '04', tag: 'INTELLIGENCE', title: 'Macro, Filings & 10/200 EMA Observer', desc: 'Live FRED real yields, DXY, CFTC positioning, SEC filings, and automated 10 EMA rejection / 200 EMA magnetic line alerts.' }
          ].map((c, idx) => (
            <div key={c.title} style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: '8px', background: idx % 2 === 0 ? 'var(--bg-primary)' : 'var(--bg-secondary)', borderBottom: idx < 2 ? '1px solid var(--border-color)' : 'none', borderRight: idx % 2 === 0 ? '1px solid var(--border-color)' : 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px', fontFamily: 'var(--font-mono)' }}>
                <span style={{ color: 'var(--accent-gold)', fontWeight: 600 }}>{c.num}</span>
                <span style={{ color: 'var(--accent-cyan)', letterSpacing: '0.04em' }}>{c.tag}</span>
              </div>
              <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)' }}>{c.title}</h3>
              <p style={{ fontSize: '13px', lineHeight: 1.55, color: 'var(--accent-silver)' }}>{c.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Supported Markets & Security */}
      <section id="architecture" className="landing-container" style={{ paddingTop: '16px', paddingBottom: '40px' }}>
        <div className="responsive-2col">
          <div className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: '12px', color: 'var(--accent-gold)', fontWeight: 500 }}>Multi-asset coverage</div>
            <h3 style={{ fontSize: '18px', fontWeight: 600 }}>Instrument-accurate contract specifications</h3>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table" style={{ fontSize: '12px' }}>
                <thead>
                  <tr><th>Asset Class</th><th>Instruments</th><th>Handling</th></tr>
                </thead>
                <tbody>
                  {MARKET_ROWS.map((row) => (
                    <tr key={row.group}>
                      <td><strong style={{ fontWeight: 600 }}>{row.group}</strong></td>
                      <td className="mono">{row.symbols}</td>
                      <td style={{ color: 'var(--text-muted)' }}>{row.math}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div id="security" className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: '12px', color: 'var(--accent-cyan)', fontWeight: 500 }}>Security &amp; auditability</div>
            <h3 style={{ fontSize: '18px', fontWeight: 600 }}>Server isolation &amp; tamper-evident ledger</h3>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, color: 'var(--accent-silver)', paddingLeft: '18px' }}>
              <li>Salted <code>scrypt</code> password hashes with constant-time verification and <code>HttpOnly</code> session cookies.</li>
              <li>Broker API secrets encrypted at rest with AES-256-GCM, never stored in browser storage.</li>
              <li>Server-authoritative bid/ask execution fills reject client-supplied fill prices.</li>
              <li>Cryptographic SHA-256 signal transition ledger and audit logs for full incident replay.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="landing-container" style={{ paddingTop: '12px', paddingBottom: '48px' }}>
        <h2 style={{ fontSize: '20px', fontWeight: 600, marginBottom: '12px' }}>Frequently asked questions</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {FAQS.map((item, idx) => (
            <div key={item.q} className="card" style={{ padding: '12px 16px' }}>
              <button
                type="button"
                aria-expanded={openFaq === idx}
                onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', touchAction: 'manipulation' }}
              >
                <span>{item.q}</span>
                <span className="mono" style={{ color: 'var(--accent-cyan)', marginLeft: '12px' }}>{openFaq === idx ? '-' : '+'}</span>
              </button>
              {openFaq === idx && (
                <p style={{ marginTop: '8px', fontSize: '13px', lineHeight: 1.55, color: 'var(--accent-silver)' }}>{item.a}</p>
              )}
            </div>
          ))}
        </div>
      </section>
      </main>

      <footer style={{ borderTop: '1px solid var(--border-color)', padding: '20px 24px', background: 'var(--bg-secondary)' }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <img src="/icon-192.png" width="24" height="24" alt="SID ALGO" style={{ height: '24px', width: '24px', borderRadius: '3px' }} />
            <span>SID ALGO: Quantitative Research &amp; Risk Workstation</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            <a
              href="/terms"
              onClick={(e) => { e.preventDefault(); onNavigate('/terms'); }}
              style={{ color: 'var(--accent-silver)', textDecoration: 'none', fontSize: '12px' }}
            >
              Terms of Service
            </a>
            <a
              href="/privacy"
              onClick={(e) => { e.preventDefault(); onNavigate('/privacy'); }}
              style={{ color: 'var(--accent-silver)', textDecoration: 'none', fontSize: '12px' }}
            >
              Privacy Policy
            </a>
            <span>Paper sandbox by default</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
