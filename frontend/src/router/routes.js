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
    title: 'Control Centre',
    section: 'Overview',
    description: 'SID Intelligence Centre, market status, monitored assets, and contextual next steps',
    parentPath: '/',
    protected: true,
    helpTopicId: 'navigation-command'
  },
  '/workspace': {
    path: '/workspace',
    view: 'TERMINAL',
    title: 'Trading Workspace',
    section: 'Market Intelligence',
    description: '3-panel resizable watchlist, advanced chart, AI structure intelligence & live positions drawer',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'trading-workspace'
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
    title: 'Strategies, Portfolio & Risk',
    section: 'Algorithmic Trading',
    description: 'Strategy Registry, Autonomous Paper Bot, 13-Gate Risk Firewall & Execution Desk',
    parentPath: '/dashboard',
    protected: true,
    helpTopicId: 'risk-paper-execution'
  },
  '/backtesting': {
    path: '/backtesting',
    view: 'RESEARCH',
    title: 'Backtesting & Time Machine',
    section: 'Analytics',
    description: 'Point-in-time historical BacktestEngine, 70/30 Walk-Forward OOS, Concept Edge Lab & CUSUM Drift',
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
  }
};

export const PATH_ALIASES = {
  '/overview': '/dashboard',
  '/terminal': '/workspace',
  '/analysis': '/workspace',
  '/strategies': '/paper',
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

export function useAppRouter() {
  const [pathname, setPathname] = useState(() => resolveRoute(window.location.pathname).path);
  const [historyStack, setHistoryStack] = useState([resolveRoute(window.location.pathname).path]);
  const [intendedPath, setIntendedPath] = useState(null);

  useEffect(() => {
    const onPop = () => {
      const next = resolveRoute(window.location.pathname).path;
      setPathname(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((targetPath, { replace = false } = {}) => {
    const resolved = resolveRoute(targetPath).path;
    if (resolved !== window.location.pathname) {
      if (replace) {
        window.history.replaceState({}, '', resolved);
      } else {
        window.history.pushState({}, '', resolved);
      }
    }
    setPathname(resolved);
    setHistoryStack((prev) => {
      if (replace) return [...prev.slice(0, -1), resolved];
      if (prev[prev.length - 1] === resolved) return prev;
      return [...prev.slice(-19), resolved];
    });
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
    currentRoute,
    navigate,
    goBack,
    canGoBack: historyStack.length > 1 || Boolean(currentRoute.parentPath),
    intendedPath,
    setIntendedPath
  };
}
