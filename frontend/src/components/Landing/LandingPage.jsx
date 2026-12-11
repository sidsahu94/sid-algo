import React, { useState } from 'react';
import { Icon } from '../Shell/Icons.jsx';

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
    a: 'Every manual or automated ticket passes 13 server-side gates—including worst-case fresh-quote sizing, stop-loss geometry, daily loss lockouts, NYSE holiday/early-close windows, and SHA-256 order fingerprinting.'
  },
  {
    q: 'Can I install SID ALGO as a standalone app?',
    a: 'Yes. SID ALGO ships as an installable Progressive Web App with adaptive layouts for 1440px desktop workstations and 375px mobile monitoring.'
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

  return (
    <div className="landing-shell">
      {/* Top Navigation */}
      <header style={{ borderBottom: '1px solid var(--border-color)', background: 'var(--bg-secondary)', position: 'sticky', top: 0, zIndex: 40 }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', minHeight: '60px', paddingTop: '8px', paddingBottom: '8px', gap: '12px', flexWrap: 'wrap' }}>
          <a href="#top" style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none', color: 'var(--text-main)' }}>
            <img src="/icon-192.png" width="28" height="28" alt="SID ALGO" style={{ height: '28px', width: '28px', objectFit: 'contain', borderRadius: '6px' }} />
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
                Open Terminal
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

      {/* Hero Section */}
      <section id="top" className="landing-container" style={{ paddingTop: '48px', paddingBottom: '48px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '32px', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <h1 style={{ fontSize: 'clamp(30px, 4vw, 44px)', lineHeight: 1.12, fontWeight: 600, letterSpacing: '-0.025em' }}>
            Point-in-time market structure and a 13-gate execution firewall
          </h1>
          <p style={{ fontSize: '15px', lineHeight: 1.6, color: 'var(--accent-silver)', maxWidth: '540px' }}>
            Analyze Crypto, Forex, Metals, and Equities with unified SMC/ORB confluence, zero-lookahead replay, and deterministic pre-trade risk enforcement in a paper-isolated workstation.
          </p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', paddingTop: '4px' }}>
            <button type="button" onClick={onExplorePlatform} className="btn btn-primary" style={{ minHeight: '40px', padding: '8px 20px', fontSize: '13px' }}>
              {authenticated && user ? 'Enter Workstation' : 'Explore Live Terminal'}
            </button>
            <button type="button" onClick={() => onNavigate(authenticated && user ? '/dashboard' : '/register')} className="btn" style={{ minHeight: '40px', padding: '8px 16px', fontSize: '13px' }}>
              {authenticated && user ? 'Control Centre' : 'Create Account'}
            </button>
          </div>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', paddingTop: '12px', borderTop: '1px solid var(--border-color)', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span>Paper sandbox default</span>
            <span>Explicit NO_TRADE restraint</span>
            <span>SHA-256 signal ledger</span>
          </div>
        </div>

        {/* Product Preview Moment: Live Desk Ticket & Risk Firewall */}
        <div className="card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px', background: 'var(--bg-secondary)', borderColor: 'var(--border-strong)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span className="mono" style={{ fontSize: '14px', fontWeight: 600 }}>BTCUSDT</span>
              <span className="mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>5m · PIT Closed</span>
            </div>
            <span className="badge badge-live">
              <span className="pulse-dot" />
              Firewall Pass
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
            <div style={{ padding: '8px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Entry</div>
              <div className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 600, marginTop: '2px' }}>47,873.70</div>
            </div>
            <div style={{ padding: '8px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '11px', color: 'var(--accent-red)' }}>Stop loss</div>
              <div className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 600, marginTop: '2px' }}>47,703.07</div>
            </div>
            <div style={{ padding: '8px 12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '11px', color: 'var(--accent-green)' }}>Target (2R)</div>
              <div className="mono" style={{ fontFamily: 'var(--font-mono)', fontSize: '14px', fontWeight: 600, marginTop: '2px' }}>48,214.96</div>
            </div>
          </div>

          <div style={{ padding: '12px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '6px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Confluence state</span>
              <span className="mono" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)', fontWeight: 600 }}>CONFIRMED · 74/100</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Max loss at stop</span>
              <span className="mono" style={{ fontFamily: 'var(--font-mono)' }}>$248.40 / $250.00</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Quote &amp; window</span>
              <span className="mono" style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent-green)' }}>Verified · In session</span>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="capabilities" className="landing-container" style={{ paddingTop: '24px', paddingBottom: '40px' }}>
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontSize: '12px', color: 'var(--accent-gold)', fontWeight: 500 }}>Platform capabilities</div>
          <h2 style={{ fontSize: '24px', fontWeight: 600, letterSpacing: '-0.015em', marginTop: '4px' }}>Research, risk sizing, and execution in one surface</h2>
        </div>
        <div className="responsive-2col">
          {[
            { title: 'Trading Workstation & Chart Canvas', desc: 'Resizable 3-pane layout with multi-timeframe overlays (EMA, VWAP, BOS/CHoCH, OB/FVG, ORB), drawing tools, and live L2 depth.' },
            { title: '13-Gate Pre-Trade Risk Firewall', desc: 'Server-side USD position sizing, conservative fresh-quote risk checks, daily drawdown lockouts, economic blackout vetoes, and a global kill switch.' },
            { title: 'Point-in-Time Backtesting & Time Machine', desc: 'Strict bar-by-bar replay with next-bar-open fills, spread/slippage modeling, 70/30 walk-forward validation, and CUSUM alpha drift monitoring.' },
            { title: 'Macro, Filings & 10/200 EMA Observer', desc: 'Live FRED real yields, DXY, CFTC positioning, SEC filings, and automated 10 EMA rejection / 200 EMA magnetic line alerts.' }
          ].map((c) => (
            <div key={c.title} className="card" style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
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
            <div style={{ fontSize: '12px', color: 'var(--accent-gold)', fontWeight: 500 }}>Multi-asset math</div>
            <h3 style={{ fontSize: '18px', fontWeight: 600 }}>Instrument-accurate contract sizing</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
              <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <strong style={{ fontWeight: 600 }}>Crypto</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>BTCUSDT, ETHUSDT, SOLUSDT, BNBUSDT, XRPUSDT + L2 depth</div>
              </div>
              <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <strong style={{ fontWeight: 600 }}>Forex</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>EURUSD, GBPUSD, USDJPY, AUDUSD + quote-to-USD conversion</div>
              </div>
              <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <strong style={{ fontWeight: 600 }}>Commodities</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>XAUUSD, XAGUSD with 100 oz/lot math and proxy labels</div>
              </div>
              <div style={{ padding: '12px', background: 'var(--bg-secondary)', borderRadius: '6px' }}>
                <strong style={{ fontWeight: 600 }}>Equities &amp; ETFs</strong>
                <div style={{ color: 'var(--text-muted)', marginTop: '4px' }}>SPY, QQQ, NVDA, TSLA, AAPL, MSFT, AMD + SEC filings</div>
              </div>
            </div>
          </div>

          <div id="security" className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ fontSize: '12px', color: 'var(--accent-cyan)', fontWeight: 500 }}>Security &amp; auditability</div>
            <h3 style={{ fontSize: '18px', fontWeight: 600 }}>Server isolation &amp; tamper-evident ledger</h3>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, color: 'var(--accent-silver)', paddingLeft: '18px' }}>
              <li>Salted <code>scrypt</code> password hashes with constant-time verification and <code>HttpOnly</code> session cookies.</li>
              <li>Broker API secrets encrypted at rest with AES-256-GCM—never stored in browser storage.</li>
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
                <span className="mono" style={{ color: 'var(--accent-cyan)', marginLeft: '12px' }}>{openFaq === idx ? '−' : '+'}</span>
              </button>
              {openFaq === idx && (
                <p style={{ marginTop: '8px', fontSize: '13px', lineHeight: 1.55, color: 'var(--accent-silver)' }}>{item.a}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      <footer style={{ borderTop: '1px solid var(--border-color)', padding: '20px 24px', background: 'var(--bg-secondary)' }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', fontSize: '12px', color: 'var(--text-muted)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <img src="/icon-192.png" width="24" height="24" alt="SID ALGO" style={{ height: '24px', width: '24px', borderRadius: '4px' }} />
            <span>SID ALGO · Quantitative Research &amp; Risk Workstation</span>
          </div>
          <span>Paper sandbox by default · Verify live market feeds before trading</span>
        </div>
      </footer>
    </div>
  );
}
