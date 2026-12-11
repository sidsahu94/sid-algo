/**
 * Symbol Specifications and Execution Parameter Profiles
 */

export const SYMBOL_SPECS = {
  'XAUUSD': {
    symbol: 'XAUUSD',
    name: 'Spot Gold / US Dollar',
    assetClass: 'COMMODITY_METALS',
    quoteCurrency: 'USD',
    baseCurrency: 'XAU',
    contractSize: 100, // 100 troy oz per 1.0 standard lot
    tickSize: 0.01,
    tickValuePerLot: 1.0, // $0.01 * 100 = $1.00
    pipSize: 0.1,
    pipValuePerLot: 10.0, // $0.10 * 100 = $10.00
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 50.0,
    pricePrecision: 2,
    defaultLeverage: 20,
    marginRate: 0.05, // 5%
    volumeType: 'TICK', // OTC spot metals has no centralized volume tape
    dailyCloseHourUTC: 21, // 17:00 America/New_York (21:00 or 22:00 UTC depending on DST)
    weekendGaps: true
  },
  'EURUSD': {
    symbol: 'EURUSD',
    name: 'Euro / US Dollar',
    assetClass: 'FOREX',
    quoteCurrency: 'USD',
    baseCurrency: 'EUR',
    contractSize: 100000, // 100,000 units per standard lot
    tickSize: 0.00001,
    tickValuePerLot: 1.0,
    pipSize: 0.0001,
    pipValuePerLot: 10.0,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 100.0,
    pricePrecision: 5,
    defaultLeverage: 30,
    marginRate: 0.0333,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'GBPUSD': {
    symbol: 'GBPUSD',
    name: 'British Pound / US Dollar',
    assetClass: 'FOREX',
    quoteCurrency: 'USD',
    baseCurrency: 'GBP',
    contractSize: 100000,
    tickSize: 0.00001,
    tickValuePerLot: 1.0,
    pipSize: 0.0001,
    pipValuePerLot: 10.0,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 100.0,
    pricePrecision: 5,
    defaultLeverage: 30,
    marginRate: 0.0333,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'USDJPY': {
    symbol: 'USDJPY',
    name: 'US Dollar / Japanese Yen',
    assetClass: 'FOREX',
    quoteCurrency: 'JPY',
    baseCurrency: 'USD',
    contractSize: 100000,
    tickSize: 0.001,
    tickValuePerLot: 0.67, // Approximate depending on USDJPY rate
    pipSize: 0.01,
    pipValuePerLot: 6.7,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 100.0,
    pricePrecision: 3,
    defaultLeverage: 30,
    marginRate: 0.0333,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'AUDUSD': {
    symbol: 'AUDUSD',
    name: 'Australian Dollar / US Dollar',
    assetClass: 'FOREX',
    quoteCurrency: 'USD',
    baseCurrency: 'AUD',
    contractSize: 100000,
    tickSize: 0.00001,
    tickValuePerLot: 1.0,
    pipSize: 0.0001,
    pipValuePerLot: 10.0,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 100.0,
    pricePrecision: 5,
    defaultLeverage: 30,
    marginRate: 0.0333,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'BTCUSDT': {
    symbol: 'BTCUSDT',
    name: 'Bitcoin / Tether USD',
    assetClass: 'CRYPTO',
    quoteCurrency: 'USDT',
    baseCurrency: 'BTC',
    contractSize: 1.0, // 1 BTC per unit
    tickSize: 0.1,
    tickValuePerLot: 0.1,
    pipSize: 1.0,
    pipValuePerLot: 1.0,
    minLot: 0.001,
    lotStep: 0.001,
    maxLot: 100.0,
    pricePrecision: 2,
    defaultLeverage: 5,
    marginRate: 0.2, // 20%
    volumeType: 'REAL', // Spot/Futures exchange orderbook volume
    dailyCloseHourUTC: 0, // 00:00 UTC
    weekendGaps: false
  },
  'ETHUSDT': {
    symbol: 'ETHUSDT',
    name: 'Ethereum / Tether USD',
    assetClass: 'CRYPTO',
    quoteCurrency: 'USDT',
    baseCurrency: 'ETH',
    contractSize: 1.0,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.1,
    pipValuePerLot: 0.1,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 1000.0,
    pricePrecision: 2,
    defaultLeverage: 5,
    marginRate: 0.2,
    volumeType: 'REAL',
    dailyCloseHourUTC: 0,
    weekendGaps: false
  },
  'SOLUSDT': {
    symbol: 'SOLUSDT',
    name: 'Solana / Tether USD',
    assetClass: 'CRYPTO',
    quoteCurrency: 'USDT',
    baseCurrency: 'SOL',
    contractSize: 1.0,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.1,
    pipValuePerLot: 0.1,
    minLot: 0.1,
    lotStep: 0.1,
    maxLot: 5000.0,
    pricePrecision: 2,
    defaultLeverage: 5,
    marginRate: 0.2,
    volumeType: 'REAL',
    dailyCloseHourUTC: 0,
    weekendGaps: false
  },
  'BNBUSDT': {
    symbol: 'BNBUSDT',
    name: 'BNB / Tether USD',
    assetClass: 'CRYPTO',
    quoteCurrency: 'USDT',
    baseCurrency: 'BNB',
    contractSize: 1.0,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.1,
    pipValuePerLot: 0.1,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 1000.0,
    pricePrecision: 2,
    defaultLeverage: 5,
    marginRate: 0.2,
    volumeType: 'REAL',
    dailyCloseHourUTC: 0,
    weekendGaps: false
  },
  'XRPUSDT': {
    symbol: 'XRPUSDT',
    name: 'Ripple / Tether USD',
    assetClass: 'CRYPTO',
    quoteCurrency: 'USDT',
    baseCurrency: 'XRP',
    contractSize: 1.0,
    tickSize: 0.0001,
    tickValuePerLot: 0.0001,
    pipSize: 0.001,
    pipValuePerLot: 0.001,
    minLot: 1.0,
    lotStep: 1.0,
    maxLot: 100000.0,
    pricePrecision: 4,
    defaultLeverage: 5,
    marginRate: 0.2,
    volumeType: 'REAL',
    dailyCloseHourUTC: 0,
    weekendGaps: false
  },
  'TSLA': {
    symbol: 'TSLA',
    name: 'Tesla, Inc.',
    assetClass: 'EQUITY',
    quoteCurrency: 'USD',
    baseCurrency: 'TSLA',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'NVDA': {
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    assetClass: 'EQUITY',
    quoteCurrency: 'USD',
    baseCurrency: 'NVDA',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'AAPL': {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    assetClass: 'EQUITY',
    quoteCurrency: 'USD',
    baseCurrency: 'AAPL',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'MSFT': {
    symbol: 'MSFT',
    name: 'Microsoft Corporation',
    assetClass: 'EQUITY',
    quoteCurrency: 'USD',
    baseCurrency: 'MSFT',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'SPY': {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF',
    assetClass: 'ETF',
    quoteCurrency: 'USD',
    baseCurrency: 'SPY',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'QQQ': {
    symbol: 'QQQ',
    name: 'Invesco QQQ Trust',
    assetClass: 'ETF',
    quoteCurrency: 'USD',
    baseCurrency: 'QQQ',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'AMD': {
    symbol: 'AMD',
    name: 'Advanced Micro Devices',
    assetClass: 'EQUITY',
    quoteCurrency: 'USD',
    baseCurrency: 'AMD',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 10000,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'XAGUSD': {
    symbol: 'XAGUSD',
    name: 'Spot Silver / US Dollar',
    assetClass: 'COMMODITY_METALS',
    quoteCurrency: 'USD',
    baseCurrency: 'XAG',
    contractSize: 5000,
    tickSize: 0.001,
    tickValuePerLot: 5.0,
    pipSize: 0.01,
    pipValuePerLot: 50.0,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 50.0,
    pricePrecision: 3,
    defaultLeverage: 20,
    marginRate: 0.05,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'USOIL': {
    symbol: 'USOIL',
    name: 'WTI Crude Oil',
    assetClass: 'COMMODITY_ENERGY',
    quoteCurrency: 'USD',
    baseCurrency: 'WTI',
    contractSize: 100,
    tickSize: 0.01,
    tickValuePerLot: 1.0,
    pipSize: 0.01,
    pipValuePerLot: 1.0,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 100.0,
    pricePrecision: 2,
    defaultLeverage: 20,
    marginRate: 0.05,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'NIFTY50': {
    symbol: 'NIFTY50',
    name: 'NSE Nifty 50 Index',
    assetClass: 'INDEX',
    quoteCurrency: 'INR',
    baseCurrency: 'NIFTY',
    contractSize: 1,
    tickSize: 0.05,
    tickValuePerLot: 0.05,
    pipSize: 1.0,
    pipValuePerLot: 1.0,
    minLot: 1,
    lotStep: 1,
    maxLot: 1800,
    pricePrecision: 2,
    defaultLeverage: 5,
    marginRate: 0.2,
    volumeType: 'REAL',
    dailyCloseHourUTC: 10,
    weekendGaps: true
  },
  'BANKNIFTY': {
    symbol: 'BANKNIFTY',
    name: 'NSE Bank Nifty Index',
    assetClass: 'INDEX',
    quoteCurrency: 'INR',
    baseCurrency: 'BANKNIFTY',
    contractSize: 1,
    tickSize: 0.05,
    tickValuePerLot: 0.05,
    pipSize: 1.0,
    pipValuePerLot: 1.0,
    minLot: 1,
    lotStep: 1,
    maxLot: 900,
    pricePrecision: 2,
    defaultLeverage: 5,
    marginRate: 0.2,
    volumeType: 'REAL',
    dailyCloseHourUTC: 10,
    weekendGaps: true
  },
  'INDIAVIX': {
    symbol: 'INDIAVIX',
    name: 'NSE India VIX Volatility Index',
    assetClass: 'INDEX',
    quoteCurrency: 'INR',
    baseCurrency: 'INDIAVIX',
    contractSize: 1,
    tickSize: 0.01,
    tickValuePerLot: 0.01,
    pipSize: 0.01,
    pipValuePerLot: 0.01,
    minLot: 1,
    lotStep: 1,
    maxLot: 100,
    pricePrecision: 2,
    defaultLeverage: 1,
    marginRate: 1.0,
    volumeType: 'TICK',
    dailyCloseHourUTC: 10,
    weekendGaps: true
  },
  'BRENT': {
    symbol: 'BRENT',
    name: 'Brent Crude Oil',
    assetClass: 'COMMODITY_ENERGY',
    quoteCurrency: 'USD',
    baseCurrency: 'BRENT',
    contractSize: 100,
    tickSize: 0.01,
    tickValuePerLot: 1.0,
    pipSize: 0.01,
    pipValuePerLot: 1.0,
    minLot: 0.01,
    lotStep: 0.01,
    maxLot: 100.0,
    pricePrecision: 2,
    defaultLeverage: 20,
    marginRate: 0.05,
    volumeType: 'TICK',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'SPX500': {
    symbol: 'SPX500',
    name: 'S&P 500 Index',
    assetClass: 'INDEX',
    quoteCurrency: 'USD',
    baseCurrency: 'SPX',
    contractSize: 1,
    tickSize: 0.25,
    tickValuePerLot: 0.25,
    pipSize: 1.0,
    pipValuePerLot: 1.0,
    minLot: 0.1,
    lotStep: 0.1,
    maxLot: 500,
    pricePrecision: 2,
    defaultLeverage: 20,
    marginRate: 0.05,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  },
  'NAS100': {
    symbol: 'NAS100',
    name: 'Nasdaq 100 Index',
    assetClass: 'INDEX',
    quoteCurrency: 'USD',
    baseCurrency: 'NDX',
    contractSize: 1,
    tickSize: 0.25,
    tickValuePerLot: 0.25,
    pipSize: 1.0,
    pipValuePerLot: 1.0,
    minLot: 0.1,
    lotStep: 0.1,
    maxLot: 500,
    pricePrecision: 2,
    defaultLeverage: 20,
    marginRate: 0.05,
    volumeType: 'REAL',
    dailyCloseHourUTC: 21,
    weekendGaps: true
  }
};

export function getCommissionSchedule(spec) {
  if (!spec) return { mode: 'BPS', rateBps: 1.0, minUsd: 0 };
  if (spec.commission) return spec.commission;
  if (spec.assetClass === 'EQUITY' || spec.assetClass === 'ETF') {
    return { mode: 'PER_UNIT', usdPerUnit: 0.005, minUsd: 0.5 };
  }
  if (spec.assetClass === 'CRYPTO') {
    return { mode: 'BPS', rateBps: 2.5, minUsd: 0 };
  }
  if (spec.assetClass === 'INDIAN_EQUITY' || spec.assetClass === 'INDEX') {
    return { mode: 'BPS', rateBps: 1.5, minUsd: 0.25 };
  }
  return { mode: 'BPS', rateBps: 0.5, minUsd: 0 };
}

/**
 * Retrieves specification for a canonical symbol (auto-classifying unknown Crypto, FX, and NSE/BSE instruments).
 * @param {string} symbol
 * @returns {object}
 */
export function getSymbolSpec(symbol) {
  const canonical = symbol ? symbol.toUpperCase().replace(/[/_-]/g, '') : '';
  const spec = SYMBOL_SPECS[canonical] || SYMBOL_SPECS[symbol?.toUpperCase?.()];
  if (!spec) {
    // Auto-classify Crypto spot/perp (*USDT / *USDC / *USD on known coins)
    if (/^[A-Z0-9]{2,10}(USDT|USDC)$/.test(canonical)) {
      const base = canonical.replace(/(USDT|USDC)$/, '');
      const isSubDollar = ['DOGE', 'SHIB', 'PEPE', 'ADA', 'XLM', 'TRX', 'HBAR'].includes(base);
      const precision = isSubDollar ? 5 : 2;
      const tickSize = isSubDollar ? 0.00001 : 0.01;
      return {
        symbol: canonical,
        name: `${base} / Tether USD`,
        assetClass: 'CRYPTO',
        quoteCurrency: canonical.endsWith('USDC') ? 'USDC' : 'USDT',
        baseCurrency: base,
        contractSize: 1.0,
        tickSize,
        tickValuePerLot: tickSize,
        pipSize: tickSize * 10,
        pipValuePerLot: tickSize * 10,
        minLot: isSubDollar ? 1 : 0.01,
        lotStep: isSubDollar ? 1 : 0.01,
        maxLot: 100000,
        pricePrecision: precision,
        defaultLeverage: 5,
        marginRate: 0.2,
        volumeType: 'REAL',
        dailyCloseHourUTC: 0,
        weekendGaps: false
      };
    }

    // Auto-classify USD-quoted crypto majors (BTCUSD, ETHUSD, SOLUSD …).
    // Without this, a 3+3 FX regex or the generic equity fallback would
    // mislabel them, giving crypto the wrong contract size and session clock.
    const KNOWN_USD_COINS = new Set([
      'BTC', 'ETH', 'SOL', 'BNB', 'XRP', 'ADA', 'DOGE', 'AVAX', 'DOT', 'LINK',
      'LTC', 'BCH', 'XLM', 'TRX', 'HBAR', 'SHIB', 'PEPE', 'MATIC', 'TON',
      'NEAR', 'ATOM', 'ETC', 'UNI', 'APT', 'ARB', 'OP', 'SUI', 'INJ', 'SEI'
    ]);
    const usdCoinMatch = canonical.match(/^([A-Z0-9]{2,10})USD$/);
    if (usdCoinMatch && KNOWN_USD_COINS.has(usdCoinMatch[1])) {
      const base = usdCoinMatch[1];
      const isSubDollar = ['DOGE', 'SHIB', 'PEPE', 'ADA', 'XLM', 'TRX', 'HBAR'].includes(base);
      const precision = isSubDollar ? 5 : 2;
      const tickSize = isSubDollar ? 0.00001 : 0.01;
      return {
        symbol: canonical,
        name: `${base} / US Dollar`,
        assetClass: 'CRYPTO',
        quoteCurrency: 'USD',
        baseCurrency: base,
        contractSize: 1.0,
        tickSize,
        tickValuePerLot: tickSize,
        pipSize: tickSize * 10,
        pipValuePerLot: tickSize * 10,
        minLot: isSubDollar ? 1 : 0.01,
        lotStep: isSubDollar ? 1 : 0.01,
        maxLot: 100000,
        pricePrecision: precision,
        defaultLeverage: 5,
        marginRate: 0.2,
        volumeType: 'REAL',
        dailyCloseHourUTC: 0,
        weekendGaps: false
      };
    }

    // Auto-classify Indian NSE / BSE equities
    const upperRaw = String(symbol || '').toUpperCase();
    if (upperRaw.endsWith('.NS') || upperRaw.endsWith('.BO')) {
      return {
        symbol: upperRaw,
        name: upperRaw,
        assetClass: 'INDIAN_EQUITY',
        quoteCurrency: 'INR',
        baseCurrency: upperRaw.replace(/\.(NS|BO)$/, ''),
        contractSize: 1,
        tickSize: 0.05,
        tickValuePerLot: 0.05,
        pipSize: 0.05,
        pipValuePerLot: 0.05,
        minLot: 1,
        lotStep: 1,
        maxLot: 10000,
        pricePrecision: 2,
        defaultLeverage: 1,
        marginRate: 1.0,
        volumeType: 'REAL',
        dailyCloseHourUTC: 10,
        weekendGaps: true
      };
    }

    // Auto-classify 6-character G10 Forex pairs
    if (/^(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY){2}$/.test(canonical)) {
      const baseCurrency = canonical.slice(0, 3);
      const quoteCurrency = canonical.slice(3, 6);
      const isJpy = quoteCurrency === 'JPY';
      return {
        symbol: canonical,
        name: `${baseCurrency} / ${quoteCurrency}`,
        assetClass: 'FOREX',
        quoteCurrency,
        baseCurrency,
        contractSize: 100000,
        tickSize: isJpy ? 0.001 : 0.00001,
        tickValuePerLot: isJpy ? 0.67 : 1.0,
        pipSize: isJpy ? 0.01 : 0.0001,
        pipValuePerLot: isJpy ? 6.7 : 10.0,
        minLot: 0.01,
        lotStep: 0.01,
        maxLot: 100.0,
        pricePrecision: isJpy ? 3 : 5,
        defaultLeverage: 30,
        marginRate: 0.0333,
        volumeType: 'TICK',
        dailyCloseHourUTC: 21,
        weekendGaps: true
      };
    }

    // Return clean US Equity / Generic fallback
    return {
      symbol: canonical || symbol,
      name: symbol,
      assetClass: 'EQUITY',
      quoteCurrency: 'USD',
      baseCurrency: canonical || symbol,
      contractSize: 1,
      tickSize: 0.01,
      tickValuePerLot: 0.01,
      minLot: 1,
      lotStep: 1,
      maxLot: 10000,
      pricePrecision: 2,
      defaultLeverage: 1,
      marginRate: 1.0,
      volumeType: 'REAL',
      dailyCloseHourUTC: 21,
      weekendGaps: true
    };
  }
  return spec;
}
