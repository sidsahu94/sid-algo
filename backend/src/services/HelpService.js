/**
 * Grounded Application Help, Interactive User Guide & Glossary Service
 * Answers user questions strictly from verified SID ALGO capabilities with visual guide references.
 * Explicitly responds when a question is outside available application documentation.
 */

export const GLOSSARY_TERMS = [
  { term: 'BOS', fullName: 'Break of Structure', summary: 'A confirmed candle close beyond a protected swing high (uptrend) or swing low (downtrend) confirming trend continuation.', visual: '/guides/guide-smc-structure.svg' },
  { term: 'CHoCH', fullName: 'Change of Character', summary: 'The first structural close breaking the most recent counter-trend swing point, signaling a potential trend shift.', visual: '/guides/guide-smc-structure.svg' },
  { term: 'FVG', fullName: 'Fair Value Gap', summary: 'A 3-candle price imbalance where bar 1 high and bar 3 low (or vice versa) leave an unfilled liquidity void and Consequent Encroachment midpoint.', visual: '/guides/guide-smc-structure.svg' },
  { term: 'OB', fullName: 'Order Block', summary: 'The final opposing candle preceding an impulsive displacement move that breaks market structure.', visual: '/guides/guide-smc-structure.svg' },
  { term: 'Liquidity Sweep', fullName: 'Stop-Hunt / Wick Rejection', summary: 'Price probes above a prior swing high or below a prior swing low to trigger resting stops, then closes back inside the range.', visual: '/guides/guide-smc-structure.svg' },
  { term: 'ATR', fullName: 'Average True Range', summary: 'Volatility measurement averaging bar-to-bar true price ranges; used to calibrate dynamic stops and normalise forward event returns.', visual: '/guides/guide-risk-execution.svg' },
  { term: 'RSI / EMA', fullName: 'Momentum & Moving Averages', summary: 'RSI measures overbought/oversold momentum across 14 bars; EMA weights recent closes to track dynamic trend support.', visual: '/guides/guide-trading-workspace.svg' },
  { term: 'Support / Resistance', fullName: 'Clustered Reaction Levels', summary: 'Horizontal liquidity zones formed by repeated swing highs/lows where buyers or sellers previously defended price.', visual: '/guides/guide-trading-workspace.svg' },
  { term: 'Fibonacci / OTE', fullName: 'Optimal Trade Entry Retracement', summary: 'Deals with equilibrium (50%) and 62%–79% discount/premium retracement pockets inside a confirmed impulse dealing range.', visual: '/guides/guide-smc-structure.svg' },
  { term: 'Risk / Reward', fullName: 'R-Multiple Ratio', summary: 'Potential target distance divided by initial stop-loss distance. Risk Firewall enforces your configured minimum R:R before execution.', visual: '/guides/guide-risk-execution.svg' },
  { term: 'Drawdown', fullName: 'Peak-to-Trough Equity Decline', summary: 'Percentage decline from maximum closed or intraday equity peak to subsequent trough.', visual: '/guides/guide-risk-execution.svg' },
  { term: 'Slippage & Spread', fullName: 'Execution Friction Costs', summary: 'Spread is the live bid/ask gap; slippage is adverse fill drift applied transparently during paper orders and backtests.', visual: '/guides/guide-backtest-replay.svg' },
  { term: 'Margin & Position Sizing', fullName: 'Risk-Capped Unit Allocation', summary: 'Calculates exact lot/share quantity from max USD risk per trade divided by stop distance and quote-to-USD FX conversion.', visual: '/guides/guide-risk-execution.svg' }
];

export const HELP_TOPICS = [
  {
    id: 'navigation-command',
    category: 'Navigation & Quick Actions',
    title: 'Using Navigation, Back History & Command Centre (Ctrl+K)',
    summary: 'Move effortlessly between Control Centre, Trading Workspace, AI Intelligence, Risk, and Backtesting without losing workflow context.',
    keywords: ['navigate', 'navigation', 'sidebar', 'back', 'breadcrumb', 'ctrl+k', 'command', 'search', 'shortcut', 'find', 'menu', 'overview'],
    imageUrl: '/guides/guide-shell-navigation.svg',
    imageAlt: 'SID ALGO application shell diagram showing collapsible sidebar, breadcrumbs, back button, and Ctrl+K command palette',
    targetRoute: '/dashboard',
    whatItDoes: 'Coordinates all platform workspaces under one collapsible shell with full browser-history Back navigation, breadcrumbs, and a keyboard-driven Command Palette.',
    inputsRequired: 'Press Ctrl+K (or Cmd+K on macOS) or click the Search bar in the top header.',
    expectedOutput: 'Instant jump to any instrument (BTCUSDT, XAUUSD, EURUSD, NVDA), workspace view, or documentation topic.',
    limitations: 'Private account and execution routes require an active authenticated session when API_AUTH_TOKEN is enforced.',
    steps: [
      'Open or collapse the left Sidebar anytime using the collapse button to reclaim horizontal chart space.',
      'Press Ctrl+K (or click Command Centre in the top bar) to search symbols, open AI Intelligence, inspect Risk, or search guides.',
      'Use the Back button or header breadcrumbs on any page to return to your prior step without losing active inputs.',
      'Use Alt+1 through Alt+7 inside the Trading Workspace to switch chart timeframes rapidly.'
    ]
  },
  {
    id: 'trading-workspace',
    category: 'Trading Workspace',
    title: 'Universal Instrument Selector & 3-Panel Resizable Workspace',
    summary: 'Select Crypto, Forex, Commodities, or Indices and drag panel splitters or collapse panes to customize your workstation.',
    keywords: ['workspace', 'panel', 'resize', 'collapse', 'chart', 'instrument', 'watchlist', 'timeframe', 'drawing', 'indicator', 'simple', 'advanced', 'gold', 'xauusd', 'crypto', 'forex'],
    imageUrl: '/guides/guide-trading-workspace.svg',
    imageAlt: 'Annotated diagram of SID ALGO 3-panel resizable trading workspace, market category selector, and bottom positions drawer',
    targetRoute: '/workspace',
    whatItDoes: 'Unifies instrument screening (left), multi-timeframe Canvas charting + drawing tools (centre), AI & technical intelligence (right), and live positions/orders below.',
    inputsRequired: 'Choose a market category (Crypto, Forex, Commodities, Indices), select an instrument (e.g. XAUUSD), and pick your timeframe (1m–1D).',
    expectedOutput: 'Synchronised candles, active technical overlays, AI signal scoring, and paper position markers with live price updates.',
    limitations: 'XAUUSD and XAGUSD stream via COMEX futures proxy when using Yahoo fallback feeds and display proxy notices outside active hours.',
    steps: [
      'Use the Universal Market & Instrument selector in the top header or Left Watchlist to switch between Crypto, Forex, Commodities, and Equities/Indices.',
      'Drag the vertical dividers between Watchlist, Chart, and AI Analysis panels—or click collapse buttons—to focus on the chart.',
      'Toggle Simple vs Advanced chart layout, trading style (Scalping / Intraday / Swing / Position), and experience tier in Workspace Controls.',
      'Open the collapsible bottom Execution Drawer to inspect Open Positions, Pending Orders, Trade History, Strategy Performance, and Execution Logs.'
    ]
  },
  {
    id: 'ai-smc-intelligence',
    category: 'AI & Market Structure',
    title: 'Understanding AI Intelligence, Confidence Scores & SMC Detections',
    summary: 'Inspect market regime, BOS/CHoCH, Order Blocks, Fair Value Gaps, Liquidity Sweeps, contradicting factors, and No-Trade verdicts.',
    keywords: ['ai', 'intelligence', 'smc', 'bos', 'choch', 'fvg', 'order block', 'ob', 'liquidity', 'sweep', 'signal', 'confidence', 'no-trade', 'explanation', 'regime', 'mtf'],
    imageUrl: '/guides/guide-smc-structure.svg',
    imageAlt: 'Visual guide showing SID ALGO AI Intelligence cards, BOS/CHoCH structure, Order Blocks, Fair Value Gaps, and No-Trade veto gates',
    targetRoute: '/ai',
    whatItDoes: 'Combines deterministic multi-timeframe quantitative rules, SMC/ICT geometry, macro/news risk, and numeric verification rather than generic chatbot text.',
    inputsRequired: 'Select an instrument and timeframe with valid closed market candles.',
    expectedOutput: 'Structured setup state (CONFIRMED, POTENTIAL, WATCH, or NO_TRADE), Entry/SL/TP levels, supporting vs opposing factors, and exact timestamps.',
    limitations: 'Confidence is a weighted factor-agreement index—never a win probability—and NO_TRADE automatically activates when conditions are unclear or degraded.',
    steps: [
      'Open AI Intelligence from the sidebar or the right panel of the Trading Workspace.',
      'Review Data Timestamp, Feed Source, and Market Regime before reading any directional bias.',
      'Compare Supporting Evidence against Contradictions and Missing Factors (e.g. counter-trend HTF or low RVOL).',
      'Inspect Entry, Stop-Loss, and Take-Profit reasoning or run an Adversarial Challenge to stress-test a setup against risk gates.'
    ]
  },
  {
    id: 'risk-paper-execution',
    category: 'Risk & Execution',
    title: '13-Gate Risk Firewall, Position Sizing & Kill Switch Controls',
    summary: 'Size trades safely from USD risk limits, inspect paper execution quality, and maintain strict separation from live broker routing.',
    keywords: ['risk', 'firewall', 'size', 'sizing', 'stop loss', 'sl', 'tp', 'kill switch', 'paper', 'live', 'order', 'execution', 'leverage', 'drawdown', 'exposure'],
    imageUrl: '/guides/guide-risk-execution.svg',
    imageAlt: 'Diagram of the SID ALGO 13-Gate Risk Firewall, R:R calculator, Kill Switch, and Paper vs Live isolation workflow',
    targetRoute: '/risk',
    whatItDoes: 'Validates every manual and automated order against stop-loss presence, R:R floor, max USD risk per trade, daily loss cap, and calendar blackouts.',
    inputsRequired: 'Symbol, direction (BUY/SELL), entry reference, stop loss, and optional take profit.',
    expectedOutput: 'Exact quote-converted unit size, notional exposure, pass/fail gate checklist, and server-side fill pricing when executed.',
    limitations: 'Live broker execution remains locked until an authorized operator enables LIVE mode with verified exchange/broker API keys on the server.',
    steps: [
      'Navigate to Risk Management -> Risk Rules or Paper Execution Desk.',
      'Set your budget, max loss per trade ($), max daily loss ($), minimum R:R ratio, and Require Stop Loss toggle.',
      'Always click "Size & Check Risk" before submitting any order to verify all 13 gates pass cleanly.',
      'Use "Emergency Kill Switch" anytime to halt automated bots, cancel resting pending orders, and flatten open paper exposure.'
    ]
  },
  {
    id: 'backtesting-replay',
    category: 'Strategies & Backtesting',
    title: 'Point-in-Time Backtesting, Strategy Comparison, Sensitivity & Replay Studio',
    summary: 'Build, clone, validate, and compare strategies on real historical bars with spread, slippage, funding, sensitivity sweeps, and zero future leakage.',
    keywords: ['backtest', 'backtesting', 'replay', 'walk-forward', 'oos', 'monte carlo', 'cusum', 'drift', 'strategy', 'builder', 'compare', 'sensitivity', 'correlation', 'shadow', 'stop_limit', 'backup', 'fibonacci', 'trendline', 'keltner', 'simulation', 'overfitting'],
    imageUrl: '/guides/guide-backtest-replay.svg',
    imageAlt: 'Visual workflow showing Point-in-Time BacktestEngine, 70/30 Walk-Forward Out-of-Sample parity, and Market Replay Studio',
    targetRoute: '/backtesting',
    whatItDoes: 'Evaluates strategies chronologically bar-by-bar with realistic spread, commission, slippage, overnight funding, strategy comparison, sensitivity heatmaps, Shadow Mode tracking, and historical candle replay.',
    inputsRequired: 'Historical market candles (>= 40–65 closed bars), strategy rules, EMA/ATR grids, or replay setup levels.',
    expectedOutput: 'Trades list, Equity Curve, Win Rate, Profit Factor, Expectancy, Max Drawdown, 70/30 Walk-Forward parity, Sensitivity matrix, and Time Machine session fan.',
    limitations: 'Historical simulations assume deterministic candle OHLC fills and do not represent live order book queue priority.',
    steps: [
      'Open Strategies -> Paper Execution Desk to build, edit, duplicate, or validate strategies, inspect the Portfolio Correlation Matrix, or enable Shadow Mode.',
      'Open Analytics -> Backtesting (Time Machine) to execute real EMA backtests with equity curves, Compare Variants side-by-side, Sensitivity Grids, and 70/30 Walk-Forward OOS checks.',
      'Inspect Forward vs Backtest CUSUM Drift to verify whether live/paper performance diverges from baseline expectancy.',
      'Use Market Replay Studio to step candle-by-candle through historical dates or export PNG charts and JSON configuration backups from Alerts & System Health.'
    ]
  },
  {
    id: 'data-health-feeds',
    category: 'Data Reliability & Connectivity',
    title: 'Understanding Live, Delayed, Stale & Disconnected Market States',
    summary: 'Verify feed timestamps, provider diagnostics, and why SID ALGO blocks automated execution during stale or closed sessions.',
    keywords: ['data', 'live', 'delayed', 'stale', 'disconnected', 'offline', 'websocket', 'health', 'feed', 'timestamp', 'closed', 'provider', 'reconnect', 'error'],
    imageUrl: '/guides/guide-data-health-feeds.svg',
    imageAlt: 'SID ALGO Data Quality Intelligence diagram contrasting Healthy Live streams vs Delayed, Stale, and Market Closed gates',
    targetRoute: '/alerts',
    whatItDoes: 'Continuously scores quote freshness, outlier rejections, gap continuity, and WebSocket sequence integrity across every watchlist symbol.',
    inputsRequired: 'Automatic telemetry from connected Binance/Bybit/Coinbase WebSocket and Yahoo Finance/FRED/CFTC pollers.',
    expectedOutput: 'Per-symbol 0–100 health score and explicit badge: LIVE, DELAYED, STALE, CLOSED, or OFFLINE.',
    limitations: 'When offline or when market exchanges are closed (e.g. weekend equities/COMEX), automated order placement stays disabled rather than fabricating ticks.',
    steps: [
      'Check the top header Market Feed pill (`DATA LIVE · H:xx`) and WebSocket status anytime.',
      'Hover over gold/silver (`XAUUSD`/`XAGUSD`) or equity badges in the Watchlist to confirm session state (`CLOSED`, `DELAYED`, or proxy source).',
      'Open System Health & Alerts to inspect provider health checks, quarantined bad ticks, and cryptographic signal ledger verification.'
    ]
  },
  {
    id: 'pwa-install-mobile',
    category: 'App Installation & Devices',
    title: 'Installing SID ALGO as a Standalone Desktop or Mobile App (PWA)',
    summary: 'Install SID ALGO on Windows, macOS, Linux, Android Chrome, or iPhone/iPad Safari and receive clean update prompts.',
    keywords: ['install', 'pwa', 'app', 'desktop', 'mobile', 'android', 'iphone', 'ios', 'safari', 'chrome', 'edge', 'offline', 'update'],
    imageUrl: '/guides/guide-pwa-install.svg',
    imageAlt: 'Step-by-step visual guide for installing SID ALGO PWA on Windows/macOS, Android Chrome, and iOS Safari',
    targetRoute: '/settings',
    whatItDoes: 'Packages SID ALGO as an installable Progressive Web App with standalone window mode, safe offline shell caching, and update notifications.',
    inputsRequired: 'HTTPS context (or localhost development) in a compatible modern browser.',
    expectedOutput: 'Standalone desktop window or mobile home-screen app icon opening directly into SID ALGO.',
    limitations: 'iOS Safari requires manual "Share -> Add to Home Screen" because Apple restricts browser beforeinstallprompt APIs; offline mode blocks live order submission safely.',
    steps: [
      'On Windows/macOS/Linux (Chrome or Edge) or Android Chrome, click "Install App" in the header when available or use your browser address-bar Install icon.',
      'On iPhone/iPad Safari, tap Share -> Add to Home Screen.',
      'On mobile viewports, use the bottom navigation bar (`Home`, `Markets`, `Workspace`, `Portfolio`, `More`) tailored for touch ergonomics.',
      'When a new deploy ships, click "Update App" in the update prompt banner to activate the new version safely without clearing your workspace.'
    ]
  },
  {
    id: 'onboarding-account-security',
    category: 'Account & Onboarding',
    title: 'Account Registration, Onboarding Preferences & Broker Vault Security',
    summary: 'Create an account, customize your trading profile, replay the guided tour, and encrypt optional broker credentials.',
    keywords: ['account', 'login', 'register', 'signup', 'password', 'forgot', 'reset', 'onboarding', 'tour', 'profile', 'preferences', 'vault', 'security', 'api key', 'theme', 'light', 'dark'],
    imageUrl: '/guides/guide-shell-navigation.svg',
    imageAlt: 'SID ALGO Account & Onboarding workspace navigation overview',
    targetRoute: '/settings',
    whatItDoes: 'Secures sessions via salted scrypt hashing + HttpOnly cookies, stores preferences per user, and encrypts broker secrets server-side with AES-256-GCM.',
    inputsRequired: 'Email, display name, password (>= 8 chars), and optional onboarding selections.',
    expectedOutput: 'Persisted user profile, customized workspace defaults, and encrypted broker vault storage with redacted UI display.',
    limitations: 'Onboarding preferences never enable automated live trading; exchange secrets are never kept in browser localStorage.',
    steps: [
      'Register or sign in cleanly from the Landing Page; complete email verification if prompted.',
      'Run the 8-step Onboarding Wizard (or replay it anytime from your User Profile menu -> Replay Tour) to choose preferred asset class, skill level, and trading style.',
      'Visit Account -> Settings to switch Light/Dark theme, chart colors, operating mode, or store encrypted broker credentials.'
    ]
  }
];

export class HelpService {
  getOverview() {
    return {
      topics: HELP_TOPICS,
      glossary: GLOSSARY_TERMS,
      updatedAt: '2026-12-08'
    };
  }

  searchTopics(query = '') {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return HELP_TOPICS;
    return HELP_TOPICS.filter((t) =>
      t.title.toLowerCase().includes(q) ||
      t.summary.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.keywords.some((k) => k.includes(q))
    );
  }

  ask(rawQuestion) {
    const q = String(rawQuestion || '').trim();
    if (!q || q.length < 2) {
      return {
        found: false,
        question: q,
        answer: 'Please enter a specific question about using SID ALGO (for example: risk firewall, Ctrl+K search, market replay, or PWA installation).',
        suggestions: HELP_TOPICS.slice(0, 4).map((t) => ({ id: t.id, title: t.title, imageUrl: t.imageUrl, targetRoute: t.targetRoute }))
      };
    }

    const lower = q.toLowerCase();
    const tokens = lower.replace(/[^a-z0-9+/\s-]/g, ' ').split(/\s+/).filter((w) => w.length >= 2);

    // Explicit out-of-scope rejection patterns (predictions, financial advice, external unsupported requests)
    const unsupportedPattern = /\b(predict price|price prediction|will btc|will gold|stock tip|buy now|financial advice|tax return|weather|recipe|joke|metatrader|mt4|mt5|ninjatrader)\b/i;
    if (unsupportedPattern.test(lower)) {
      return {
        found: false,
        question: q,
        answer: 'Sorry, an answer to that question is not available in the SID ALGO application guide.',
        note: 'SID ALGO Help covers verified platform features, quantitative tools, risk controls, data reliability, and account workflows—not price forecasts or unsupported third-party terminals.',
        suggestions: HELP_TOPICS.slice(0, 4).map((t) => ({ id: t.id, title: t.title, imageUrl: t.imageUrl, targetRoute: t.targetRoute }))
      };
    }

    // Score topics
    let bestTopic = null;
    let bestScore = 0;

    for (const topic of HELP_TOPICS) {
      let score = 0;
      const titleLower = topic.title.toLowerCase();
      const summaryLower = topic.summary.toLowerCase();
      for (const kw of topic.keywords) {
        if (lower.includes(kw)) score += kw.length >= 4 ? 4 : 3;
      }
      for (const tok of tokens) {
        if (titleLower.includes(tok)) score += 2.5;
        if (summaryLower.includes(tok)) score += 1.5;
        if (topic.whatItDoes.toLowerCase().includes(tok)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestTopic = topic;
      }
    }

    // Check Glossary match cleanly if question asks "what is <term>" or mentions glossary
    let matchedGlossary = null;
    for (const g of GLOSSARY_TERMS) {
      const gKey = g.term.toLowerCase();
      const gFull = g.fullName.toLowerCase();
      if (lower.includes(gKey) || lower.includes(gFull)) {
        matchedGlossary = g;
        break;
      }
    }

    if (matchedGlossary && bestScore < 4) {
      return {
        found: true,
        question: q,
        topicId: `glossary-${matchedGlossary.term}`,
        title: `${matchedGlossary.term} — ${matchedGlossary.fullName}`,
        answer: matchedGlossary.summary,
        steps: [
          'Open the Trading Workspace or AI Intelligence view to inspect how this metric/structure is evaluated on live closed bars.',
          'Review both supporting evidence and contradicting/invalidation rules before sizing any position.'
        ],
        imageUrl: matchedGlossary.visual,
        imageAlt: `Visual diagram explaining ${matchedGlossary.term} in SID ALGO`,
        targetRoute: '/ai',
        relatedTopics: HELP_TOPICS.slice(0, 3).map((t) => ({ id: t.id, title: t.title }))
      };
    }

    if (!bestTopic || bestScore < 2.5) {
      return {
        found: false,
        question: q,
        answer: 'Sorry, an answer to that question is not available in the SID ALGO application guide.',
        note: 'Try asking about Navigation (Ctrl+K), Trading Workspace panels, AI Intelligence/SMC, Risk Firewall/Kill Switch, Backtesting/Replay, Live/Stale Data Status, Account/Onboarding, or App Installation.',
        suggestions: HELP_TOPICS.slice(0, 4).map((t) => ({ id: t.id, title: t.title, imageUrl: t.imageUrl, targetRoute: t.targetRoute }))
      };
    }

    return {
      found: true,
      question: q,
      topicId: bestTopic.id,
      title: bestTopic.title,
      answer: `${bestTopic.summary} ${bestTopic.whatItDoes}`,
      steps: bestTopic.steps,
      imageUrl: bestTopic.imageUrl,
      imageAlt: bestTopic.imageAlt,
      targetRoute: bestTopic.targetRoute,
      limitations: bestTopic.limitations,
      relatedTopics: HELP_TOPICS.filter((t) => t.id !== bestTopic.id).slice(0, 3).map((t) => ({ id: t.id, title: t.title }))
    };
  }
}
