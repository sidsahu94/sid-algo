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
  }
};

/**
 * Retrieves specification for a canonical symbol.
 * @param {string} symbol
 * @returns {object}
 */
export function getSymbolSpec(symbol) {
  const canonical = symbol ? symbol.toUpperCase().replace(/[/_-]/g, '') : '';
  const spec = SYMBOL_SPECS[canonical] || SYMBOL_SPECS[symbol];
  if (!spec) {
    // Return standard generic fallback
    return {
      symbol,
      name: symbol,
      assetClass: 'GENERIC',
      contractSize: 1,
      tickSize: 0.01,
      tickValuePerLot: 0.01,
      minLot: 0.01,
      lotStep: 0.01,
      maxLot: 100,
      pricePrecision: 2,
      defaultLeverage: 10,
      marginRate: 0.1,
      volumeType: 'TICK',
      dailyCloseHourUTC: 0,
      weekendGaps: false
    };
  }
  return spec;
}
