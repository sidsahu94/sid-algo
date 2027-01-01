import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { useMarketStore } from './stores/marketStore.js';
import { useAppRouter } from './router/routes.js';
import { Sidebar, SIDEBAR_SECTIONS } from './components/Shell/Sidebar.jsx';
import { PageHeader } from './components/Shell/PageHeader.jsx';
import { CommandPalette } from './components/Shell/CommandPalette.jsx';
import { Icon } from './components/Shell/Icons.jsx';
import { TickerMarquee } from './components/Shell/TickerMarquee.jsx';
import './styles/terminal.css';

const LandingPage = lazy(() => import('./components/Landing/LandingPage.jsx').then(m => ({ default: m.LandingPage })));
const LoginView = lazy(() => import('./components/Auth/AuthViews.jsx').then(m => ({ default: m.LoginView })));
const RegisterView = lazy(() => import('./components/Auth/AuthViews.jsx').then(m => ({ default: m.RegisterView })));
const VerifyEmailView = lazy(() => import('./components/Auth/AuthViews.jsx').then(m => ({ default: m.VerifyEmailView })));
const ForgotPasswordView = lazy(() => import('./components/Auth/AuthViews.jsx').then(m => ({ default: m.ForgotPasswordView })));
const UnauthorizedView = lazy(() => import('./components/Auth/AuthViews.jsx').then(m => ({ default: m.UnauthorizedView })));
const OnboardingWizard = lazy(() => import('./components/Onboarding/OnboardingWizard.jsx').then(m => ({ default: m.OnboardingWizard })));

const OverviewView = lazy(() => import('./components/Overview/OverviewView.jsx').then(m => ({ default: m.OverviewView })));
const EmaObserverView = lazy(() => import('./components/EmaObserver/EmaObserverView.jsx').then(m => ({ default: m.EmaObserverView })));
const ChartsPage = lazy(() => import('./components/Chart/ChartsPage.jsx').then(m => ({ default: m.ChartsPage })));
const StrategyMarketplaceView = lazy(() => import('./components/Strategies/StrategyMarketplaceView.jsx').then(m => ({ default: m.StrategyMarketplaceView })));
const TradingWorkspace = lazy(() => import('./components/Workspace/TradingWorkspace.jsx').then(m => ({ default: m.TradingWorkspace })));
const ScannerView = lazy(() => import('./components/Scanner/ScannerView.jsx').then(m => ({ default: m.ScannerView })));
const ResearchView = lazy(() => import('./components/Research/ResearchView.jsx').then(m => ({ default: m.ResearchView })));
const PaperDesk = lazy(() => import('./components/PaperDesk/PaperDesk.jsx').then(m => ({ default: m.PaperDesk })));
const ReplayView = lazy(() => import('./components/Replay/ReplayView.jsx').then(m => ({ default: m.ReplayView })));
const JournalView = lazy(() => import('./components/Journal/JournalView.jsx').then(m => ({ default: m.JournalView })));
const MacroView = lazy(() => import('./components/Macro/MacroView.jsx').then(m => ({ default: m.MacroView })));
const NewsView = lazy(() => import('./components/News/NewsView.jsx').then(m => ({ default: m.NewsView })));
const AlertsLedgerView = lazy(() => import('./components/Alerts/AlertsLedgerView.jsx').then(m => ({ default: m.AlertsLedgerView })));
const AiView = lazy(() => import('./components/Ai/AiView.jsx').then(m => ({ default: m.AiView })));
const SettingsView = lazy(() => import('./components/Settings/SettingsView.jsx').then(m => ({ default: m.SettingsView })));
const HelpCentreView = lazy(() => import('./components/Help/HelpCentreView.jsx').then(m => ({ default: m.HelpCentreView })));
const LegalView = lazy(() => import('./components/Legal/LegalView.jsx').then(m => ({ default: m.LegalView })));

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'];

export function App() {
  const {
    pathname,
    urlSymbol,
    urlTimeframe,
    currentRoute,
    navigate,
    syncUrlParams,
    goBack,
    canGoBack,
    intendedPath,
    setIntendedPath
  } = useAppRouter();

  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [recentNotifications, setRecentNotifications] = useState([]);
  const [tmPrefill, setTmPrefill] = useState(null);
  const [paperPrefill, setPaperPrefill] = useState(null);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [microstructure, setMicrostructure] = useState(null);
  const [mtfMatrix, setMtfMatrix] = useState(null);
  const [liquidityWalls, setLiquidityWalls] = useState(null);
  const [tradeMarkers, setTradeMarkers] = useState(null);
  const [helpTopicId, setHelpTopicId] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [isInstalledPwa, setIsInstalledPwa] = useState(() =>
    typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone === true)
  );
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [swUpdateReg, setSwUpdateReg] = useState(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [explicitSignedOut, setExplicitSignedOut] = useState(() =>
    typeof localStorage !== 'undefined' && localStorage.getItem('sid_explicit_logout') === '1'
  );

  const {
    selectedSymbol,
    setSelectedSymbol,
    selectedTimeframe,
    setSelectedTimeframe,
    userPrefs,
    updateUserPrefs,
    toggleFavoriteSymbol,
    watchlist,
    addSymbol,
    removeSymbol,
    candles,
    activeTick,
    analysis,
    loadAnalysis,
    paperPortfolio,
    refreshPortfolio,
    autoTraderStatus,
    toggleAutoTrader,
    executionState,
    refreshExecutionState,
    setOperatingMode,
    authState,
    registerUser,
    loginUser,
    verifyEmail,
    resendVerification,
    forgotPassword,
    resetPassword,
    completeOnboarding,
    enterGuestExplorer,
    loginOperator,
    logoutOperator,
    unreadAlerts,
    setUnreadAlerts,
    lastEmaAlert,
    lastEmaSnapshot,
    dataHealth,
    wsStatus,
    lastMessageTs,
    overlays,
    toggleOverlay,
    toasts,
    pushToast,
    dismissToast,
    theme,
    toggleTheme,
    chatMessages,
    setChatMessages
  } = useMarketStore();

  useEffect(() => {
    if (urlSymbol && urlSymbol !== selectedSymbol) {
      setSelectedSymbol(urlSymbol);
    }
  }, [urlSymbol]);

  useEffect(() => {
    if (urlTimeframe && urlTimeframe !== selectedTimeframe) {
      setSelectedTimeframe(urlTimeframe);
    }
  }, [urlTimeframe]);

  const handleSelectSymbolSynced = (sym, targetPath = null, { push = false } = {}) => {
    const cleanSym = String(sym || '').trim().toUpperCase();
    if (!cleanSym) return;
    setSelectedSymbol(cleanSym);
    if (targetPath) {
      navigate(targetPath, { symbol: cleanSym, tf: selectedTimeframe });
    } else if (['/charts', '/workspace', '/replay', '/ai'].includes(pathname)) {
      syncUrlParams({ symbol: cleanSym, tf: selectedTimeframe, push });
    }
  };

  const handleSelectTimeframeSynced = (tf) => {
    setSelectedTimeframe(tf);
    if (['/charts', '/workspace', '/replay', '/ai'].includes(pathname)) {
      syncUrlParams({ symbol: selectedSymbol, tf, push: false });
    }
  };

  // PWA install, Service Worker update & online/offline listeners
  useEffect(() => {
    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onAppInstalled = () => {
      setIsInstalledPwa(true);
      setInstallPrompt(null);
      setInstallModalOpen(false);
      pushToast('SID ALGO installed cleanly on your device', 'success');
    };
    const onSwUpdate = (e) => {
      if (e.detail?.registration) setSwUpdateReg(e.detail.registration);
    };
    const onOnline = () => {
      setIsOnline(true);
      pushToast('Network connection restored', 'success');
    };
    const onOffline = () => {
      setIsOnline(false);
      pushToast('Network offline: live execution paused cleanly', 'error');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('sid:sw-update', onSwUpdate);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Mobile virtual keyboard handler: prevent bottom nav/ticker from obstructing focused inputs
    let keyboardTimer = null;
    const updateKeyboardState = () => {
      if (typeof window === 'undefined' || window.innerWidth > 900) {
        document.documentElement.removeAttribute('data-keyboard-open');
        return;
      }
      const activeEl = document.activeElement;
      const isField = activeEl && /^(INPUT|TEXTAREA|SELECT)$/.test(activeEl.tagName) && activeEl.type !== 'checkbox' && activeEl.type !== 'radio';
      const vv = window.visualViewport;
      const heightReduced = vv && window.innerHeight && vv.height < window.innerHeight * 0.78;
      if (isField || heightReduced) {
        document.documentElement.setAttribute('data-keyboard-open', 'true');
        if (isField) {
          requestAnimationFrame(() => {
            try { activeEl.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch {}
          });
        }
      } else {
        document.documentElement.removeAttribute('data-keyboard-open');
      }
    };
    const onFocusIn = () => {
      clearTimeout(keyboardTimer);
      updateKeyboardState();
    };
    const onFocusOut = () => {
      clearTimeout(keyboardTimer);
      keyboardTimer = setTimeout(updateKeyboardState, 120);
    };
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.visualViewport?.addEventListener('resize', updateKeyboardState);

    return () => {
      clearTimeout(keyboardTimer);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
      window.visualViewport?.removeEventListener('resize', updateKeyboardState);
      document.documentElement.removeAttribute('data-keyboard-open');
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('sid:sw-update', onSwUpdate);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [pushToast]);

  // Listen for 401 auth prompts
  useEffect(() => {
    const onAuthRequired = () => {
      setAuthError('');
      setAuthModalOpen(true);
    };
    window.addEventListener('sid:auth-required', onAuthRequired);
    return () => window.removeEventListener('sid:auth-required', onAuthRequired);
  }, []);

  // Global keyboard shortcuts: Ctrl+K Command Palette, Esc modals, Alt+1..7 TF switch
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setProfileMenuOpen(false);
        setNotifMenuOpen(false);
        setMobileNavOpen(false);
        setAuthModalOpen(false);
        setInstallModalOpen(false);
        setLogoutConfirmOpen(false);
      } else if (e.altKey && currentRoute.view === 'TERMINAL') {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < TIMEFRAMES.length) {
          e.preventDefault();
          setSelectedTimeframe(TIMEFRAMES[idx]);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentRoute.view, setSelectedTimeframe]);

  // Poll Workspace Live Microstructure, MTF Matrix, Liquidity Walls & Chart Markers
  // Uses watchlistRef so live WebSocket ticks never re-trigger REST fetches
  const watchlistRef = useRef(watchlist);
  useEffect(() => {
    watchlistRef.current = watchlist;
  }, [watchlist]);

  useEffect(() => {
    if (currentRoute.view !== 'TERMINAL') return;
    let active = true;
    const item = watchlistRef.current.find((w) => w.symbol === selectedSymbol);
    const isCrypto = item?.assetClass === 'CRYPTO' || /USDT$|BTC|ETH|SOL|XRP|BNB|DOGE|AVAX|ADA|LINK|SUI/i.test(selectedSymbol);

    const isAuth = Boolean(authState.user || authState.operatorUnlocked || !authState.authRequired);
    const fetchLiveDetails = () => {
      if (isCrypto) {
        fetch(`/api/market/${encodeURIComponent(selectedSymbol)}/microstructure`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => { if (active && j) setMicrostructure(j.data || null); })
          .catch(() => {});
        fetch(`/api/market/${encodeURIComponent(selectedSymbol)}/liquidity-walls`)
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => { if (active && j) setLiquidityWalls(j.data || null); })
          .catch(() => {});
      } else {
        setMicrostructure(null);
        setLiquidityWalls(null);
      }
      fetch(`/api/analysis/${encodeURIComponent(selectedSymbol)}/mtf-matrix`)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => { if (active && j) setMtfMatrix(j.data || null); })
        .catch(() => {});
      if (isAuth) {
        fetch(`/api/trades/chart-markers/${encodeURIComponent(selectedSymbol)}`, { credentials: 'include' })
          .then((r) => (r.ok ? r.json() : null))
          .then((j) => { if (active) setTradeMarkers(j?.data || null); })
          .catch(() => {});
      } else {
        setTradeMarkers(null);
      }
    };

    fetchLiveDetails();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      fetchLiveDetails();
    }, 15000);
    const onVis = () => { if (!document.hidden) fetchLiveDetails(); };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [selectedSymbol, currentRoute.view, authState.user, authState.operatorUnlocked, authState.authRequired]);

  // Redirect authenticated users away from login/register pages automatically
  useEffect(() => {
    if ((currentRoute.view === 'AUTH_LOGIN' || currentRoute.view === 'AUTH_REGISTER') && authState.user) {
      if (!authState.user.onboardingComplete) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate(intendedPath || '/dashboard', { replace: true });
      }
    }
  }, [currentRoute.view, authState.user, navigate, intendedPath]);

  const handleInstallAppClick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      try {
        const res = await installPrompt.userChoice;
        if (res?.outcome === 'accepted') setInstallPrompt(null);
      } catch {}
    } else {
      setInstallModalOpen(true);
    }
  };

  const handleApplySwUpdate = () => {
    const worker = swUpdateReg?.waiting;
    if (worker) {
      navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true });
      worker.postMessage({ type: 'SKIP_WAITING' });
    } else {
      window.location.reload();
    }
  };

  const handleOpenHelpTopic = (topicId) => {
    setHelpTopicId(topicId);
    navigate('/help');
  };

  const handleCopyAiBrief = async () => {
    try {
      const res = await fetch(`/api/analysis/${encodeURIComponent(selectedSymbol)}/ai-brief?timeframe=${selectedTimeframe}`, { credentials: 'include' });
      const json = await res.json();
      if (json.data?.markdown) {
        await navigator.clipboard.writeText(json.data.markdown);
        setCopiedBrief(true);
        pushToast('Copied AI Brief to clipboard', 'success');
        setTimeout(() => setCopiedBrief(false), 2500);
      }
    } catch (err) {
      pushToast(`Clipboard copy unavailable: ${err.message}`, 'error');
    }
  };

  const loadNotificationsPopover = async () => {
    setNotifMenuOpen((prev) => !prev);
    setUnreadAlerts(0);
    const isAuth = Boolean(authState.user || authState.operatorUnlocked || !authState.authRequired);
    if (!isAuth) return;
    try {
      const r = await fetch('/api/alerts/notifications?limit=8', { credentials: 'include' });
      const j = await r.json();
      if (j.data) setRecentNotifications(j.data);
    } catch {}
  };

  const activeItem = watchlist.find((w) => w.symbol === selectedSymbol);
  const dataMode = !isOnline ? 'OFFLINE' : (analysis?.dataMode || activeItem?.dataMode || 'OFFLINE');
  const opMode = executionState?.operatingMode || 'ANALYSIS_ONLY';
  const envMode = executionState?.environment || 'PAPER';

  const marketFeedLabel = !isOnline
    ? 'OFFLINE'
    : wsStatus !== 'connected'
      ? 'WS RECONNECTING'
      : dataMode === 'LIVE' && dataHealth >= 60
        ? `DATA LIVE · H:${dataHealth}`
        : dataHealth < 60 && dataMode === 'LIVE'
          ? `STALE · H:${dataHealth}`
          : `DATA ${dataMode}`;

  const executionStatusLabel = envMode === 'LIVE'
    ? 'LIVE AUTHORIZED'
    : opMode === 'ANALYSIS_ONLY'
      ? 'ANALYSIS ONLY'
      : opMode === 'MANUAL'
        ? 'PAPER · MANUAL'
        : 'PAPER · AUTO';

  const canAccessProtected = Boolean(
    authState.user ||
    authState.operatorUnlocked ||
    authState.guestExplore ||
    (!authState.authRequired && !explicitSignedOut)
  );

  // Sync persisted logout flag on redirect checks cleanly
  useEffect(() => {
    if (authState.user || authState.operatorUnlocked || authState.guestExplore) {
      setExplicitSignedOut(false);
      try { localStorage.removeItem('sid_explicit_logout'); } catch {}
    }
  }, [authState.user, authState.operatorUnlocked, authState.guestExplore]);

  // Public Standalone Views (Landing / Auth / Onboarding)
  if (currentRoute.view === 'LANDING') {
    return (
      <Suspense fallback={<div className="auth-shell"><div className="skeleton" style={{ width: '320px', height: '140px' }} /></div>}>
        <LandingPage
          theme={theme}
          onToggleTheme={toggleTheme}
          authenticated={authState.authenticated}
          user={authState.user}
          onNavigate={navigate}
          onExplorePlatform={() => {
            setExplicitSignedOut(false);
            enterGuestExplorer();
            navigate('/dashboard');
          }}
          onInstallApp={handleInstallAppClick}
          canInstallPwa={!isInstalledPwa}
        />
        {toasts.length > 0 && (
          <div className="toast-stack" role="status">
            {toasts.map(t => (
              <div key={t.id} className="toast"><span>{t.text}</span><button onClick={() => dismissToast(t.id)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>×</button></div>
            ))}
          </div>
        )}
      </Suspense>
    );
  }

  if (currentRoute.view === 'LEGAL_TERMS' || currentRoute.view === 'LEGAL_PRIVACY') {
    return (
      <Suspense fallback={<div className="auth-shell"><div className="skeleton" style={{ width: '320px', height: '140px' }} /></div>}>
        <LegalView
          doc={currentRoute.view === 'LEGAL_PRIVACY' ? 'privacy' : 'terms'}
          onNavigate={navigate}
          canGoBack={canGoBack}
          onGoBack={goBack}
        />
      </Suspense>
    );
  }

  if (currentRoute.view === 'AUTH_LOGIN') {
    return (
      <Suspense fallback={<div className="auth-shell" />}>
        <LoginView
          authState={authState}
          intendedPath={intendedPath}
          onNavigate={navigate}
          onLoginUser={async (creds) => {
            setExplicitSignedOut(false);
            return loginUser(creds);
          }}
          onLoginOperator={async (tok) => {
            setExplicitSignedOut(false);
            return loginOperator(tok);
          }}
        />
      </Suspense>
    );
  }

  if (currentRoute.view === 'AUTH_REGISTER') {
    return (
      <Suspense fallback={<div className="auth-shell" />}>
        <RegisterView
          onNavigate={navigate}
          onRegisterUser={async (payload) => {
            setExplicitSignedOut(false);
            return registerUser(payload);
          }}
        />
      </Suspense>
    );
  }

  if (currentRoute.view === 'AUTH_VERIFY') {
    return (
      <Suspense fallback={<div className="auth-shell" />}>
        <VerifyEmailView
          user={authState.user}
          onVerifyEmail={verifyEmail}
          onResendVerification={resendVerification}
          onNavigate={navigate}
        />
      </Suspense>
    );
  }

  if (currentRoute.view === 'AUTH_FORGOT') {
    return (
      <Suspense fallback={<div className="auth-shell" />}>
        <ForgotPasswordView
          onForgotPassword={forgotPassword}
          onResetPassword={async (p) => {
            setExplicitSignedOut(false);
            return resetPassword(p);
          }}
          onNavigate={navigate}
        />
      </Suspense>
    );
  }

  if (currentRoute.view === 'ONBOARDING') {
    return (
      <Suspense fallback={<div className="auth-shell" />}>
        <OnboardingWizard
          user={authState.user}
          userPrefs={userPrefs}
          onComplete={completeOnboarding}
          onNavigate={navigate}
        />
      </Suspense>
    );
  }

  if (currentRoute.protected && !canAccessProtected) {
    return (
      <Suspense fallback={<div className="auth-shell" />}>
        <UnauthorizedView
          intendedPath={pathname}
          onNavigate={(target) => {
            setIntendedPath(pathname);
            navigate(target);
          }}
          onExplorePlatform={() => {
            setExplicitSignedOut(false);
            enterGuestExplorer();
          }}
        />
      </Suspense>
    );
  }

  const sidebarCollapsed = Boolean(userPrefs.sidebarCollapsed);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      {/* Persistent Institutional Top Header */}
      <header className="terminal-header" style={{ position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
          <button
            type="button"
            className="btn mobile-menu-btn"
            aria-label="Toggle workspace menu"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            style={{ padding: '4px 8px' }}
          >
            <Icon name="menu" size={16} />
          </button>
          <button
            type="button"
            onClick={() => navigate('/dashboard')}
            aria-label="SID ALGO Control Centre"
            style={{ background: 'none', border: 'none', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', padding: 0, touchAction: 'manipulation' }}
            title="SID ALGO Control Centre"
          >
            <img src="/icon-192.png" width="28" height="28" alt="SID ALGO" style={{ height: '28px', width: '28px', borderRadius: '3px', objectFit: 'contain' }} />
            <div style={{ textAlign: 'left', lineHeight: 1.15 }}>
              <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-main)' }}>SID ALGO</div>
              <div style={{ fontSize: '10px', color: 'var(--accent-gold)', fontWeight: 500 }}>Quant Workstation</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="btn"
            aria-label={`Search symbol or command (${selectedSymbol})`}
            style={{ fontSize: '12px', padding: '4px 10px', fontFamily: 'var(--font-mono)' }}
            title="Global Command Centre & Search (Ctrl+K)"
          >
            <Icon name="search" size={14} />
            <span className="mono">{selectedSymbol}</span>
            <span className="keycap hide-on-mobile">Ctrl+K</span>
          </button>
        </div>

        {/* Status, Notifications, Help, Theme & User Profile */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', maxWidth: '100%' }}>
          <span
            className={`badge ${isOnline && wsStatus === 'connected' && dataMode === 'LIVE' && dataHealth >= 60 ? 'badge-live' : 'badge-synthetic'}`}
            title="Live Market Data Connection Health"
          >
            <span className="pulse-dot" />
            {marketFeedLabel}
          </span>
          <span
            className="badge hide-on-mobile"
            style={{ background: 'var(--bg-card)', color: envMode === 'LIVE' ? 'var(--accent-red)' : 'var(--accent-cyan)', border: '1px solid var(--border-color)' }}
          >
            {executionStatusLabel}
          </span>

          {!isInstalledPwa && (
            <button
              type="button"
              onClick={handleInstallAppClick}
              className="btn btn-gold hide-on-mobile"
              style={{ fontSize: '11px', padding: '4px 10px' }}
              title="Install SID ALGO Standalone App"
            >
              <Icon name="download" size={14} />
              <span>Install App</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadNotificationsPopover}
            className="btn hide-on-mobile"
            aria-label={unreadAlerts > 0 ? `Notifications (${unreadAlerts} unread)` : 'Notifications'}
            aria-expanded={notifMenuOpen}
            style={{ fontSize: '12px', padding: '4px 8px', position: 'relative' }}
            title="Notification Centre"
          >
            <Icon name="bell" size={15} />
            {unreadAlerts > 0 && <span className="mono" style={{ fontSize: '11px' }}>{unreadAlerts}</span>}
          </button>

          <button
            type="button"
            onClick={() => handleOpenHelpTopic(currentRoute.helpTopicId)}
            className="btn"
            aria-label="Help & Visual User Guide"
            style={{ fontSize: '11px', padding: '4px 8px', color: 'var(--accent-gold)' }}
            title="Help & Visual User Guide"
          >
            <Icon name="help" size={15} />
            <span className="hide-on-mobile">Guide</span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="btn"
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            style={{ padding: '4px 8px' }}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={15} />
          </button>

          <button
            type="button"
            onClick={() => setProfileMenuOpen(!profileMenuOpen)}
            className="btn"
            aria-expanded={profileMenuOpen}
            aria-label="Account menu"
            style={{ fontSize: '12px', padding: '4px 10px', borderColor: authState.user || authState.operatorUnlocked ? 'var(--accent-cyan)' : 'var(--border-strong)' }}
          >
            {authState.user ? authState.user.name.split(' ')[0] : (authState.operatorUnlocked ? 'Operator' : (authState.guestExplore ? 'Guest' : 'Account'))} ▾
          </button>
        </div>

        {/* Notifications Popover */}
        {notifMenuOpen && (
          <div style={{ position: 'absolute', right: '96px', top: '100%', width: '300px', background: 'var(--bg-secondary)', border: '1px solid var(--border-strong)', borderRadius: '4px', padding: '12px', zIndex: 5000, display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontWeight: 600 }}>Recent Notifications</strong>
              <button type="button" onClick={() => { setNotifMenuOpen(false); navigate('/alerts'); }} style={{ background: 'none', border: 'none', color: 'var(--accent-cyan)', cursor: 'pointer', fontSize: '11px' }}>Open Alerts</button>
            </div>
            {recentNotifications.length > 0 ? recentNotifications.slice(0, 5).map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  setNotifMenuOpen(false);
                  if (n.symbol) handleSelectSymbolSynced(n.symbol, '/charts');
                  else navigate('/alerts');
                }}
                style={{ width: '100%', textAlign: 'left', padding: '8px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '3px', color: 'var(--text-main)', cursor: 'pointer' }}
              >
                <div style={{ fontWeight: 500 }}>{n.message}</div>
                <div className="mono" style={{ fontSize: '11px', color: 'var(--accent-cyan)', marginTop: '2px' }}>
                  {new Date(n.timestamp).toLocaleTimeString()}{n.symbol ? ` · Open ${n.symbol} Chart →` : ''}
                </div>
              </button>
            )) : <div style={{ color: 'var(--text-muted)' }}>No notifications triggered yet.</div>}
          </div>
        )}

        {/* User Profile & System Popover */}
        {profileMenuOpen && (
          <div style={{ position: 'absolute', right: '16px', top: '100%', width: '272px', background: 'var(--bg-secondary)', border: '1px solid var(--border-strong)', borderRadius: '4px', padding: '12px', zIndex: 5000, display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
            <div style={{ borderBottom: '1px solid var(--border-color)', paddingBottom: '8px' }}>
              <div style={{ fontWeight: 600 }}>{authState.user ? authState.user.name : (authState.operatorUnlocked ? 'Operator Session' : 'Guest Explorer')}</div>
              <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {authState.user ? `${authState.user.email} · ${authState.user.emailVerified ? 'Verified' : 'Unverified'}` : 'Read-only market exploration'}
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
              <span>Paper equity</span>
              <strong className="mono" style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>${(paperPortfolio?.equity ?? 25000).toLocaleString()}</strong>
            </div>
            <button type="button" onClick={() => { setProfileMenuOpen(false); navigate('/onboarding'); }} className="btn" style={{ justifyContent: 'flex-start', fontSize: '12px' }}>
              <Icon name="refresh" size={14} /> Replay onboarding tour
            </button>
            <button type="button" onClick={() => { setProfileMenuOpen(false); navigate('/settings'); }} className="btn" style={{ justifyContent: 'flex-start', fontSize: '12px' }}>
              <Icon name="sliders" size={14} /> Account &amp; preferences
            </button>
            <button type="button" onClick={() => { setProfileMenuOpen(false); navigate('/'); }} className="btn" style={{ justifyContent: 'flex-start', fontSize: '12px' }}>
              <Icon name="home" size={14} /> Landing page
            </button>
            {authState.authRequired && !authState.authenticated && (
              <button type="button" onClick={() => { setProfileMenuOpen(false); navigate('/login'); }} className="btn btn-primary" style={{ fontSize: '12px' }}>Sign In / Register</button>
            )}
            {(authState.user || authState.operatorUnlocked || authState.guestExplore) && (
              <button type="button" onClick={() => { setProfileMenuOpen(false); setLogoutConfirmOpen(true); }} className="btn" style={{ color: 'var(--accent-red)', fontSize: '12px' }}>Sign Out</button>
            )}
          </div>
        )}
      </header>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div style={{ background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-strong)', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px', zIndex: 42, maxHeight: '72dvh', overflowY: 'auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '12px', fontWeight: 600, color: 'var(--accent-gold)' }}>All Workspaces</span>
            <button type="button" onClick={() => setMobileNavOpen(false)} className="btn" aria-label="Close workspace menu" style={{ minHeight: '28px', padding: '4px 8px', fontSize: '11px' }}>
              <Icon name="close" size={14} />
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' }}>
            {SIDEBAR_SECTIONS.flatMap((s) => s.items).map((item) => {
              const isAct = pathname === item.path;
              const badge = item.path === '/alerts' && unreadAlerts > 0 ? unreadAlerts : null;
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => {
                    if (item.path === '/charts' || item.path === '/workspace') {
                      navigate(item.path, { symbol: selectedSymbol, tf: selectedTimeframe });
                    } else {
                      navigate(item.path);
                    }
                    setMobileNavOpen(false);
                    if (item.path === '/alerts') setUnreadAlerts(0);
                  }}
                  className="btn"
                  style={{
                    minHeight: '42px',
                    fontSize: '12px',
                    padding: '8px 10px',
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    background: isAct ? 'rgba(33, 198, 165, 0.14)' : 'var(--bg-card)',
                    borderColor: isAct ? 'var(--accent-cyan)' : 'var(--border-color)',
                    color: isAct ? 'var(--accent-cyan)' : 'var(--text-main)'
                  }}
                >
                  <Icon name={item.icon} size={15} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                  {badge !== null && (
                    <span className="mono" style={{ background: 'var(--accent-red)', color: 'var(--on-accent)', fontSize: '10px', fontWeight: 600, padding: '1px 5px', borderRadius: '4px' }}>
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Service Worker Safe App Update Banner */}
      {swUpdateReg && (
        <div style={{ padding: '6px 14px', background: 'rgba(32, 201, 166, 0.14)', borderBottom: '1px solid var(--accent-cyan)', fontSize: '11px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
          <span>A new version of <strong>SID ALGO</strong> is ready. Reload safely when convenient to apply updates.</span>
          <button type="button" onClick={handleApplySwUpdate} className="btn btn-primary" style={{ padding: '3px 10px', fontSize: '11px' }}>Update App</button>
        </div>
      )}

      {/* Offline / Degraded Feed / Closed Session Notice */}
      {(!isOnline || dataMode !== 'LIVE' || dataHealth < 60) && (
        <div style={{ padding: '4px 14px', background: 'rgba(214, 180, 106, 0.12)', borderBottom: '1px solid rgba(214, 180, 106, 0.32)', fontSize: '11px', color: 'var(--accent-gold)' }}>
          <strong>Connectivity Notice:</strong> {!isOnline
            ? 'Browser is currently OFFLINE. Cached shell active; live orders are disabled.'
            : `${selectedSymbol} feed is ${dataMode === 'LIVE' && dataHealth < 60 ? 'STALE' : dataMode} (Health ${dataHealth}/100). Live auto-execution remains gated.`}
        </div>
      )}

      {/* Main Body Frame: Left Sidebar + Standardized Stage */}
      <div className="sid-body-frame">
        <Sidebar
          currentPath={pathname}
          collapsed={sidebarCollapsed}
          experienceLevel={userPrefs?.experienceLevel || 'BEGINNER'}
          onToggleCollapse={() => updateUserPrefs({ sidebarCollapsed: !sidebarCollapsed })}
          onNavigate={(p) => {
            if (p === '/charts' || p === '/workspace') {
              navigate(p, { symbol: selectedSymbol, tf: selectedTimeframe });
            } else {
              navigate(p);
            }
            if (p === '/alerts') setUnreadAlerts(0);
          }}
          unreadAlerts={unreadAlerts}
        />

        <main id="main-content" className="sid-main-stage">
          {currentRoute.view !== 'TERMINAL' && currentRoute.view !== 'CHARTS' && (
            <PageHeader
              title={currentRoute.title}
              section={currentRoute.section}
              description={currentRoute.description}
              canGoBack={canGoBack}
              onGoBack={goBack}
              onNavigate={navigate}
              helpTopicId={currentRoute.helpTopicId}
              onOpenHelp={handleOpenHelpTopic}
            />
          )}

          <div key={currentRoute.view} className="view-stage">
            <Suspense fallback={<div style={{ padding: '24px' }}><div className="skeleton" style={{ height: '240px', width: '100%' }} /></div>}>
              {currentRoute.view === 'OVERVIEW' && (
                <OverviewView
                  watchlist={watchlist}
                  selectedSymbol={selectedSymbol}
                  selectedTimeframe={selectedTimeframe}
                  setSelectedTimeframe={handleSelectTimeframeSynced}
                  candles={candles}
                  activeTick={activeTick}
                  analysis={analysis}
                  overlays={overlays}
                  dataMode={dataMode}
                  tradeMarkers={tradeMarkers}
                  paperPortfolio={paperPortfolio}
                  executionState={executionState}
                  autoTraderStatus={autoTraderStatus}
                  lastEmaSnapshot={lastEmaSnapshot}
                  wsStatus={wsStatus}
                  dataHealth={dataHealth}
                  authenticated={Boolean(authState.user || authState.operatorUnlocked || !authState.authRequired)}
                  userPrefs={userPrefs}
                  user={authState.user}
                  onUpdatePrefs={updateUserPrefs}
                  onSelectInstrument={(sym, openChart = false) => {
                    if (openChart) {
                      handleSelectSymbolSynced(sym, '/charts');
                    } else {
                      handleSelectSymbolSynced(sym);
                    }
                  }}
                  onNavigate={(p, opts) => {
                    if ((p === '/charts' || p === '/workspace') && !String(p).includes('?') && !opts?.symbol) {
                      navigate(p, { ...opts, symbol: selectedSymbol, tf: selectedTimeframe });
                    } else {
                      navigate(p, opts);
                    }
                  }}
                />
              )}

              {currentRoute.view === 'CHARTS' && (
                <ChartsPage
                  selectedSymbol={selectedSymbol}
                  setSelectedSymbol={(sym) => handleSelectSymbolSynced(sym, null, { push: true })}
                  selectedTimeframe={selectedTimeframe}
                  setSelectedTimeframe={handleSelectTimeframeSynced}
                  watchlist={watchlist}
                  candles={candles}
                  activeTick={activeTick}
                  analysis={analysis}
                  dataMode={dataMode}
                  dataHealth={dataHealth}
                  userPrefs={userPrefs}
                  overlays={overlays}
                  toggleOverlay={toggleOverlay}
                  paperPortfolio={paperPortfolio}
                  tradeMarkers={tradeMarkers}
                />
              )}

              {currentRoute.view === 'STRATEGIES' && (
                <StrategyMarketplaceView
                  onNavigate={(p, opts) => navigate(p, opts)}
                  onSelectStrategy={(st) => {
                    if (st?.assets?.[0]) setSelectedSymbol(st.assets[0]);
                  }}
                  onNotice={pushToast}
                />
              )}

              {currentRoute.view === 'TERMINAL' && (
                <TradingWorkspace
                  selectedSymbol={selectedSymbol}
                  setSelectedSymbol={(sym) => handleSelectSymbolSynced(sym, null, { push: true })}
                  selectedTimeframe={selectedTimeframe}
                  setSelectedTimeframe={handleSelectTimeframeSynced}
                  watchlist={watchlist}
                  candles={candles}
                  activeTick={activeTick}
                  analysis={analysis}
                  dataMode={dataMode}
                  dataHealth={dataHealth}
                  userPrefs={userPrefs}
                  updateUserPrefs={updateUserPrefs}
                  toggleFavoriteSymbol={toggleFavoriteSymbol}
                  addSymbol={addSymbol}
                  removeSymbol={removeSymbol}
                  overlays={overlays}
                  toggleOverlay={toggleOverlay}
                  paperPortfolio={paperPortfolio}
                  executionState={executionState}
                  wsStatus={wsStatus}
                  authenticated={Boolean(authState.user || authState.operatorUnlocked || !authState.authRequired)}
                  onSetOperatingMode={setOperatingMode}
                  onRefreshPortfolio={refreshPortfolio}
                  loadAnalysis={loadAnalysis}
                  microstructure={microstructure}
                  mtfMatrix={mtfMatrix}
                  liquidityWalls={liquidityWalls}
                  tradeMarkers={tradeMarkers}
                  onNavigate={navigate}
                  onOpenTimeMachineWithPlan={(sym, pObj) => {
                    setSelectedSymbol(sym);
                    setTmPrefill(pObj);
                    navigate('/backtesting');
                  }}
                  onCopyAiBrief={handleCopyAiBrief}
                  copiedBrief={copiedBrief}
                  canGoBack={canGoBack}
                  onGoBack={goBack}
                  onOpenHelp={handleOpenHelpTopic}
                  onNotice={pushToast}
                />
              )}

              {currentRoute.view === 'SCANNER' && (
                <ScannerView
                  onOpenChart={(sym, tf) => {
                    setSelectedSymbol(sym);
                    if (tf) setSelectedTimeframe(tf);
                    navigate('/charts', { symbol: sym, tf: tf || selectedTimeframe });
                  }}
                  onSelectSymbol={(sym, tf) => {
                    setSelectedSymbol(sym);
                    if (tf) setSelectedTimeframe(tf);
                    navigate('/workspace', { symbol: sym, tf: tf || selectedTimeframe });
                  }}
                  onOpenTimeMachine={(sym, planObj) => {
                    setSelectedSymbol(sym);
                    setTmPrefill(planObj);
                    navigate('/backtesting');
                  }}
                  onSendToPaperDesk={(sym, planObj) => {
                    setSelectedSymbol(sym);
                    setPaperPrefill({ symbol: sym, ...planObj, _nonce: Date.now() });
                    navigate('/paper');
                  }}
                  onNotice={pushToast}
                />
              )}

              {currentRoute.view === 'RESEARCH' && <ResearchView candles={candles} symbol={selectedSymbol} analysis={analysis} prefillPlan={tmPrefill} onNotice={pushToast} />}
              {currentRoute.view === 'PAPER' && <PaperDesk selectedSymbol={selectedSymbol} analysis={analysis} portfolio={paperPortfolio} autoTraderStatus={autoTraderStatus} executionState={executionState} wsStatus={wsStatus} lastMessageTs={lastMessageTs} prefillTicket={paperPrefill} onSetOperatingMode={setOperatingMode} onToggleAutoTrader={toggleAutoTrader} onRefreshPortfolio={refreshPortfolio} onOpenChart={(sym) => handleSelectSymbolSynced(sym, '/charts')} onNotice={pushToast} />}
              {currentRoute.view === 'REPLAY' && <ReplayView candles={candles} symbol={selectedSymbol} timeframe={selectedTimeframe} onNotice={pushToast} />}
              {currentRoute.view === 'JOURNAL' && <JournalView onNotice={pushToast} />}
              {currentRoute.view === 'MACRO' && <MacroView onNotice={pushToast} />}
              {currentRoute.view === 'NEWS' && <NewsView selectedSymbol={selectedSymbol} candles={candles} lastEmaAlert={lastEmaAlert} onOpenObserver={() => navigate('/ema-observer')} onOpenChart={(sym) => handleSelectSymbolSynced(sym, '/charts')} onNotice={pushToast} />}
              {currentRoute.view === 'ALERTS' && <AlertsLedgerView authenticated={Boolean(authState.user || authState.operatorUnlocked || !authState.authRequired)} onOpenChart={(sym) => handleSelectSymbolSynced(sym, '/charts')} onNotice={pushToast} />}
              {currentRoute.view === 'EMA_OBSERVER' && (
                <EmaObserverView
                  watchlist={watchlist}
                  userPrefs={userPrefs}
                  lastEmaAlert={lastEmaAlert}
                  lastEmaSnapshot={lastEmaSnapshot}
                  wsStatus={wsStatus}
                  authenticated={Boolean(authState.authenticated)}
                  onNotice={pushToast}
                />
              )}
              {currentRoute.view === 'AI_OFFICER' && <AiView selectedSymbol={selectedSymbol} analysis={analysis} chatMessages={chatMessages} setChatMessages={setChatMessages} onOpenChart={(sym) => handleSelectSymbolSynced(sym, '/charts')} />}
              {currentRoute.view === 'HELP' && <HelpCentreView onNavigate={navigate} initialTopicId={helpTopicId} onReplayOnboarding={() => navigate('/onboarding')} />}
              {currentRoute.view === 'SETTINGS' && (
                <SettingsView
                  authenticated={Boolean(authState.user || authState.operatorUnlocked || !authState.authRequired)}
                  theme={theme}
                  onToggleTheme={toggleTheme}
                  userPrefs={userPrefs}
                  onUpdatePrefs={updateUserPrefs}
                  executionState={executionState}
                  onSetOperatingMode={setOperatingMode}
                  onSwitchEnvironment={async (environment, broker) => {
                    const res = await fetch('/api/execution/environment', {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ environment, broker, confirmLiveAuthorization: environment === 'LIVE' })
                    });
                    if (res.status === 401) {
                      window.dispatchEvent(new CustomEvent('sid:auth-required'));
                      return { message: 'Operator authentication required' };
                    }
                    const json = await res.json();
                    await refreshExecutionState();
                    if (!res.ok) {
                      pushToast(json.error?.message || 'Environment update blocked', 'error');
                      return { message: json.error?.message || 'Blocked' };
                    }
                    pushToast(`Execution environment set to ${json.data?.environment}`, 'info');
                    return { message: `Environment: ${json.data?.environment}` };
                  }}
                  onResetDefaults={() => updateUserPrefs({
                    preferredMarket: 'ALL',
                    experienceLevel: 'INTERMEDIATE',
                    tradingStyle: 'INTRADAY',
                    chartLayout: 'ADVANCED',
                    riskProfile: 'MODERATE',
                    signalPreference: 'BOTH',
                    accentColor: '#20C9A6',
                    density: 'COMFORTABLE',
                    bullColor: '#20C997',
                    bearColor: '#F06464',
                    showGrid: true,
                    showVolume: true
                  })}
                />
              )}
            </Suspense>
          </div>
          <TickerMarquee
            watchlist={watchlist}
            selectedSymbol={selectedSymbol}
            onSelectSymbol={(sym) => handleSelectSymbolSynced(sym, '/charts')}
          />
        </main>
      </div>

      {/* Mobile 5-Tab Bottom Navigation: Home, Charts, Strategies, News, More */}
      <nav className="mobile-bottom-nav" aria-label="Mobile quick navigation">
        {[
          { path: '/dashboard', label: 'Home', icon: 'home' },
          { path: '/charts', label: 'Charts', icon: 'chart' },
          { path: '/strategies', label: 'Strategies', icon: 'layers' },
          { path: '/news', label: 'News', icon: 'news' }
        ].map((b) => (
          <button
            key={b.path}
            type="button"
            onClick={() => {
              setMobileNavOpen(false);
              if (b.path === '/charts') {
                navigate('/charts', { symbol: selectedSymbol, tf: selectedTimeframe });
              } else {
                navigate(b.path);
              }
            }}
            aria-current={pathname === b.path ? 'page' : undefined}
            className={`mobile-bottom-btn ${pathname === b.path ? 'active' : ''}`}
          >
            <Icon name={b.icon} size={16} />
            <span>{b.label}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setMobileNavOpen((v) => !v)}
          className={`mobile-bottom-btn ${mobileNavOpen ? 'active' : ''}`}
          aria-expanded={mobileNavOpen}
          style={{ position: 'relative' }}
        >
          <Icon name="menu" size={16} />
          <span>More{unreadAlerts > 0 ? ` (${unreadAlerts})` : ''}</span>
        </button>
      </nav>

      {/* Global Ctrl+K Command Centre Modal */}
      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        watchlist={watchlist}
        favoriteSymbols={userPrefs.favoriteSymbols || []}
        onSelectSymbol={setSelectedSymbol}
        onAddSymbol={addSymbol}
        onNavigate={navigate}
      />

      {/* Operator Session / Account Unlock Modal on 401 */}
      {authModalOpen && (
        <div className="modal-backdrop" onClick={() => setAuthModalOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="auth-modal-title" className="modal-panel" style={{ maxWidth: '410px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 id="auth-modal-title" style={{ fontSize: '15px', fontWeight: 600 }}>Authentication Required</h3>
              <button type="button" onClick={() => setAuthModalOpen(false)} className="btn" aria-label="Close authentication modal" style={{ minHeight: '28px', padding: '4px 8px' }}>Esc</button>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>
              Enter your operator API token or sign in with your SID ALGO account.
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAuthError('');
                try {
                  setExplicitSignedOut(false);
                  await loginOperator(tokenInput);
                  setTokenInput('');
                  setAuthModalOpen(false);
                } catch (err) {
                  setAuthError(err.message);
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}
            >
              <label htmlFor="modal-op-token" style={{ position: 'absolute', left: '-9999px' }}>Operator API token</label>
              <input
                id="modal-op-token"
                name="operator-token"
                type="password"
                autoComplete="off"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="Operator API token…"
                style={{ padding: '10px 12px', background: 'var(--bg-card)', color: 'var(--text-main)', border: '1px solid var(--accent-cyan)', borderRadius: '6px', fontSize: '13px' }}
              />
              {authError && <div role="alert" style={{ color: 'var(--accent-red)', fontSize: '12px' }}>{authError}</div>}
              <button type="submit" className="btn btn-primary" style={{ padding: '10px 12px' }}>Unlock with Operator Token</button>
              <button type="button" onClick={() => { setAuthModalOpen(false); setIntendedPath(pathname); navigate('/login'); }} className="btn" style={{ padding: '8px 12px' }}>Sign In with Email Account →</button>
            </form>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      {logoutConfirmOpen && (
        <div className="modal-backdrop" onClick={() => setLogoutConfirmOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="logout-modal-title" className="modal-panel" style={{ maxWidth: '380px' }} onClick={(e) => e.stopPropagation()}>
            <h3 id="logout-modal-title" style={{ fontSize: '15px', fontWeight: 600, marginBottom: '8px' }}>Confirm Sign Out</h3>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '16px' }}>
              Your workspace preferences and journal remain saved. Sign out of this session?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button type="button" onClick={() => setLogoutConfirmOpen(false)} className="btn">Cancel</button>
              <button
                type="button"
                onClick={async () => {
                  setLogoutConfirmOpen(false);
                  try { localStorage.setItem('sid_explicit_logout', '1'); } catch {}
                  setExplicitSignedOut(true);
                  await logoutOperator();
                  navigate('/login', { replace: true });
                }}
                className="btn btn-primary"
              >
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cross-Device Standalone App Install Guide Modal */}
      {installModalOpen && (
        <div className="modal-backdrop" onClick={() => setInstallModalOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="install-modal-title" className="modal-panel" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 id="install-modal-title" style={{ fontSize: '15px', fontWeight: 600 }}>Install SID ALGO Standalone App</h3>
              <button type="button" onClick={() => setInstallModalOpen(false)} className="btn" style={{ minHeight: '28px', padding: '4px 8px' }}>Close</button>
            </div>
            <img src="/guides/guide-pwa-install.svg" width="460" height="220" alt="SID ALGO Installation Guide" style={{ width: '100%', height: 'auto', borderRadius: '6px', marginBottom: '12px' }} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px', color: 'var(--accent-silver)' }}>
              <div><strong style={{ fontWeight: 600 }}>Desktop (Chrome / Edge):</strong> Click the Install icon in the address bar or Browser Menu → Install SID ALGO.</div>
              <div><strong style={{ fontWeight: 600 }}>Android (Chrome):</strong> Tap Menu → Install app / Add to Home screen.</div>
              <div><strong style={{ fontWeight: 600 }}>iPhone / iPad (Safari):</strong> Tap Share → Add to Home Screen.</div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="toast-stack" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast" style={{ borderColor: t.type === 'error' ? 'var(--accent-red)' : t.type === 'success' ? 'var(--accent-green)' : 'var(--accent-cyan)' }}>
              <span>{t.text}</span>
              <button onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '14px' }}>×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default App;
