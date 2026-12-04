/**
 * Unified Pure Algorithmic Market Analyzer (Live / Replay / Backtest Parity)
 * Combines all technical indicators, Smart Money Concepts, Liquidity Pools,
 * Opening Range Breakouts, Multi-Group Confluence, Cryptographic Signal Ledger,
 * and Risk Sizing into one deterministic PIT snapshot.
 */

import { PITView } from '../pit/PITView.js';
import { calculateSMA } from '../indicators/SMA.js';
import { calculateEMA } from '../indicators/EMA.js';
import { calculateRSI } from '../indicators/RSI.js';
import { calculateATR } from '../indicators/ATR.js';
import { calculateMACD } from '../indicators/MACD.js';
import { calculateADX } from '../indicators/ADX.js';
import { calculateBollingerBands } from '../indicators/Bollinger.js';
import { calculateVWAP } from '../indicators/VWAP.js';
import { detectFractalSwings } from '../structure/Swings.js';
import { analyzeStructure } from '../structure/Structure.js';
import { detectBOS } from '../structure/BOS.js';
import { detectCHoCH } from '../structure/CHoCH.js';
import { detectSupportResistance } from '../structure/SupportResistance.js';
import { detectLiquidityPools } from '../liquidity/Liquidity.js';
import { detectLiquiditySweeps } from '../liquidity/Sweeps.js';
import { detectOrderBlocks } from '../smc/OrderBlocks.js';
import { detectFVG } from '../smc/FVG.js';
import { calculateDealingRange, classifyPriceZone } from '../smc/PremiumDiscount.js';
import { getActiveKillzone } from '../smc/Killzones.js';
import { detectCandlestickPatterns } from '../candles/CandlestickPatterns.js';
import { analyzeVolume } from '../volume/Volume.js';
import { ORBScanner } from '../classical/ORBScanner.js';
import { SignalEngine } from './SignalEngine.js';
import { riskEngine } from '../risk/RiskEngine.js';
import { getSymbolSpec } from '@trading-platform/shared';

export class AlgoAnalyzer {
  /**
   * Produces a complete, point-in-time algorithmic market analysis snapshot.
   */
  static analyze({
    symbol,
    timeframe = '1m',
    bars = [],
    asOf = null,
    accountBalance = 25000,
    riskPct = 1.0,
    dataHealth = 100,
    dataMode = 'LIVE',
    vetoes = [],
    signalEngine = null
  }) {
    const spec = getSymbolSpec(symbol);
    const precision = spec.pricePrecision || 2;
    const rawClosed = bars.filter(b => b.state !== 'FORMING');
    const formingBar = bars.length > 0 && bars[bars.length - 1].state === 'FORMING' ? bars[bars.length - 1] : null;
    const latestClosedTs = rawClosed.length > 0
      ? (rawClosed[rawClosed.length - 1].closeTime || rawClosed[rawClosed.length - 1].timestamp)
      : Date.now();
    const effectiveAsOf = asOf || latestClosedTs;

    // Strict Point-in-Time isolation over closed bars
    const pit = new PITView(rawClosed.length >= 25 ? rawClosed : bars, effectiveAsOf);
    const closedBars = pit.getBars();
    const currentPrice = formingBar
      ? formingBar.close
      : (closedBars.length > 0 ? closedBars[closedBars.length - 1].close : null);

    if (closedBars.length < 25 || !currentPrice) {
      return {
        symbol,
        timeframe,
        asOf: effectiveAsOf,
        currentPrice,
        precision,
        status: 'INSUFFICIENT_HISTORY',
        signal: {
          symbol,
          timeframe,
          state: 'NO_TRADE',
          direction: 'neutral',
          score: 0,
          confidence: 0,
          reasons: [],
          contradictions: [],
          risks: ['Minimum 25 closed bars required for reliable analysis']
        }
      };
    }

    const closes = closedBars.map(b => b.close);
    const lastIdx = closedBars.length - 1;
    const latestTs = closedBars[lastIdx].timestamp;

    // 1. Core Indicators
    const ema20Arr = calculateEMA(closes, 20);
    const ema50Arr = calculateEMA(closes, Math.min(50, closes.length));
    const sma20Arr = calculateSMA(closes, 20);
    const rsiArr = calculateRSI(closes, 14);
    const atrArr = calculateATR(closedBars, 14);
    const macdArr = calculateMACD(closes, 12, 26, 9);
    const adxArr = calculateADX(closedBars, 14);
    const bbArr = calculateBollingerBands(closes, 20, 2);
    const vwapArr = calculateVWAP(closedBars);

    const ema20 = ema20Arr[lastIdx];
    const ema50 = ema50Arr[lastIdx];
    const sma20 = sma20Arr[lastIdx];
    const rsi = rsiArr[lastIdx];
    const atr = atrArr[lastIdx] || (currentPrice * 0.005);
    const macd = macdArr[lastIdx];
    const adx = adxArr[lastIdx];
    const bb = bbArr[lastIdx];
    const vwap = vwapArr[lastIdx]?.vwap ?? null;

    // 2. Market Structure & Swings (Exact module signatures)
    const swings = detectFractalSwings(closedBars, 2, 2);
    const structure = analyzeStructure(closedBars, 2, 2);
    const bosEvents = detectBOS(closedBars, swings, structure.trend, 14);
    const chochEvents = detectCHoCH(closedBars, swings, structure.trend);
    const srLevels = detectSupportResistance(swings, 0.003);

    // 3. Liquidity & Smart Money Concepts
    const liquidityPools = detectLiquidityPools(closedBars, swings, 0.2);
    const sweeps = detectLiquiditySweeps(closedBars, swings, 14);
    const orderBlocks = detectOrderBlocks(closedBars, bosEvents);
    const fvgs = detectFVG(closedBars, 0.2, 14);

    const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH');
    const swingLows = swings.filter(s => s.kind === 'SWING_LOW');
    const latestHigh = swingHighs[swingHighs.length - 1] || null;
    const latestLow = swingLows[swingLows.length - 1] || null;
    const dealingRange = calculateDealingRange(latestLow, latestHigh);
    const priceZone = dealingRange ? classifyPriceZone(currentPrice, dealingRange) : 'EQUILIBRIUM';
    const inOTE = Boolean(dealingRange && currentPrice >= dealingRange.oteZone.min && currentPrice <= dealingRange.oteZone.max);
    const killzone = getActiveKillzone(effectiveAsOf);

    // 4. Classical, Candlestick, Volume & ORB Setups
    const candlePatterns = detectCandlestickPatterns(closedBars.slice(-10));
    const volumeSeries = analyzeVolume(closedBars, 20, spec.volumeType);
    const latestVol = volumeSeries[volumeSeries.length - 1] || { rvol: 1.0, vsaSignal: null };
    const orb = ORBScanner.analyzeORB(closedBars);
    const classicalSetups = ORBScanner.scanSetups(closedBars);

    // 5. Gather Independent Evidence across all 9 Evidence Groups
    const evidence = [];

    // Group: STRUCTURE
    if (structure.trend === 'UPTREND') {
      evidence.push({ group: 'STRUCTURE', direction: 'bull', strength: 0.75, text: 'Market structure in UPTREND (Higher Highs / Higher Lows)' });
    } else if (structure.trend === 'DOWNTREND') {
      evidence.push({ group: 'STRUCTURE', direction: 'bear', strength: 0.75, text: 'Market structure in DOWNTREND (Lower Highs / Lower Lows)' });
    }

    const latestBos = bosEvents[bosEvents.length - 1];
    if (latestBos && (latestTs - latestBos.eventTime) <= (10 * (closedBars[1]?.timestamp - closedBars[0]?.timestamp || 60000))) {
      evidence.push({
        group: 'STRUCTURE',
        direction: latestBos.direction === 'bull' ? 'bull' : 'bear',
        strength: 0.85,
        text: `Recent Break of Structure (${latestBos.direction.toUpperCase()}) confirmed on close`
      });
    }

    const latestChoch = chochEvents[chochEvents.length - 1];
    if (latestChoch && (latestTs - latestChoch.eventTime) <= (8 * (closedBars[1]?.timestamp - closedBars[0]?.timestamp || 60000))) {
      evidence.push({
        group: 'STRUCTURE',
        direction: latestChoch.direction === 'bull' ? 'bull' : 'bear',
        strength: 0.80,
        text: `Change of Character (${latestChoch.direction.toUpperCase()}) through protected pivot`
      });
    }

    // Group: ZONES (Active Order Blocks, FVGs, Dealing Range OTE) - deduplicate by zone price key
    const uniqueOBMap = new Map();
    for (const ob of orderBlocks) {
      if (ob.state === 'FRESH' || ob.state === 'TESTED') {
        const zKey = `${ob.direction}:${ob.zone.low.toFixed(precision)}:${ob.zone.high.toFixed(precision)}`;
        uniqueOBMap.set(zKey, ob);
      }
    }
    const freshOBs = Array.from(uniqueOBMap.values());
    for (const ob of freshOBs.slice(-3)) {
      const dist = Math.abs(currentPrice - ob.meanThreshold);
      if (dist <= atr * 2.5) {
        evidence.push({
          group: 'ZONES',
          direction: ob.direction === 'bull' ? 'bull' : 'bear',
          strength: ob.state === 'TESTED' ? 0.82 : 0.65,
          text: `${ob.direction === 'bull' ? 'Bullish' : 'Bearish'} Order Block (${ob.zone.low.toFixed(precision)}–${ob.zone.high.toFixed(precision)}) nearby [${ob.state}]`
        });
      }
    }

    const openFvgs = fvgs.filter(f => f.state !== 'FILLED' && f.state !== 'INVALIDATED');
    for (const fvg of openFvgs.slice(-3)) {
      const dist = Math.abs(currentPrice - fvg.consequentEncroachment);
      if (dist <= atr * 2.5) {
        evidence.push({
          group: 'ZONES',
          direction: fvg.direction === 'bull' ? 'bull' : 'bear',
          strength: 0.72,
          text: `${fvg.direction === 'bull' ? 'Bullish' : 'Bearish'} FVG CE at ${fvg.consequentEncroachment.toFixed(precision)}`
        });
      }
    }

    if (dealingRange) {
      if (priceZone === 'DISCOUNT' || inOTE) {
        evidence.push({
          group: 'ZONES',
          direction: 'bull',
          strength: inOTE ? 0.80 : 0.55,
          text: `Price trading in ${inOTE ? 'Discount OTE (0.62–0.79)' : 'Discount'} below eq. ${dealingRange.equilibrium.toFixed(precision)}`
        });
      } else if (priceZone === 'PREMIUM') {
        evidence.push({
          group: 'ZONES',
          direction: 'bear',
          strength: 0.55,
          text: `Price trading in Premium zone above eq. ${dealingRange.equilibrium.toFixed(precision)}`
        });
      }
    }

    // Group: LIQUIDITY
    const recentSweep = sweeps[sweeps.length - 1];
    if (recentSweep && (latestTs - recentSweep.eventTime) <= (8 * (closedBars[1]?.timestamp - closedBars[0]?.timestamp || 60000))) {
      evidence.push({
        group: 'LIQUIDITY',
        direction: recentSweep.direction === 'bull' ? 'bull' : 'bear',
        strength: Math.min(0.92, (recentSweep.score || 65) / 100),
        text: `Liquidity Sweep (${recentSweep.label || recentSweep.kind})`
      });
    }

    // Group: TREND_FILTER
    if (ema20 !== null && ema50 !== null) {
      if (currentPrice > ema20 && ema20 > ema50) {
        evidence.push({ group: 'TREND_FILTER', direction: 'bull', strength: 0.72, text: 'Bullish Trend Alignment: Price > EMA(20) > EMA(50)' });
      } else if (currentPrice < ema20 && ema20 < ema50) {
        evidence.push({ group: 'TREND_FILTER', direction: 'bear', strength: 0.72, text: 'Bearish Trend Alignment: Price < EMA(20) < EMA(50)' });
      }
    }
    if (vwap !== null) {
      evidence.push({
        group: 'TREND_FILTER',
        direction: currentPrice >= vwap ? 'bull' : 'bear',
        strength: 0.45,
        text: `Price ${currentPrice >= vwap ? 'above' : 'below'} session VWAP (${vwap.toFixed(precision)})`
      });
    }

    // Group: MOMENTUM
    if (rsi !== null) {
      if (rsi < 32) {
        evidence.push({ group: 'MOMENTUM', direction: 'bull', strength: 0.78, text: `RSI(14) oversold at ${rsi.toFixed(1)}` });
      } else if (rsi > 68) {
        evidence.push({ group: 'MOMENTUM', direction: 'bear', strength: 0.78, text: `RSI(14) overbought at ${rsi.toFixed(1)}` });
      } else if (rsi >= 53) {
        evidence.push({ group: 'MOMENTUM', direction: 'bull', strength: 0.45, text: `RSI(14) bullish momentum regime (${rsi.toFixed(1)})` });
      } else if (rsi <= 47) {
        evidence.push({ group: 'MOMENTUM', direction: 'bear', strength: 0.45, text: `RSI(14) bearish momentum regime (${rsi.toFixed(1)})` });
      }
    }
    if (macd && macd.histogram !== null) {
      evidence.push({
        group: 'MOMENTUM',
        direction: macd.histogram >= 0 ? 'bull' : 'bear',
        strength: 0.50,
        text: `MACD histogram ${macd.histogram >= 0 ? 'positive' : 'negative'} (${macd.histogram.toFixed(precision)})`
      });
    }

    // Group: VOLUME
    if (latestVol.rvol >= 1.5 && latestVol.vsaSignal) {
      const isBullVsa = latestVol.vsaSignal === 'STOPPING_VOLUME' || latestVol.vsaSignal === 'NO_SUPPLY';
      evidence.push({
        group: 'VOLUME',
        direction: isBullVsa ? 'bull' : 'bear',
        strength: Math.min(0.85, 0.5 + (latestVol.rvol - 1) * 0.2),
        text: `VSA ${latestVol.vsaSignal} with ${latestVol.rvol.toFixed(2)}x Relative Volume`
      });
    }

    // Group: PATTERN & ORB
    if (orb.triggered && orb.direction !== 'neutral') {
      evidence.push({
        group: 'PATTERN',
        direction: orb.direction,
        strength: 0.85,
        text: `Opening Range Breakout (${orb.direction.toUpperCase()}) closed beyond ${orb.direction === 'bull' ? orb.orHigh.toFixed(precision) : orb.orLow.toFixed(precision)}`
      });
    }
    for (const s of classicalSetups) {
      evidence.push({
        group: 'PATTERN',
        direction: s.direction,
        strength: s.strength,
        text: s.detail
      });
    }
    const latestCandlePattern = candlePatterns[candlePatterns.length - 1];
    if (latestCandlePattern && latestCandlePattern.direction !== 'neutral') {
      evidence.push({
        group: 'PATTERN',
        direction: latestCandlePattern.direction,
        strength: latestCandlePattern.strength || 0.55,
        text: `Candlestick pattern: ${latestCandlePattern.pattern}`
      });
    }

    // Group: CONTEXT
    if (killzone) {
      evidence.push({
        group: 'CONTEXT',
        direction: structure.trend === 'DOWNTREND' ? 'bear' : 'bull',
        strength: 0.55,
        text: `Active institutional window: ${killzone.name}`
      });
    }

    // 6. Run Pure SignalEngine
    const engine = signalEngine || new SignalEngine();
    const signal = engine.evaluate({
      symbol,
      timeframe,
      barCloseTime: effectiveAsOf,
      evidenceList: evidence,
      vetoes,
      dataHealth,
      dataMode
    });

    // 7. Build Exit Plan & Risk Sizing
    const plannedDirection = signal.direction !== 'neutral'
      ? signal.direction
      : (structure.trend === 'DOWNTREND' ? 'bear' : 'bull');

    const stopRule = orb.triggered ? 'or_mid' : 'atr:1.5';
    const exitPlan = ORBScanner.buildExitPlan({
      entry: currentPrice,
      direction: plannedDirection,
      stopRule,
      targetR: 2.0,
      atr,
      orHigh: orb.orHigh,
      orLow: orb.orLow,
      precision
    });

    let sizing = null;
    if (exitPlan.valid) {
      try {
        sizing = riskEngine.calculatePositionSize({
          balance: accountBalance,
          riskPct,
          entry: exitPlan.entry,
          stopLoss: exitPlan.stopLoss,
          takeProfit: exitPlan.takeProfit,
          symbol
        });
      } catch {
        sizing = null;
      }
    }

    return {
      symbol,
      timeframe,
      asOf: effectiveAsOf,
      currentPrice: Number(currentPrice.toFixed(precision)),
      precision,
      dataHealth,
      dataMode,
      indicators: {
        ema20: ema20 ? Number(ema20.toFixed(precision)) : null,
        ema50: ema50 ? Number(ema50.toFixed(precision)) : null,
        sma20: sma20 ? Number(sma20.toFixed(precision)) : null,
        rsi14: rsi ? Number(rsi.toFixed(2)) : null,
        atr14: Number(atr.toFixed(precision)),
        adx14: adx?.adx ? Number(adx.adx.toFixed(1)) : null,
        macdHist: macd?.histogram ? Number(macd.histogram.toFixed(precision)) : null,
        vwap: vwap ? Number(vwap.toFixed(precision)) : null,
        bbUpper: bb?.upper ? Number(bb.upper.toFixed(precision)) : null,
        bbLower: bb?.lower ? Number(bb.lower.toFixed(precision)) : null,
        rvol: latestVol.rvol || 1.0,
        vsaSignal: latestVol.vsaSignal || 'NEUTRAL'
      },
      structure: {
        trend: structure.trend,
        swingsCount: swings.length,
        latestSwings: swings.slice(-6),
        bosEvents: bosEvents.slice(-5),
        chochEvents: chochEvents.slice(-5),
        srLevels: srLevels.slice(-5)
      },
      smc: {
        orderBlocks: freshOBs.slice(-6),
        fvgs: openFvgs.slice(-6),
        liquidityPools: liquidityPools.slice(-6),
        sweeps: sweeps.slice(-4),
        dealingRange: dealingRange ? { ...dealingRange, zone: priceZone, inOTE } : null,
        killzone
      },
      dayTrader: {
        orb,
        setups: classicalSetups
      },
      signal: {
        ...signal,
        tradePlan: exitPlan.valid ? {
          ...exitPlan,
          sizing
        } : null
      }
    };
  }
}
