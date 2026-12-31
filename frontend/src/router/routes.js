import { useState, useEffect, useCallback } from 'react';

export const ROUTE_TABLE = {
  '/': {
    path: '/',
    view: 'LANDING',
    title: 'SID ALGO',
    section: 'Public',
    description: 'Quantitative Intelligence & Institutional Trading Platform',
    parentPath: null,
    protected: false,
    helpTopicId: 'navigation-command'
  },
  '/login': {
    path: '/login',
    view: 'AUTH_LOGIN',
    title: 'Sign In',
    section: 'Account',
    description: 'Sign in to your SID ALGO workstation',
    parentPath: '/',
    protected: false,
    helpTopicId: 'onboarding-account-security'
  },
  '/register': {
    path: '/register',
    view: 'AUTH_REGISTER',
    title: 'Create Account',
    section: 'Account',
    description: 'Register a new SID ALGO account',
    parentPath: '/',
    protected: false,
    helpTopicId: 'onboarding-account-security'
  },
  '/forgot-password': {
    path: '/forgot-password',
    view: 'AUTH_FORGOT',
    title: 'Password Recovery',
    section: 'Account',
    description: 'Recover or reset account password',
    parentPath: '/login',
    protected: false,
    helpTopicId: 'onboarding-account-security'
  },
  '/verify-email': {
    path: '/verify-email',
    view: 'AUTH_VERIFY',
    title: 'Verify Email',
    section: 'Account',
    description: 'Confirm your registered email address',
    parentPath: '/login',
    protected: true,
    helpTopicId: 'onboarding-account-security'
  },
  '/onboarding': {
    path: '/onboarding',
    view: 'ONBOARDING',
    title: 'Workspace Setup',
    section: 'Getting Started',
    description: 'Configure your market preferences, experience level, and trading style',
    parentPath: '/dashboard',
    protected: false,
    helpTopicId: 'onboarding-account-security'
  },
  '/dashboard': {
    path: '/dashboard',
    view: 'OVERVIEW',
    title: 'Home',
    section: 'Overview',
    description: 'Live market prices, today’s verified AI decision, alerts & quick navigation',
    parentPath: '/',
    protected: true,
    helpTopicId: 'navigation-command'
  },
  '/charts': {
    path: '/charts',
    view: 'CHARTS',
    title: 'Charts',
    section: 'Markets',
    description: 'Dedicated full-screen interactive candlesticks, drawing tools & indicators',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'trading-workspace'
  },
  '/workspace': {
    path: '/workspace',
    view: 'TERMINAL',
    title: 'Pro Workspace',
    section: 'Markets',
    description: '3-panel watchlist, chart, orderflow footprint & live execution drawer',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'trading-workspace'
  },
  '/strategies': {
    path: '/strategies',
    view: 'STRATEGIES',
    title: 'Strategy Marketplace',
    section: 'Strategies',
    description: 'Browse verified strategies, inspect performance metrics & choose active rules',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'backtesting-replay'
  },
  '/ema-observer': {
    path: '/ema-observer',
    view: 'EMA_OBSERVER',
    title: 'Shubham Gadekar · 10/200 EMA',
    section: 'Market Intelligence',
    description: '10 EMA Rejection + 200 EMA Magnetic Line automated market observation & notifications',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'data-health-feeds'
  },
  '/scanner': {
    path: '/scanner',
    view: 'SCANNER',
    title: 'Market Scanner',
    section: 'Market Intelligence',
    description: 'Multi-asset trend, HTF alignment, confluence score & setup screener',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'trading-workspace'
  },
  '/ai': {
    path: '/ai',
    view: 'AI_OFFICER',
    title: 'AI Intelligence',
    section: 'Market Intelligence',
    description: 'Regime detection, BOS/CHoCH/FVG structure reasoning, adversarial setup challenge & verification',
    parentPath: '/workspace',
    protected: true,
    helpTopicId: 'ai-smc-intelligence'
  },
  '/news': {
    path: '/news',
    view: 'NEWS',
    title: 'News & Economic Events',
    section: 'Market Intelligence',
    description: 'Breaking headlines, FRED/calendar surprise releases, +15m/+30m/+60m market impact & SEC filings',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'data-health-feeds'
  },
  '/macro': {
    path: '/macro',
    view: 'MACRO',
    title: 'Macro Context',
    section: 'Market Intelligence',
    description: 'Real yields (DFII10), Dollar Index (DTWEXBGS), CFTC gold positioning & Fear/Greed telemetry',
    parentPath: '/news',
    protected: true,
    helpTopicId: 'data-health-feeds'
  },
  '/paper': {
    path: '/paper',
    view: 'PAPER',
    title: 'Strategy Risk Desk',
    section: 'Risk & Execution',
    description: 'Simple risk-per-trade settings, stop/target controls, order sizing & Paper vs Live mode',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'risk-paper-execution'
  },
  '/backtesting': {
    path: '/backtesting',
    view: 'RESEARCH',
    title: 'AI Backtesting Studio',
    section: 'Analytics',
    description: 'Describe a strategy in plain English, confirm extracted rules & verify on historical bars',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'backtesting-replay'
  },
  '/replay': {
    path: '/replay',
    view: 'REPLAY',
    title: 'Market Replay Studio',
    section: 'Analytics',
    description: 'Step-by-step historical candle replay with strict PIT isolation',
    parentPath: '/backtesting',
    protected: true,
    helpTopicId: 'backtesting-replay'
  },
  '/journal': {
    path: '/journal',
    view: 'JOURNAL',
    title: 'Trade Journal & Performance',
    section: 'Analytics',
    description: 'Closed trade audit log, R-multiple analytics, CSV import/export & AI post-mortem interviews',
    parentPath: '/paper',
    protected: true,
    helpTopicId: 'backtesting-replay'
  },
  '/alerts': {
    path: '/alerts',
    view: 'ALERTS',
    title: 'System Health, Alerts & Ledger',
    section: 'Risk Management',
    description: 'Alert rules, webhook delivery logs, provider health diagnostics & cryptographic signal ledger',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'data-health-feeds'
  },
  '/settings': {
    path: '/settings',
    view: 'SETTINGS',
    title: 'Account & Preferences',
    section: 'Account',
    description: 'Profile, workspace complexity, theme, operating mode & AES-256-GCM broker vault',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'onboarding-account-security'
  },
  '/help': {
    path: '/help',
    view: 'HELP',
    title: 'Help Centre & User Guide',
    section: 'Help',
    description: 'Interactive documentation, visual step-by-step guides, glossary & grounded Q&A',
    parentPath: '/dashboard',
    protected: false,
    helpTopicId: 'navigation-command'
  },
  '/terms': {
    path: '/terms',
    view: 'LEGAL_TERMS',
    title: 'Terms of Service',
    section: 'Legal',
    description: 'Platform terms of use, risk disclosures, and analytical scope',
    parentPath: '/',
    protected: false,
    helpTopicId: 'navigation-command'
  },
  '/privacy': {
    path: '/privacy',
    view: 'LEGAL_PRIVACY',
    title: 'Privacy Policy',
    section: 'Legal',
    description: 'Session cookie handling, encrypted vault storage, and upstream data feeds',
    parentPath: '/',
    protected: false,
    helpTopicId: 'onboarding-account-security'
  }
};

export const PATH_ALIASES = {
  '/overview': '/dashboard',
  '/home': '/dashboard',
  '/terminal': '/workspace',
  '/analysis': '/workspace',
  '/portfolio': '/paper',
  '/risk': '/paper',
  '/account': '/settings',
  '/guide': '/help'
};

export function resolveRoute(rawPath) {
  const clean = String(rawPath || '/').split('?')[0].replace(/\/+$/, '') || '/';
  const aliased = PATH_ALIASES[clean] || clean;
  return ROUTE_TABLE[aliased] || ROUTE_TABLE['/dashboard'];
}

export function parseUrlParams(search = (typeof window !== 'undefined' ? window.location.search : '')) {
  try {
    const sp = new URLSearchParams(search || '');
    const sym = sp.get('symbol')?.trim().toUpperCase().replace(/[^A-Z0-9._-]/g, '');
    const tfRaw = sp.get('tf')?.trim();
    const validTf = ['1m', '3m', '5m', '15m', '30m', '1H', '4H', '1D', '1W'].includes(tfRaw) ? tfRaw : null;
    return { symbol: sym || null, tf: validTf };
  } catch {
    return { symbol: null, tf: null };
  }
}

function buildTargetHref(resolvedPath, explicitSearch, symbol, tf) {
  const sp = new URLSearchParams(explicitSearch || '');
  if (symbol) sp.set('symbol', String(symbol).toUpperCase());
  if (tf) sp.set('tf', String(tf));
  const qs = sp.toString();
  return qs ? `${resolvedPath}?${qs}` : resolvedPath;
}

export function useAppRouter() {
  const [pathname, setPathname] = useState(() => resolveRoute(window.location.pathname).path);
  const [urlQuery, setUrlQuery] = useState(() => parseUrlParams(window.location.search));
  const [historyStack, setHistoryStack] = useState([resolveRoute(window.location.pathname).path]);
  const [intendedPath, setIntendedPath] = useState(null);

  useEffect(() => {
    const onPop = () => {
      const next = resolveRoute(window.location.pathname).path;
      setPathname(next);
      setUrlQuery(parseUrlParams(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((targetPath, { replace = false, symbol = null, tf = null } = {}) => {
    const raw = String(targetPath || '/');
    const [pathPart, searchPart] = raw.split('?');
    const resolved = resolveRoute(pathPart).path;
    const href = buildTargetHref(resolved, searchPart, symbol, tf);
    const currentHref = `${window.location.pathname}${window.location.search || ''}`;

    if (href !== currentHref) {
      if (replace) {
        window.history.replaceState({}, '', href);
      } else {
        window.history.pushState({}, '', href);
      }
    }
    setPathname(resolved);
    setUrlQuery(parseUrlParams(href.includes('?') ? href.split('?')[1] : ''));
    setHistoryStack((prev) => {
      if (replace) return [...prev.slice(0, -1), resolved];
      if (prev[prev.length - 1] === resolved) return prev;
      return [...prev.slice(-19), resolved];
    });
  }, []);

  const syncUrlParams = useCallback(({ symbol = null, tf = null, push = false } = {}) => {
    const resolved = resolveRoute(window.location.pathname).path;
    if (!['/charts', '/workspace', '/replay', '/ai'].includes(resolved)) return;
    const sp = new URLSearchParams(window.location.search || '');
    if (symbol) sp.set('symbol', String(symbol).toUpperCase());
    if (tf) sp.set('tf', String(tf));
    const qs = sp.toString();
    const href = qs ? `${resolved}?${qs}` : resolved;
    const currentHref = `${window.location.pathname}${window.location.search || ''}`;
    if (href !== currentHref) {
      if (push) window.history.pushState({}, '', href);
      else window.history.replaceState({}, '', href);
      setUrlQuery(parseUrlParams(qs));
    }
  }, []);

  const goBack = useCallback(() => {
    const route = resolveRoute(pathname);
    if (historyStack.length > 1) {
      window.history.back();
      return;
    }
    if (route.parentPath) {
      navigate(route.parentPath);
    } else {
      navigate('/');
    }
  }, [pathname, historyStack.length, navigate]);

  const currentRoute = resolveRoute(pathname);

  return {
    pathname,
    urlSymbol: urlQuery.symbol,
    urlTimeframe: urlQuery.tf,
    currentRoute,
    navigate,
    syncUrlParams,
    goBack,
    canGoBack: historyStack.length > 1 || Boolean(currentRoute.parentPath),
    intendedPath,
    setIntendedPath
  };
}
