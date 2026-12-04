/**
 * Multi-Asset Algorithmic Scanner Service
 * Ported from day-trader-skill/trader-scanner & extended across Crypto, US Equities, FX, and Metals.
 * Scans symbols in parallel for ORB breakouts, 20d breakouts, Bull Flags, MA20 Reclaims,
 * RSI extremes, and SMC High-Confluence setups.
 */

import { getSymbolSpec } from '@trading-platform/shared';
import { providerRegistry } from '../providers/ProviderRegistry.js';

export class ScannerService {
  constructor({ db, liveAnalyst }) {
    this.db = db;
    this.liveAnalyst = liveAnalyst;
    this.lastScan = null;
  }

  /**
   * Scans watchlist or custom symbol list for live setups on selected timeframe.
   */
  async scan({ symbols = null, assetClass = 'ALL', timeframe = '5m' } = {}) {
    const targetList = Array.isArray(symbols) && symbols.length > 0
      ? symbols.map(s => s.toUpperCase())
      : this.db.getWatchlist().filter(sym => {
          if (assetClass === 'ALL') return true;
          const spec = getSymbolSpec(sym);
          if (assetClass === 'CRYPTO') return spec.assetClass === 'CRYPTO';
          if (assetClass === 'EQUITY') return spec.assetClass === 'EQUITY' || spec.assetClass === 'ETF';
          if (assetClass === 'FX_METALS') return spec.assetClass === 'FOREX' || spec.assetClass === 'COMMODITY_METALS';
          return true;
        });

    // Fetch Yahoo batch spark quotes for non-crypto symbols to hydrate live prices quickly
    const nonCrypto = targetList.filter(s => !s.endsWith('USDT') && !s.endsWith('USDC'));
    const sparkQuotes = nonCrypto.length > 0
      ? await providerRegistry.yahoo.getSparkQuotes(nonCrypto)
      : {};

    const results = await Promise.all(
      targetList.map(async (sym) => {
        try {
          const analysis = await this.liveAnalyst.analyzeSymbol(sym, timeframe);
          const spark = sparkQuotes[sym];
          const price = analysis.currentPrice || spark?.price || null;
          const setups = [];

          if (analysis.dayTrader?.orb?.triggered) {
            setups.push({
              id: 'orb',
              label: `ORB Breakout (${analysis.dayTrader.orb.direction.toUpperCase()})`,
              direction: analysis.dayTrader.orb.direction,
              detail: `Cleared OR level @ ${analysis.dayTrader.orb.triggerPrice}`
            });
          }

          if (Array.isArray(analysis.dayTrader?.setups)) {
            for (const s of analysis.dayTrader.setups) setups.push(s);
          }

          return {
            symbol: sym,
            name: getSymbolSpec(sym).name,
            assetClass: getSymbolSpec(sym).assetClass,
            timeframe,
            price,
            changePct: analysis.changePct ?? spark?.changePct ?? 0,
            trend: analysis.structure?.trend || 'RANGING',
            confluenceScore: analysis.signal?.score || 0,
            confidence: analysis.signal?.confidence || 0,
            signalState: analysis.signal?.state || 'NO_TRADE',
            direction: analysis.signal?.direction || 'neutral',
            rsi14: analysis.indicators?.rsi14,
            rvol: analysis.indicators?.rvol || 1.0,
            orb: analysis.dayTrader?.orb || null,
            setups,
            tradePlan: analysis.signal?.tradePlan || null,
            dataMode: analysis.dataMode || 'LIVE'
          };
        } catch (err) {
          return {
            symbol: sym,
            assetClass: getSymbolSpec(sym).assetClass,
            error: err.message,
            confluenceScore: 0,
            setups: []
          };
        }
      })
    );

    // Sort by setup count first, then confluence score descending
    results.sort((a, b) => {
      const setupDiff = (b.setups?.length || 0) - (a.setups?.length || 0);
      if (setupDiff !== 0) return setupDiff;
      return (b.confluenceScore || 0) - (a.confluenceScore || 0);
    });

    const scanResult = {
      scannedAt: Date.now(),
      timeframe,
      totalScanned: results.length,
      hitsCount: results.filter(r => r.setups.length > 0 || r.signalState === 'CONFIRMED' || r.signalState === 'POTENTIAL').length,
      results,
      disclaimer: 'A scan lists charts matching mechanical rules — not an instruction or certainty to buy.'
    };

    this.lastScan = scanResult;
    return scanResult;
  }
}
