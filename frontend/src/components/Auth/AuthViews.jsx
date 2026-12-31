import React, { useState } from 'react';

function AuthBrandHeader({ title, subtitle, onNavigate }) {
  return (
    <div style={{ textAlign: 'center', marginBottom: '6px' }}>
      <button type="button" onClick={() => onNavigate('/')} aria-label="Return to landing page" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
        <img src="/logo-sid-algo.png" width="136" height="62" alt="SID ALGO" style={{ height: '62px', width: 'auto', objectFit: 'contain', borderRadius: '6px' }} />
      </button>
      <h1 style={{ fontSize: '20px', fontWeight: 600, marginTop: '12px' }}>{title}</h1>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>{subtitle}</p>
    </div>
  );
}

export function LoginView({ onLoginUser, onLoginOperator, onNavigate, intendedPath, authState }) {
  const [mode, setMode] = useState('ACCOUNT'); // ACCOUNT | OPERATOR
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [opToken, setOpToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'OPERATOR') {
        await onLoginOperator(opToken);
        onNavigate(intendedPath && intendedPath !== '/login' ? intendedPath : '/dashboard', { replace: true });
      } else {
        if (!email.trim() || !password) throw new Error('Enter both email and password.');
        await onLoginUser({ email, password });
        // Always redirect cleanly to Home after login without trapping in setup screens
        onNavigate(intendedPath && intendedPath !== '/login' ? intendedPath : '/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Sign in failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <AuthBrandHeader
          title="Sign In to SID ALGO"
          subtitle="Access your Quantitative Intelligence workstation"
          onNavigate={onNavigate}
        />

        {authState?.authRequired && (
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '6px' }}>
            <button type="button" onClick={() => { setMode('ACCOUNT'); setError(''); }} className={mode === 'ACCOUNT' ? 'btn btn-primary' : 'btn'} style={{ border: 'none' }}>Account Login</button>
            <button type="button" onClick={() => { setMode('OPERATOR'); setError(''); }} className={mode === 'OPERATOR' ? 'btn btn-primary' : 'btn'} style={{ border: 'none' }}>Operator Token</button>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {mode === 'ACCOUNT' ? (
            <>
              <div>
                <label htmlFor="auth-email" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>EMAIL ADDRESS</label>
                <input id="auth-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="trader@domain.com" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }} />
              </div>
              <div>
                <label htmlFor="auth-pass" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>PASSWORD</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input id="auth-pass" type={showPassword ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" style={{ width: '100%', padding: '9px 56px 9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }} />
                  <button type="button" onClick={() => setShowPassword(v => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: '8px', background: 'none', border: 'none', color: 'var(--accent-silver)', fontSize: '11px', cursor: 'pointer', fontWeight: 600 }}>
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>
            </>
          ) : (
              <div>
                <label htmlFor="auth-op-token" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>Operator API token</label>
                <input id="auth-op-token" type="password" required value={opToken} onChange={(e) => setOpToken(e.target.value)} placeholder="Paste instance operator token…" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-strong)', borderRadius: '6px', fontSize: '13px' }} />
              </div>
          )}

          {error && <div role="alert" style={{ padding: '8px 10px', background: 'rgba(240, 100, 100, 0.12)', border: '1px solid rgba(240, 100, 100, 0.4)', borderRadius: '6px', color: 'var(--accent-red)', fontSize: '12px' }}>{error}</div>}

          <button type="submit" disabled={submitting} className="btn btn-primary" style={{ padding: '10px', fontSize: '13px' }}>
            {submitting ? 'Authenticating…' : (mode === 'OPERATOR' ? 'Unlock Operator Session' : 'Sign In')}
          </button>
        </form>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
          <button type="button" onClick={() => onNavigate('/forgot-password')} style={{ background: 'none', border: 'none', color: 'var(--accent-silver)', cursor: 'pointer', fontSize: '12px' }}>Forgot password?</button>
          <button type="button" onClick={() => onNavigate('/register')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>Create account</button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <button type="button" onClick={() => onNavigate('/terms')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '11px' }}>Terms of Service</button>
          <button type="button" onClick={() => onNavigate('/privacy')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '11px' }}>Privacy Policy</button>
        </div>
        <button type="button" onClick={() => onNavigate('/')} className="btn" style={{ width: '100%', fontSize: '12px' }}>Back to Home</button>
      </div>
    </div>
  );
}

export function RegisterView({ onRegisterUser, onNavigate }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    if (name.trim().length < 2) return setError('Display name must be at least 2 characters.');
    if (password.length < 8) return setError('Password must be at least 8 characters long.');
    if (password !== confirmPass) return setError('Passwords do not match.');

    setSubmitting(true);
    try {
      const data = await onRegisterUser({ name: name.trim(), email: email.trim(), password });
      try {
        sessionStorage.setItem('sid_pending_verification', JSON.stringify(data.verification || {}));
      } catch {}
      onNavigate('/verify-email', { replace: true });
    } catch (err) {
      setError(err.message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <AuthBrandHeader
          title="Create Your SID ALGO Account"
          subtitle="Your preferences, strategies, and paper journal persist cleanly across sessions"
          onNavigate={onNavigate}
        />

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
          <div>
            <label htmlFor="reg-name" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>FULL NAME / HANDLE</label>
            <input id="reg-name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Alex Mercer" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }} />
          </div>
          <div>
            <label htmlFor="reg-email" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>EMAIL ADDRESS</label>
            <input id="reg-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="trader@domain.com" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }} />
          </div>
          <div>
            <label htmlFor="reg-pass" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>PASSWORD (MIN 8 CHARS)</label>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input id="reg-pass" type={showPass ? 'text' : 'password'} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" style={{ width: '100%', padding: '9px 56px 9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }} />
              <button type="button" onClick={() => setShowPass(v => !v)} aria-label={showPass ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: '8px', background: 'none', border: 'none', color: 'var(--accent-silver)', fontSize: '11px', cursor: 'pointer', fontWeight: 600 }}>
                {showPass ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="reg-confirm" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>CONFIRM PASSWORD</label>
            <input id="reg-confirm" type={showPass ? 'text' : 'password'} required autoComplete="new-password" value={confirmPass} onChange={(e) => setConfirmPass(e.target.value)} placeholder="••••••••" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontSize: '13px' }} />
          </div>

          {error && <div role="alert" style={{ padding: '8px 10px', background: 'rgba(240, 100, 100, 0.12)', border: '1px solid rgba(240, 100, 100, 0.4)', borderRadius: '5px', color: 'var(--accent-red)', fontSize: '12px' }}>{error}</div>}

          <button type="submit" disabled={submitting} className="btn btn-primary" style={{ padding: '10px', fontSize: '13px' }}>
            {submitting ? 'Creating Account…' : 'Create Account'}
          </button>
        </form>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-muted)', borderTop: '1px solid var(--border-color)', paddingTop: '12px' }}>
          <button type="button" onClick={() => onNavigate('/')} style={{ background: 'none', border: 'none', color: 'var(--accent-silver)', cursor: 'pointer', fontSize: '12px' }}>Back</button>
          <button type="button" onClick={() => onNavigate('/login')} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', cursor: 'pointer', fontSize: '12px', fontWeight: 600 }}>Already have an account? Login</button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '16px', fontSize: '11px', color: 'var(--text-muted)' }}>
          <button type="button" onClick={() => onNavigate('/terms')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '11px' }}>Terms of Service</button>
          <button type="button" onClick={() => onNavigate('/privacy')} style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '11px' }}>Privacy Policy</button>
        </div>
      </div>
    </div>
  );
}

export function VerifyEmailView({ user, onVerifyEmail, onResendVerification, onNavigate }) {
  const [pendingInfo, setPendingInfo] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem('sid_pending_verification') || '{}'); } catch { return {}; }
  });
  const [code, setCode] = useState(pendingInfo?.localVerificationCode || '');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const handleVerify = async (e) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      await onVerifyEmail(code);
      try { sessionStorage.removeItem('sid_pending_verification'); } catch {}
      onNavigate('/onboarding', { replace: true });
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setErr('');
    try {
      const info = await onResendVerification();
      setPendingInfo(info);
      if (info.localVerificationCode) setCode(info.localVerificationCode);
      setMsg(info.notice || 'Verification code updated.');
    } catch (e2) {
      setErr(e2.message);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <AuthBrandHeader
          title="Verify Your Email"
          subtitle={user?.email ? `Confirm address: ${user.email}` : 'Confirm your email address'}
          onNavigate={onNavigate}
        />

        {pendingInfo?.notice && (
          <div style={{ padding: '10px', background: 'rgba(32, 201, 166, 0.08)', border: '1px solid rgba(32, 201, 166, 0.3)', borderRadius: '6px', fontSize: '12px', color: 'var(--accent-silver)' }}>
            {pendingInfo.notice}
            {pendingInfo.localVerificationCode && (
              <div style={{ marginTop: '6px', fontFamily: 'var(--font-mono)', color: 'var(--accent-gold)', fontWeight: 700 }}>
                Code: {pendingInfo.localVerificationCode}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleVerify} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label htmlFor="ver-code" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>6-CHARACTER VERIFICATION CODE</label>
          <input id="ver-code" required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="AB12CD" style={{ width: '100%', padding: '10px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontFamily: 'var(--font-mono)', letterSpacing: '2px', textAlign: 'center', fontSize: '15px' }} />
          {err && <div style={{ color: 'var(--accent-red)', fontSize: '12px' }}>{err}</div>}
          {msg && <div style={{ color: 'var(--accent-cyan)', fontSize: '12px' }}>{msg}</div>}
          <button type="submit" disabled={busy} className="btn btn-primary" style={{ padding: '10px' }}>
            {busy ? 'Verifying…' : 'Confirm Email & Continue'}
          </button>
        </form>

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
          <button type="button" onClick={handleResend} className="btn" style={{ fontSize: '11px' }}>Resend Code</button>
          <button type="button" onClick={() => onNavigate('/onboarding')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px' }}>Verify later →</button>
        </div>
      </div>
    </div>
  );
}

export function ForgotPasswordView({ onForgotPassword, onResetPassword, onNavigate }) {
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleRequest = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await onForgotPassword(email);
      setNotice(res.notice || 'Recovery details prepared.');
      if (res.devResetToken) setToken(res.devResetToken);
      setStep(2);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await onResetPassword({ email, token, newPassword });
      onNavigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <AuthBrandHeader
          title="Password Recovery"
          subtitle={step === 1 ? 'Enter your account email to initiate recovery' : 'Enter recovery token & choose a new password'}
          onNavigate={onNavigate}
        />

        {notice && <div style={{ padding: '9px', background: 'rgba(214, 180, 106, 0.1)', border: '1px solid rgba(214, 180, 106, 0.3)', borderRadius: '5px', fontSize: '12px', color: 'var(--accent-silver)' }}>{notice}</div>}
        {error && <div style={{ padding: '8px', background: 'rgba(240, 100, 100, 0.12)', border: '1px solid rgba(240, 100, 100, 0.4)', borderRadius: '5px', color: 'var(--accent-red)', fontSize: '12px' }}>{error}</div>}

        {step === 1 ? (
          <form onSubmit={handleRequest} style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
            <label htmlFor="fp-email" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>ACCOUNT EMAIL</label>
            <input id="fp-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="trader@domain.com" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px' }} />
            <button type="submit" disabled={busy} className="btn btn-primary" style={{ padding: '10px' }}>Request Reset Token</button>
          </form>
        ) : (
          <form onSubmit={handleReset} style={{ display: 'flex', flexDirection: 'column', gap: '11px' }}>
            <div>
              <label htmlFor="rp-token" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>RECOVERY TOKEN</label>
              <input id="rp-token" required value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste recovery token..." style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px', fontFamily: 'var(--font-mono)' }} />
            </div>
            <div>
              <label htmlFor="rp-pass" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'block', marginBottom: '4px' }}>NEW PASSWORD (MIN 8 CHARS)</label>
              <input id="rp-pass" type="password" required value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="••••••••" style={{ width: '100%', padding: '9px 11px', background: 'var(--bg-secondary)', color: 'var(--text-main)', border: '1px solid var(--border-color)', borderRadius: '5px' }} />
            </div>
            <button type="submit" disabled={busy} className="btn btn-primary" style={{ padding: '10px' }}>Reset Password &amp; Sign In</button>
          </form>
        )}

        <button type="button" onClick={() => onNavigate('/login')} className="btn" style={{ fontSize: '12px' }}>← Back to Login</button>
      </div>
    </div>
  );
}

export function UnauthorizedView({ intendedPath, onNavigate, onExplorePlatform }) {
  return (
    <div className="auth-shell">
      <div className="auth-card" style={{ textAlign: 'center' }}>
        <AuthBrandHeader
          title="Authentication Required"
          subtitle={`Sign in or unlock an operator session to access ${intendedPath || 'this workspace'}.`}
          onNavigate={onNavigate}
        />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button type="button" onClick={() => onNavigate('/login')} className="btn btn-primary" style={{ padding: '10px' }}>Sign In</button>
          <button type="button" onClick={() => onNavigate('/register')} className="btn" style={{ padding: '10px' }}>Create Free Account</button>
          <button type="button" onClick={onExplorePlatform} className="btn btn-gold" style={{ padding: '10px' }}>Explore Read-Only Terminal</button>
          <button type="button" onClick={() => onNavigate('/')} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '12px', marginTop: '4px' }}>← Return to Home Page</button>
        </div>
      </div>
    </div>
  );
}
