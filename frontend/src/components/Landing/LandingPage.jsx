import React, { useState } from 'react';

const FAQS = [
  {
    q: 'Does SID ALGO execute real-money trades automatically?',
    a: 'No. SID ALGO defaults to ANALYSIS ONLY / PAPER simulation with live external broker execution locked. Automated paper execution and external live routing require explicit operator authorization and server-side broker credentials.'
  },
  {
    q: 'How does SID ALGO ensure live market prices are authentic?',
    a: 'Every symbol tracks source, quote timestamp, gap continuity, outlier filters, and market session state (`LIVE`, `DELAYED`, `STALE`, `CLOSED`, or `OFFLINE`). Closed or stale feeds automatically block automated execution rather than fabricating prices.'
  },
  {
    q: 'Can I install SID ALGO on Windows, macOS, Android, or iPhone?',
    a: 'Yes. SID ALGO is engineered as a standalone Progressive Web App (PWA) with an offline shell, adaptive desktop/tablet/mobile layouts, and safe update prompts.'
  },
  {
    q: 'How is AI analysis kept transparent and verifiable?',
    a: 'Every analysis output reports exact supporting evidence, opposing contradictions, missing factors, invalidation rules, and data timestamps/sources, allowing NO_TRADE conclusions whenever structure or data quality is insufficient.'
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
      <header style={{ borderBottom: '1px solid var(--border-color)', background: 'rgba(16, 19, 22, 0.9)', backdropFilter: 'blur(10px)', position: 'sticky', top: 0, zIndex: 40 }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: '64px', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img src="/logo-sid-algo.png" alt="SID ALGO" style={{ height: '38px', width: 'auto', objectFit: 'contain', borderRadius: '5px' }} />
          </div>

          <nav aria-label="Landing sections" className="nav-scroll-desktop" style={{ display: 'flex', gap: '20px', fontSize: '13px', color: 'var(--accent-silver)' }}>
            <a href="#capabilities" style={{ color: 'inherit', textDecoration: 'none' }}>Capabilities</a>
            <a href="#architecture" style={{ color: 'inherit', textDecoration: 'none' }}>Data &amp; Risk</a>
            <a href="#security" style={{ color: 'inherit', textDecoration: 'none' }}>Security</a>
            <button type="button" onClick={() => onNavigate('/help')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '13px' }}>Help Guide</button>
          </nav>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" onClick={onToggleTheme} className="btn" style={{ padding: '6px 10px', fontSize: '11px' }}>
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
            {canInstallPwa && (
              <button type="button" onClick={onInstallApp} className="btn btn-gold" style={{ fontSize: '11px' }}>
                Install App
              </button>
            )}
            {authenticated && user ? (
              <button type="button" onClick={() => onNavigate('/dashboard')} className="btn btn-primary">
                Open Control Centre →
              </button>
            ) : (
              <>
                <button type="button" onClick={() => onNavigate('/login')} className="btn">Login</button>
                <button type="button" onClick={() => onNavigate('/register')} className="btn btn-primary">Get Started</button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="landing-container" style={{ paddingTop: '56px', paddingBottom: '52px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '36px', alignItems: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', alignSelf: 'flex-start', padding: '5px 11px', borderRadius: '4px', background: 'rgba(214, 180, 106, 0.1)', border: '1px solid rgba(214, 180, 106, 0.3)', color: 'var(--accent-gold)', fontSize: '11px', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase' }}>
            SID ALGO · Quantitative Intelligence
          </div>
          <h1 style={{ fontSize: 'clamp(30px, 4.5vw, 48px)', lineHeight: 1.1, fontWeight: 800, letterSpacing: '-0.02em' }}>
            Trade with Intelligence.{' '}
            <span style={{ color: 'var(--accent-cyan)' }}>Execute with Precision.</span>
          </h1>
          <p style={{ fontSize: '16px', lineHeight: 1.6, color: 'var(--accent-silver)', maxWidth: '580px' }}>
            A unified quantitative workstation combining real-time multi-asset market streams, Smart Money &amp; technical structure analysis, point-in-time backtesting, and a 13-gate Risk Firewall—with zero fabricated market prices.
          </p>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '6px' }}>
            <button type="button" onClick={() => onNavigate(authenticated && user ? '/dashboard' : '/register')} className="btn btn-primary" style={{ padding: '11px 20px', fontSize: '13px' }}>
              {authenticated && user ? 'Enter Workstation' : 'Get Started Free'}
            </button>
            <button type="button" onClick={() => onNavigate('/login')} className="btn" style={{ padding: '11px 18px', fontSize: '13px' }}>
              Sign In
            </button>
            <button type="button" onClick={onExplorePlatform} className="btn btn-gold" style={{ padding: '11px 18px', fontSize: '13px' }}>
              Explore Live Platform
            </button>
          </div>
          <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap', paddingTop: '10px', borderTop: '1px solid var(--border-color)', fontSize: '12px', color: 'var(--text-muted)' }}>
            <span>• Real-Time Crypto, FX, Metals &amp; Equities</span>
            <span>• Explicit NO_TRADE Restraint</span>
            <span>• Paper Sandbox Default</span>
          </div>
        </div>

        {/* Institutional Brand & Architecture Card */}
        <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px', background: 'linear-gradient(160deg, var(--bg-card), var(--bg-secondary))' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)', paddingBottom: '14px' }}>
            <img src="/logo-sid-algo.png" alt="SID ALGO Emblem" style={{ height: '72px', width: 'auto', objectFit: 'contain', borderRadius: '8px' }} />
            <span className="badge badge-live">LIVE ARCHITECTURE</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', fontSize: '12px' }}>
            <div style={{ padding: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 700 }}>MARKET DECISION ENGINE</div>
              <div style={{ marginTop: '4px', color: 'var(--text-main)', fontWeight: 600 }}>BOS · CHoCH · OB · FVG · MTF</div>
              <div style={{ marginTop: '3px', fontSize: '11px', color: 'var(--text-muted)' }}>Transparent supporting vs contradicting factors.</div>
            </div>
            <div style={{ padding: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '10px', color: 'var(--accent-cyan)', fontWeight: 700 }}>RISK FIREWALL</div>
              <div style={{ marginTop: '4px', color: 'var(--text-main)', fontWeight: 600 }}>13-Gate Pre-Trade Control</div>
              <div style={{ marginTop: '3px', fontSize: '11px', color: 'var(--text-muted)' }}>Enforces SL, R:R floor, FX sizing &amp; Kill Switch.</div>
            </div>
            <div style={{ padding: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '10px', color: 'var(--accent-silver)', fontWeight: 700 }}>BACKTEST &amp; REPLAY</div>
              <div style={{ marginTop: '4px', color: 'var(--text-main)', fontWeight: 600 }}>Zero Lookahead PIT</div>
              <div style={{ marginTop: '3px', fontSize: '11px', color: 'var(--text-muted)' }}>70/30 OOS walk-forward, spread &amp; slippage.</div>
            </div>
            <div style={{ padding: '12px', background: 'var(--bg-primary)', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
              <div style={{ fontSize: '10px', color: 'var(--accent-green)', fontWeight: 700 }}>DATA TRANSPARENCY</div>
              <div style={{ marginTop: '4px', color: 'var(--text-main)', fontWeight: 600 }}>Strict Feed Verification</div>
              <div style={{ marginTop: '3px', fontSize: '11px', color: 'var(--text-muted)' }}>Labels LIVE, DELAYED, STALE &amp; CLOSED accurately.</div>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities Grid */}
      <section id="capabilities" className="landing-container" style={{ paddingTop: '32px', paddingBottom: '44px' }}>
        <div style={{ marginBottom: '20px' }}>
          <div style={{ fontSize: '11px', color: 'var(--accent-gold)', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase' }}>Platform Capabilities</div>
          <h2 style={{ fontSize: '26px', fontWeight: 800, marginTop: '4px' }}>Institutional Workflow, End to End</h2>
        </div>
        <div className="responsive-3col">
          {[
            { title: 'AI Intelligence Workspace', desc: 'Regime classification, liquidity sweeps, OB/FVG mapping, MTF alignment, entry/SL/TP reasoning, invalidation rules & no-trade restraint.' },
            { title: '3-Panel Trading Workstation', desc: 'Resizable and collapsible Watchlist, Advanced Canvas Chart with drawing tools, and AI Decision Panel plus a live Positions Drawer below.' },
            { title: 'Algorithmic Strategy Lab', desc: 'Configure entry/stop/take-profit rules, validate logic, execute 70/30 Walk-Forward tests, Monte Carlo risk & CUSUM alpha drift monitoring.' },
            { title: '13-Gate Risk Management', desc: 'Server-side USD position sizing, max loss per trade, daily loss budget, blackout embargoes, and one-click Emergency Kill Switch.' },
            { title: 'Macro & News Impact Engine', desc: 'Live FRED real yields (DFII10), DXY, CFTC gold positioning, SEC filings, and historical +15m/+30m/+60m economic surprise impact.' },
            { title: 'Cross-Device Installable PWA', desc: 'Adaptive workspaces tuned separately for Desktop terminals, Tablet split views, and Mobile monitoring with bottom navigation.' }
          ].map((c) => (
            <div key={c.title} className="card" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, color: 'var(--accent-cyan)' }}>{c.title}</h3>
              <p style={{ fontSize: '13px', lineHeight: 1.55, color: 'var(--accent-silver)' }}>{c.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Supported Markets & Data Architecture */}
      <section id="architecture" className="landing-container" style={{ paddingTop: '20px', paddingBottom: '44px' }}>
        <div className="responsive-2col">
          <div className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '11px', color: 'var(--accent-gold)', fontWeight: 700, textTransform: 'uppercase' }}>Supported Market Categories</div>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>Multi-Asset Precision Math</h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px' }}>
              <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><strong>Crypto</strong><div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>BTCUSDT, ETHUSDT, SOLUSDT, BNBUSDT, XRPUSDT + L2 depth</div></div>
              <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><strong>Forex</strong><div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>EURUSD, GBPUSD, USDJPY, AUDUSD + quote-to-USD FX conversion</div></div>
              <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><strong>Commodities</strong><div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>XAUUSD, XAGUSD (100 oz/lot math &amp; explicit COMEX proxy labels)</div></div>
              <div style={{ padding: '10px', background: 'var(--bg-secondary)', borderRadius: '5px' }}><strong>Equities &amp; Indices</strong><div style={{ color: 'var(--text-muted)', marginTop: '2px' }}>SPY, QQQ, NVDA, TSLA, AAPL, MSFT, AMD + SEC filings</div></div>
            </div>
          </div>

          <div id="security" className="card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '11px', color: 'var(--accent-cyan)', fontWeight: 700, textTransform: 'uppercase' }}>Security &amp; Transparency</div>
            <h3 style={{ fontSize: '18px', fontWeight: 700 }}>Zero-Fake Law &amp; Server Isolation</h3>
            <ul style={{ fontSize: '13px', lineHeight: 1.7, color: 'var(--accent-silver)', paddingLeft: '18px' }}>
              <li>Salted <code>scrypt</code> password hashes + constant-time verification and <code>HttpOnly</code> cookies.</li>
              <li>Exchange API secrets encrypted at rest with <strong>AES-256-GCM</strong>—never stored in browser localStorage.</li>
              <li>Server-authoritative bid/ask execution fills reject client-manipulated fill prices.</li>
              <li>Cryptographic SHA-256 signal transition ledger and full audit logs for incident reconstruction.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="landing-container" style={{ paddingTop: '12px', paddingBottom: '54px' }}>
        <h2 style={{ fontSize: '22px', fontWeight: 800, marginBottom: '14px' }}>Frequently Asked Questions</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {FAQS.map((item, idx) => (
            <div key={item.q} className="card" style={{ padding: '14px 16px' }}>
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? -1 : idx)}
                style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: '14px', fontWeight: 700, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span>{item.q}</span>
                <span style={{ color: 'var(--accent-cyan)' }}>{openFaq === idx ? '−' : '+'}</span>
              </button>
              {openFaq === idx && (
                <p style={{ marginTop: '8px', fontSize: '13px', lineHeight: 1.55, color: 'var(--accent-silver)' }}>{item.a}</p>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Footer */}
      <footer style={{ borderTop: '1px solid var(--border-color)', background: 'var(--bg-secondary)', padding: '24px 0', fontSize: '12px', color: 'var(--text-muted)' }}>
        <div className="landing-container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img src="/icon-192.png" alt="SID ALGO" style={{ height: '26px', width: '26px', borderRadius: '4px' }} />
            <span><strong>SID ALGO</strong> · Quantitative Intelligence · Trade with Intelligence. Execute with Precision.</span>
          </div>
          <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => onNavigate('/help')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', cursor: 'pointer', fontSize: '12px' }}>User Guide &amp; Q&amp;A</button>
            <button type="button" onClick={() => onNavigate('/login')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px' }}>Sign In</button>
            <button type="button" onClick={() => onNavigate('/register')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px' }}>Create Account</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
