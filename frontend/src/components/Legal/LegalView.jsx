import React from 'react';

export function LegalView({ doc = 'terms', onNavigate, canGoBack, onGoBack }) {
  const isPrivacy = doc === 'privacy';

  return (
    <div className="landing-shell" style={{ padding: '24px 16px' }}>
      <div className="landing-container" style={{ maxWidth: '820px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', borderBottom: '1px solid var(--border-color)', paddingBottom: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <img src="/icon-192.png" width="28" height="28" alt="SID ALGO" style={{ height: '28px', width: '28px', borderRadius: '3px' }} />
            <div>
              <h1 style={{ fontSize: '20px', fontWeight: 600 }}>
                {isPrivacy ? 'Privacy Policy' : 'Terms of Service'}
              </h1>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
                SID ALGO Quantitative Market Intelligence · Effective December 2026
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button type="button" onClick={() => onNavigate(isPrivacy ? '/terms' : '/privacy')} className="btn">
              {isPrivacy ? 'View Terms of Service' : 'View Privacy Policy'}
            </button>
            <button type="button" onClick={() => (canGoBack ? onGoBack() : onNavigate('/'))} className="btn btn-primary">
              Back
            </button>
          </div>
        </div>

        {!isPrivacy ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px', lineHeight: 1.65, color: 'var(--accent-silver)' }}>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>1. Analytical Software Scope</h2>
              <p>
                SID ALGO provides live market telemetry, structural analytics, backtesting tools, Paper Trading simulation, and automated observation alerts (including the 10 EMA + 200 EMA Magnetic Line observer and Kronos K-line continuation model). Outputs are informational and analytical only and do not constitute investment, tax, or legal advice.
              </p>
            </div>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>2. Execution &amp; Risk Disclosure</h2>
              <p>
                All default accounts operate in isolated ANALYSIS_ONLY or PAPER mode with simulated balances. Real-money routing remains disabled unless an authorized operator explicitly provides server-side broker credentials and unlocks execution. Market trading carries substantial risk of loss; historical backtests and probabilistic K-line forecasts do not predict future outcomes.
              </p>
            </div>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>3. Acceptable Use &amp; Rate Limits</h2>
              <p>
                Operators and guest viewers must respect automated API rate limits, upstream exchange policies, and server authentication controls. Attempting to bypass operator gates, overload inference workers, or scrape authenticated endpoints violates platform access terms.
              </p>
            </div>
          </div>
        ) : (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontSize: '13px', lineHeight: 1.65, color: 'var(--accent-silver)' }}>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>1. Information Processed</h2>
              <p>
                When you register an account, SID ALGO stores your display name, normalized email, salted password hash (`scrypt`), workspace preferences, paper trading ledger, and journal notes in configured storage (`PostgreSQL` or persistent server snapshot).
              </p>
            </div>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>2. Session Cookies &amp; Credential Protection</h2>
              <p>
                Authentication uses signed `HttpOnly` SameSite session cookies. Optional broker API secrets saved via the vault are encrypted server-side using AES-256-GCM with domain-separated keys and are never exposed in browser storage or client logs.
              </p>
            </div>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>3. External Market Feeds</h2>
              <p>
                Market prices, macro series, and regulatory filings are fetched server-side from upstream providers (such as Binance, Bybit, Coinbase, Swissquote, Yahoo Finance, FRED, and SEC EDGAR) without transmitting personal user credentials to public data feeds.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
