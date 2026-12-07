/**
 * Multi-Asset Algorithmic Scanner Service
 * Scans watchlist or custom symbol lists in read-only mode (does not corrupt stateful signal ledgers on read)
 * and sorts opportunities by setup count and confluence score.
 */

import { getSymbolSpec } from '@trading-platform/shared';
import { providerRegistry } from '../providers/ProviderRegistry.js';

export class ScannerService {
  constructor({ db, liveAnalyst }) {
    this.db = db;
    this.liveAnalyst = liveAnalyst;
    this.lastScan = null;
  }

  async scan({ symbols = null, assetClass = 'ALL', timeframe = '5m' } = {}) {
    const targetList = Array.isArray(symbols) && symbols.length > 0
      ? symbols.map(s => String(s).toUpperCase().replace(/[/_-]/g, ''))
      : this.db.getWatchlist().filter(sym => {
          if (assetClass === 'ALL') return true;
          const spec = getSymbolSpec(sym);
          if (assetClass === 'CRYPTO') return spec.assetClass === 'CRYPTO';
          if (assetClass === 'EQUITY') return spec.assetClass === 'EQUITY' || spec.assetClass === 'ETF';
          if (assetClass === 'FX_METALS') return spec.assetClass === 'FOREX' || spec.assetClass === 'COMMODITY_METALS';
          return true;
        });

    const nonCrypto = targetList.filter(s => !s.endsWith('USDT') && !s.endsWith('USDC'));
    const sparkQuotes = nonCrypto.length > 0
      ? await providerRegistry.yahoo.getSparkQuotes(nonCrypto)
      : {};

    const results = new Array(targetList.length);
    let cursor = 0;
    const workerCount = Math.min(4, Math.max(1, targetList.length));
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < targetList.length) {
        const idx = cursor++;
        const sym = targetList[idx];
        try {
          const analysis = await this.liveAnalyst.analyzeSymbol(sym, timeframe, { readOnly: true });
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

          results[idx] = {
            symbol: sym,
            name: getSymbolSpec(sym).name,
            assetClass: getSymbolSpec(sym).assetClass,
            timeframe,
            price,
            changePct: analysis.changePct ?? spark?.changePct ?? 0,
            trend: analysis.structure?.trend || 'RANGING',
            htfBias: analysis.htfBias?.bias || 'neutral',
            confluenceScore: analysis.signal?.score || 0,
            confidence: analysis.signal?.confidence || 0,
            signalState: analysis.signal?.state || 'NO_TRADE',
            direction: analysis.signal?.direction || 'neutral',
            rsi14: analysis.indicators?.rsi14,
            rvol: analysis.indicators?.rvol || 1.0,
            orb: analysis.dayTrader?.orb || null,
            nearestSupport: analysis.structure?.nearestSupport?.level || null,
            nearestResistance: analysis.structure?.nearestResistance?.level || null,
            setups,
            tradePlan: analysis.signal?.tradePlan || null,
            dataMode: analysis.dataMode || 'OFFLINE'
          };
        } catch (err) {
          results[idx] = {
            symbol: sym,
            assetClass: getSymbolSpec(sym).assetClass,
            error: err.message,
            confluenceScore: 0,
            setups: []
          };
        }
      }
    });
    await Promise.all(workers);

    results.sort((a, b) => {
      const setupDiff = (b.setups?.length || 0) - (a.setups?.length || 0);
      if (setupDiff !== 0) return setupDiff;
      return (b.confluenceScore || 0) - (a.confluenceScore || 0);
    });

    const hits = results.filter(r => r.confluenceScore >= 55 || (r.setups?.length || 0) > 0).length;
    const scanResult = {
      scannedAt: Date.now(),
      timeframe,
      count: results.length,
      totalScanned: results.length,
      actionableCount: hits,
      hitsCount: hits,
      disclaimer: 'All setups evaluated point-in-time across Structure Trend, S/R, ORB & SMC.',
      results
    };

    this.lastScan = scanResult;
    return scanResult;
  }
}
