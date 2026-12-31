/**
 * Unified Pure Algorithmic Market Analyzer (Live / Replay / Backtest Parity)
 * Strict PIT analysis over closed bars, multi-timeframe HTF alignment (weight-12 group),
 * Support & Resistance, Trend, Liquidity/SMC/ORB/Chart Patterns, and Abstention-Compliant Trade Planning.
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
import {
  calculateSupertrend,
  calculateOBV,
  calculateMFI,
  calculateCCI,
  calculateWilliamsR,
  calculateKeltnerChannels,
  calculateDonchianChannels,
  calculateHMA,
  calculateVWMA,
  calculateROC,
  calculateCMF,
  calculateParabolicSAR,
  calculateClassicPivots,
  detectOpeningGaps,
  extractSessionLevels,
  calculateAroon,
  calculateTSI,
  calculateAwesomeOscillator
} from '../indicators/ExtendedIndicators.js';
import { detectFractalSwings } from '../structure/Swings.js';
import { analyzeStructure } from '../structure/Structure.js';
import { detectBOS } from '../structure/BOS.js';
import { detectCHoCH } from '../structure/CHoCH.js';
import { detectSupportResistance } from '../structure/SupportResistance.js';
import { detectLiquidityPools } from '../liquidity/Liquidity.js';
import { detectLiquiditySweeps } from '../liquidity/Sweeps.js';
import { detectOrderBlocks } from '../smc/OrderBlocks.js';
import { detectFVG, detectBPR } from '../smc/FVG.js';
import { detectSMTDivergence } from '../smc/SMTDivergence.js';
import { calculateDealingRange, classifyPriceZone } from '../smc/PremiumDiscount.js';
import { getActiveKillzone } from '../smc/Killzones.js';
import { detectCandlestickPatterns } from '../candles/CandlestickPatterns.js';
import { detectChartPatterns } from '../classical/ChartPatterns.js';
import { analyzeVolume, calculateVolumeProfile, calculateCVD } from '../volume/Volume.js';
import { ORBScanner } from '../classical/ORBScanner.js';
import { SignalEngine } from './SignalEngine.js';
import { evaluateConfluence } from '../confluence/Confluence.js';
import { riskEngine } from '../risk/RiskEngine.js';
import { getSymbolSpec, VETO_REASONS, TIMEFRAME_MS } from '@trading-platform/shared';

function deriveHTFBias(htfBars, asOf) {
  if (!Array.isArray(htfBars) || htfBars.length < 10) return null;
  const pitHtf = new PITView(htfBars.filter(b => b.state !== 'FORMING'), asOf);
  const closed = pitHtf.getBars();
  if (closed.length < 10) return null;

  const closes = closed.map(b => b.close);
  const ema20 = calculateEMA(closes, Math.min(20, closes.length));
  const ema50 = calculateEMA(closes, Math.min(50, closes.length));
  const lastIdx = closed.length - 1;
  const lastClose = closes[lastIdx];
  const structure = analyzeStructure(closed, 2, 2);

  let bias = 'neutral';
  if (structure.trend === 'UPTREND' && ema20[lastIdx] && lastClose >= ema20[lastIdx]) {
    bias = 'bull';
  } else if (structure.trend === 'DOWNTREND' && ema20[lastIdx] && lastClose <= ema20[lastIdx]) {
    bias = 'bear';
  } else if (ema20[lastIdx] && ema50[lastIdx]) {
    if (lastClose > ema20[lastIdx] && ema20[lastIdx] > ema50[lastIdx]) bias = 'bull';
    else if (lastClose < ema20[lastIdx] && ema20[lastIdx] < ema50[lastIdx]) bias = 'bear';
  }

  return {
    bias,
    trend: structure.trend,
    ema20: ema20[lastIdx] ? Number(ema20[lastIdx].toFixed(6)) : null,
    ema50: ema50[lastIdx] ? Number(ema50[lastIdx].toFixed(6)) : null,
    lastCloseTime: closed[lastIdx].closeTime || closed[lastIdx].timestamp
  };
}

export class AlgoAnalyzer {
  /**
   * Produces a complete, point-in-time algorithmic market analysis snapshot.
   */
  static analyze({
    symbol,
    timeframe = '1m',
    bars = [],
    htfBars = [],
    htfTimeframe = null,
    asOf = null,
    accountBalance = 25000,
    riskPct = 1.0,
    dataHealth = 100,
    dataMode = 'LIVE',
    vetoes = [],
    spreadPct = null,
    vetoOnHtfConflict = false,
    signalEngine = null,
    correlatedBars = null,
    correlatedInverse = false,
    quoteToUsdRate = null
  }) {
    const spec = getSymbolSpec(symbol);
    const precision = spec.pricePrecision || 2;
    const rawClosed = bars.filter(b => b.state !== 'FORMING');
    const formingBar = bars.length > 0 && bars[bars.length - 1].state === 'FORMING' ? bars[bars.length - 1] : null;
    const latestClosedTs = rawClosed.length > 0
      ? (rawClosed[rawClosed.length - 1].closeTime || rawClosed[rawClosed.length - 1].timestamp)
      : 0;
    const effectiveAsOf = asOf || latestClosedTs;

    // Strict Point-in-Time isolation over CLOSED bars only (never mix FORMING bars into historical structure)
    const pit = effectiveAsOf > 0 ? new PITView(rawClosed, effectiveAsOf) : new PITView([], 0);
    const closedBars = pit.getBars();
    const displayPrice = formingBar
      ? formingBar.close
      : (closedBars.length > 0 ? closedBars[closedBars.length - 1].close : null);

    if (closedBars.length < 25 || !displayPrice) {
      return {
        symbol,
        timeframe,
        asOf: effectiveAsOf,
        currentPrice: displayPrice,
        precision,
        dataHealth,
        dataMode,
        status: 'INSUFFICIENT_HISTORY',
        signal: {
          symbol,
          timeframe,
          barCloseTime: effectiveAsOf,
          state: 'NO_TRADE',
          direction: 'neutral',
          score: 0,
          confidence: 0,
          reasons: [],
          contradictions: [],
          risks: ['Minimum 25 closed bars required for reliable analysis'],
          invalidation: 'Waiting for sufficient closed history',
          tradePlan: null
        },
        decisionSummary: {
          marketAnalysis: {
            trend: 'INSUFFICIENT_DATA',
            momentum: 'Neutral',
            summary: `Collected ${closedBars.length}/25 closed bars on ${symbol} ${timeframe}.`
          },
          tradeDecision: {
            status: 'INSUFFICIENT_MARKET_DATA',
            label: 'INSUFFICIENT MARKET DATA',
            direction: 'neutral',
            reason: `Need at least 25 closed bars for reliable analysis (${closedBars.length} loaded).`,
            riskLevel: 'MODERATE',
            invalidation: 'Waiting for sufficient market history'
          },
          executionDecision: {
            status: 'BLOCKED',
            reason: 'Insufficient historical bar depth'
          }
        }
      };
    }

    const closes = closedBars.map(b => b.close);
    const lastIdx = closedBars.length - 1;
    const latestTs = closedBars[lastIdx].timestamp;
    const analysisPrice = closedBars[lastIdx].close;
    const barStepMs = TIMEFRAME_MS[timeframe] || (closedBars[1]?.timestamp - closedBars[0]?.timestamp) || 60000;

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
    const supertrendArr = calculateSupertrend(closedBars, 10, 3.0);
    const obvArr = calculateOBV(closedBars);
    const mfiArr = calculateMFI(closedBars, 14);
    const cciArr = calculateCCI(closedBars, 20);
    const williamsArr = calculateWilliamsR(closedBars, 14);
    const keltnerArr = calculateKeltnerChannels(closedBars, 20, 2.0);
    const donchianArr = calculateDonchianChannels(closedBars, 20);
    const hmaArr = calculateHMA(closes, 16);
    const vwmaArr = calculateVWMA(closedBars, 20);
    const rocArr = calculateROC(closes, 12);
    const cmfArr = calculateCMF(closedBars, 20);
    const sarArr = calculateParabolicSAR(closedBars);
    const aroonArr = calculateAroon(closedBars, 25);
    const tsiArr = calculateTSI(closes, 25, 13, 13);
    const aoArr = calculateAwesomeOscillator(closedBars);
    const sessionLevels = extractSessionLevels(closedBars);
    const pivots = calculateClassicPivots(sessionLevels);
    const openingGaps = detectOpeningGaps(closedBars);

    const ema20 = ema20Arr[lastIdx];
    const ema50 = ema50Arr[lastIdx];
    const sma20 = sma20Arr[lastIdx];
    const rsi = rsiArr[lastIdx];
    const atr = atrArr[lastIdx] || (analysisPrice * 0.005);
    const macd = macdArr[lastIdx];
    const adx = adxArr[lastIdx];
    const bb = bbArr[lastIdx];
    const vwap = vwapArr[lastIdx]?.vwap ?? null;
    const supertrend = supertrendArr[lastIdx];
    const obv = obvArr[lastIdx] ?? null;
    const mfi = mfiArr[lastIdx] ?? null;
    const cci = cciArr[lastIdx] ?? null;
    const williamsR = williamsArr[lastIdx] ?? null;
    const keltner = keltnerArr[lastIdx] ?? null;
    const donchian = donchianArr[lastIdx] ?? null;
    const hma16 = hmaArr[lastIdx] ?? null;
    const vwma20 = vwmaArr[lastIdx] ?? null;
    const roc12 = rocArr[lastIdx] ?? null;
    const cmf20 = cmfArr[lastIdx] ?? null;
    const sar = sarArr[lastIdx] ?? null;
    const aroon = aroonArr[lastIdx] ?? null;
    const tsi = tsiArr[lastIdx] ?? null;
    const ao = aoArr[lastIdx] ?? null;

    // 2. Market Structure, Swings & Support/Resistance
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
    const breakerBlocks = orderBlocks.filter(ob => ob.isBreaker).map(ob => ({
      ...ob,
      kind: 'BREAKER_BLOCK',
      breakerDirection: ob.direction === 'bull' ? 'bear' : 'bull'
    }));
    const ifvgs = fvgs.filter(f => f.isInversion).map(f => ({
      ...f,
      kind: 'INVERSION_FVG',
      inversionDirection: f.direction === 'bull' ? 'bear' : 'bull'
    }));
    const bprs = detectBPR(fvgs);
    const smtDivergences = Array.isArray(correlatedBars) && correlatedBars.length >= 20
      ? detectSMTDivergence(closedBars, correlatedBars.filter(b => b.state !== 'FORMING' && (b.closeTime || b.timestamp) <= effectiveAsOf), { lookback: 20, inverse: correlatedInverse })
      : [];

    const swingHighs = swings.filter(s => s.kind === 'SWING_HIGH');
    const swingLows = swings.filter(s => s.kind === 'SWING_LOW');
    const latestHigh = swingHighs[swingHighs.length - 1] || null;
    const latestLow = swingLows[swingLows.length - 1] || null;
    const dealingRange = calculateDealingRange(latestLow, latestHigh);
    const priceZone = dealingRange ? classifyPriceZone(analysisPrice, dealingRange) : 'EQUILIBRIUM';
    const inOTE = Boolean(dealingRange && analysisPrice >= dealingRange.oteZone.min && analysisPrice <= dealingRange.oteZone.max);
    const killzone = getActiveKillzone(effectiveAsOf);

    // 4. Classical, Candlestick, Chart Patterns, Volume & ORB Setups
    const candlePatterns = detectCandlestickPatterns(closedBars.slice(-10));
    const chartPatterns = detectChartPatterns(closedBars.slice(-60), swings);
    const volumeSeries = analyzeVolume(closedBars, 20, spec.volumeType);
    const latestVol = volumeSeries[volumeSeries.length - 1] || { rvol: 1.0, vsaSignal: null };
    const cvdSeries = calculateCVD(closedBars);
    const latestCvd = cvdSeries[cvdSeries.length - 1] || null;
    const vpProfile = calculateVolumeProfile(closedBars.slice(-100), 24, 0.70);
    const orb = ORBScanner.analyzeORB(closedBars, { symbol });
    const classicalSetups = ORBScanner.scanSetups(closedBars, { precision });

    // 5. Higher-Timeframe (MTF Weight-12 Group)
    const htfInfo = deriveHTFBias(htfBars, effectiveAsOf);

    // 6. Gather Independent Evidence across ALL 9 Evidence Groups
    const evidence = [];

    // Group: STRUCTURE
    if (structure.trend === 'UPTREND') {
      evidence.push({ group: 'STRUCTURE', direction: 'bull', strength: 0.75, text: 'Market structure in UPTREND (Higher Highs / Higher Lows)' });
    } else if (structure.trend === 'DOWNTREND') {
      evidence.push({ group: 'STRUCTURE', direction: 'bear', strength: 0.75, text: 'Market structure in DOWNTREND (Lower Highs / Lower Lows)' });
    }

    const latestBos = bosEvents[bosEvents.length - 1];
    if (latestBos && (latestTs - latestBos.eventTime) <= (10 * barStepMs)) {
      evidence.push({
        group: 'STRUCTURE',
        direction: latestBos.direction === 'bull' ? 'bull' : 'bear',
        strength: 0.85,
        text: `Recent Break of Structure (${latestBos.direction.toUpperCase()}) confirmed on close`
      });
    }

    const latestChoch = chochEvents[chochEvents.length - 1];
    if (latestChoch && (latestTs - latestChoch.eventTime) <= (8 * barStepMs)) {
      evidence.push({
        group: 'STRUCTURE',
        direction: latestChoch.direction === 'bull' ? 'bull' : 'bear',
        strength: 0.80,
        text: `Change of Character (${latestChoch.direction.toUpperCase()}) through protected pivot`
      });
    }

    // Nearby Support / Resistance confluence
    const nearestSupport = srLevels.filter(s => s.level <= analysisPrice).sort((a, b) => b.level - a.level)[0] || null;
    const nearestResistance = srLevels.filter(s => s.level >= analysisPrice).sort((a, b) => a.level - b.level)[0] || null;
    if (nearestSupport && Math.abs(analysisPrice - nearestSupport.level) <= atr * 1.2) {
      evidence.push({
        group: 'STRUCTURE',
        direction: 'bull',
        strength: nearestSupport.touches >= 3 ? 0.72 : 0.55,
        text: `Price testing ${nearestSupport.strength} support at ${nearestSupport.level.toFixed(precision)}`
      });
    }
    if (nearestResistance && Math.abs(nearestResistance.level - analysisPrice) <= atr * 1.2) {
      evidence.push({
        group: 'STRUCTURE',
        direction: 'bear',
        strength: nearestResistance.touches >= 3 ? 0.72 : 0.55,
        text: `Price testing ${nearestResistance.strength} resistance at ${nearestResistance.level.toFixed(precision)}`
      });
    }

    // Group: MTF
    if (htfInfo && htfInfo.bias !== 'neutral') {
      evidence.push({
        group: 'MTF',
        direction: htfInfo.bias,
        strength: 0.85,
        text: `HTF (${htfTimeframe || 'HTF'}) ${htfInfo.bias === 'bull' ? 'bullish' : 'bearish'} trend alignment (${htfInfo.trend})`
      });
    }

    // Group: ZONES
    const uniqueOBMap = new Map();
    for (const ob of orderBlocks) {
      if (ob.state === 'FRESH' || ob.state === 'TESTED') {
        const zKey = `${ob.direction}:${ob.zone.low.toFixed(precision)}:${ob.zone.high.toFixed(precision)}`;
        uniqueOBMap.set(zKey, ob);
      }
    }
    const freshOBs = Array.from(uniqueOBMap.values());
    for (const ob of freshOBs.slice(-3)) {
      const dist = Math.abs(analysisPrice - ob.meanThreshold);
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
      const dist = Math.abs(analysisPrice - fvg.consequentEncroachment);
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
          text: `Price in ${inOTE ? 'Discount OTE (0.62–0.79)' : 'Discount'} below eq. ${dealingRange.equilibrium.toFixed(precision)}`
        });
      } else if (priceZone === 'PREMIUM') {
        evidence.push({
          group: 'ZONES',
          direction: 'bear',
          strength: 0.55,
          text: `Price in Premium zone above eq. ${dealingRange.equilibrium.toFixed(precision)}`
        });
      }
    }

    // Group: LIQUIDITY
    const recentSweep = sweeps[sweeps.length - 1];
    if (recentSweep && (latestTs - recentSweep.eventTime) <= (8 * barStepMs)) {
      evidence.push({
        group: 'LIQUIDITY',
        direction: recentSweep.direction === 'bull' ? 'bull' : 'bear',
        strength: Math.min(0.92, (recentSweep.score || 65) / 100),
        text: `Liquidity Sweep (${recentSweep.label || recentSweep.kind})`
      });
    }

    // Group: TREND_FILTER (with ADX trend-strength weighting)
    const adxVal = adx?.adx ?? null;
    const isTrendingRegime = adxVal === null || adxVal >= 20;
    if (ema20 !== null && ema50 !== null) {
      if (analysisPrice > ema20 && ema20 > ema50) {
        evidence.push({
          group: 'TREND_FILTER',
          direction: 'bull',
          strength: isTrendingRegime ? 0.78 : 0.45,
          text: `Bullish EMA(20) > EMA(50)${adxVal ? ` (ADX ${adxVal.toFixed(1)})` : ''}`
        });
      } else if (analysisPrice < ema20 && ema20 < ema50) {
        evidence.push({
          group: 'TREND_FILTER',
          direction: 'bear',
          strength: isTrendingRegime ? 0.78 : 0.45,
          text: `Bearish EMA(20) < EMA(50)${adxVal ? ` (ADX ${adxVal.toFixed(1)})` : ''}`
        });
      }
    }
    if (vwap !== null) {
      evidence.push({
        group: 'TREND_FILTER',
        direction: analysisPrice >= vwap ? 'bull' : 'bear',
        strength: 0.48,
        text: `Price ${analysisPrice >= vwap ? 'above' : 'below'} session VWAP (${vwap.toFixed(precision)})`
      });
    }

    // Group: MOMENTUM (regime-aware RSI + MACD + Bollinger extremes)
    if (rsi !== null) {
      if (!isTrendingRegime && rsi < 32) {
        evidence.push({ group: 'MOMENTUM', direction: 'bull', strength: 0.78, text: `Mean-reversion RSI(14) oversold (${rsi.toFixed(1)})` });
      } else if (!isTrendingRegime && rsi > 68) {
        evidence.push({ group: 'MOMENTUM', direction: 'bear', strength: 0.78, text: `Mean-reversion RSI(14) overbought (${rsi.toFixed(1)})` });
      } else if (rsi >= 55 && rsi <= 72) {
        evidence.push({ group: 'MOMENTUM', direction: 'bull', strength: 0.60, text: `RSI(14) bullish momentum regime (${rsi.toFixed(1)})` });
      } else if (rsi <= 45 && rsi >= 28) {
        evidence.push({ group: 'MOMENTUM', direction: 'bear', strength: 0.60, text: `RSI(14) bearish momentum regime (${rsi.toFixed(1)})` });
      }
    }
    if (macd && macd.histogram !== null) {
      evidence.push({
        group: 'MOMENTUM',
        direction: macd.histogram >= 0 ? 'bull' : 'bear',
        strength: 0.52,
        text: `MACD histogram ${macd.histogram >= 0 ? 'positive' : 'negative'} (${macd.histogram.toFixed(precision)})`
      });
    }
    if (bb && bb.lower !== null && bb.upper !== null) {
      if (analysisPrice <= bb.lower && !isTrendingRegime) {
        evidence.push({ group: 'MOMENTUM', direction: 'bull', strength: 0.62, text: `Price touching lower Bollinger Band (${bb.lower.toFixed(precision)})` });
      } else if (analysisPrice >= bb.upper && !isTrendingRegime) {
        evidence.push({ group: 'MOMENTUM', direction: 'bear', strength: 0.62, text: `Price touching upper Bollinger Band (${bb.upper.toFixed(precision)})` });
      }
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

    // Group: PATTERN & ORB & Classical Chart Patterns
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
    const latestChartPattern = chartPatterns[chartPatterns.length - 1];
    if (latestChartPattern && (latestTs - latestChartPattern.eventTime) <= (12 * barStepMs)) {
      evidence.push({
        group: 'PATTERN',
        direction: latestChartPattern.direction === 'bull' ? 'bull' : 'bear',
        strength: 0.74,
        text: `Classical pattern: ${latestChartPattern.kind.replace(/_/g, ' ')}`
      });
    }

    // Group: CONTEXT (only align vote when structure has clear bias — neutral never votes bull)
    if (killzone && structure.trend !== 'RANGE') {
      evidence.push({
        group: 'CONTEXT',
        direction: structure.trend === 'DOWNTREND' ? 'bear' : 'bull',
        strength: 0.55,
        text: `Active institutional window: ${killzone.name}`
      });
    }

    // Dynamic vetoes check
    const combinedVetoes = [...vetoes];
    if (spreadPct !== null && spreadPct > 0.35) {
      combinedVetoes.push(`${VETO_REASONS.EXCESSIVE_SPREAD}: Spread ${spreadPct.toFixed(2)}% exceeds 0.35%`);
    }

    // 7. Run Pure SignalEngine
    const engine = signalEngine || new SignalEngine();
    let signal = engine.evaluate({
      symbol,
      timeframe,
      barCloseTime: effectiveAsOf,
      evidenceList: evidence,
      vetoes: combinedVetoes,
      dataHealth,
      dataMode
    });

    if (
      vetoOnHtfConflict &&
      htfInfo &&
      htfInfo.bias !== 'neutral' &&
      signal.direction !== 'neutral' &&
      signal.direction !== htfInfo.bias
    ) {
      signal = engine.evaluate({
        symbol,
        timeframe,
        barCloseTime: effectiveAsOf,
        evidenceList: evidence,
        vetoes: [...combinedVetoes, `${VETO_REASONS.HTF_CONFLICT}: HTF trend is ${htfInfo.bias.toUpperCase()}`],
        dataHealth,
        dataMode
      });
    }

    // 8. Build Exit Plan & Sizing ONLY for actionable setups (strict Principle P5 Abstention on NO_TRADE / INVALIDATED / WATCH)
    const isActionable = (signal.state === 'POTENTIAL' || signal.state === 'CONFIRMED') &&
      signal.direction !== 'neutral' &&
      combinedVetoes.length === 0;

    let tradePlan = null;
    if (isActionable) {
      const stopRule = orb.triggered && orb.direction === signal.direction ? 'or_mid' : 'atr:1.5';
      const structuralStop = signal.direction === 'bull' ? nearestSupport?.level : nearestResistance?.level;
      const exitPlan = ORBScanner.buildExitPlan({
        entry: analysisPrice,
        direction: signal.direction,
        stopRule,
        targetR: 2.0,
        atr,
        orHigh: orb.orHigh,
        orLow: orb.orLow,
        structuralStop,
        precision
      });

      if (exitPlan.valid) {
        let sizing = null;
        try {
          sizing = riskEngine.calculatePositionSize({
            balance: accountBalance,
            riskPct,
            entry: exitPlan.entry,
            stopLoss: exitPlan.stopLoss,
            takeProfit: exitPlan.takeProfit,
            symbol,
            quoteToUsdRate
          });
        } catch {
          sizing = null;
        }
        tradePlan = {
          ...exitPlan,
          sizing
        };
      }
    }

    // Point-in-time structural invalidation price level
    let invalidationText = signal.invalidation;
    if (signal.direction === 'bull' && latestLow) {
      invalidationText = `Close below key structural low ${latestLow.price.toFixed(precision)}`;
    } else if (signal.direction === 'bear' && latestHigh) {
      invalidationText = `Close above key structural high ${latestHigh.price.toFixed(precision)}`;
    }

    // Separate 3 clean institutional decision layers (Market Analysis vs Trade Decision vs Execution Decision)
    const rawConfluence = evaluateConfluence(evidence);
    const hasCriticalFeedGap = dataMode === 'OFFLINE' || (dataHealth < 40 && closedBars.length < 25);
    const hasBlockedExecution = combinedVetoes.length > 0 || dataHealth < 60 || ['CLOSED', 'STALE', 'CACHED', 'OFFLINE', 'SYNTHETIC'].includes(dataMode);

    let tradeStatus = 'NO_VALID_SETUP';
    let tradeLabel = 'NO VALID SETUP';
    let decisionDirection = signal.direction !== 'neutral' ? signal.direction : rawConfluence.direction;
    let conciseReason = '';

    if (hasCriticalFeedGap) {
      tradeStatus = 'INSUFFICIENT_MARKET_DATA';
      tradeLabel = 'INSUFFICIENT MARKET DATA';
      conciseReason = 'Market feed is offline or has insufficient closed candles.';
    } else if (signal.state === 'INVALIDATED') {
      tradeStatus = 'SETUP_INVALIDATED';
      tradeLabel = 'SETUP INVALIDATED';
      conciseReason = invalidationText || 'Prior setup invalidated by opposing structure break.';
    } else if (signal.state === 'CONFIRMED' || signal.state === 'POTENTIAL') {
      tradeStatus = signal.direction === 'bear' ? 'SELL_OPPORTUNITY' : 'BUY_OPPORTUNITY';
      tradeLabel = signal.direction === 'bear' ? 'SELL OPPORTUNITY' : 'BUY OPPORTUNITY';
      conciseReason = signal.reasons.slice(0, 2).map(r => r.text).join(' • ') || `${structure.trend} structure & momentum aligned (${signal.score}/100).`;
    } else if (
      signal.state === 'WATCH' ||
      (rawConfluence.direction !== 'neutral' && rawConfluence.score >= 38)
    ) {
      tradeStatus = 'WAITING_FOR_CONFIRMATION';
      tradeLabel = 'WAITING FOR CONFIRMATION';
      decisionDirection = rawConfluence.direction;
      conciseReason = combinedVetoes.length > 0
        ? `Bias is ${rawConfluence.direction === 'bull' ? 'bullish' : 'bearish'} (${structure.trend}), paused on ${combinedVetoes[0]}.`
        : (rawConfluence.reasons[0]?.text || `Developing ${rawConfluence.direction} bias (${rawConfluence.score}/100) awaiting confirmation.`);
    } else {
      tradeStatus = 'NO_VALID_SETUP';
      tradeLabel = 'NO VALID SETUP';
      conciseReason = `Market is ${structure.trend.toLowerCase()} with mixed or balanced momentum (${rawConfluence.score}/100).`;
    }

    const riskLevel = (atr / analysisPrice) > 0.015 || combinedVetoes.some(v => v.includes('NEWS') || v.includes('SPREAD'))
      ? 'HIGH'
      : (signal.state === 'CONFIRMED' && htfInfo?.bias === decisionDirection ? 'LOW' : 'MODERATE');

    const executionDecision = hasBlockedExecution
      ? {
          status: 'BLOCKED',
          reason: combinedVetoes[0] || `Execution gated while market feed is ${dataMode} (health ${dataHealth}/100)`
        }
      : (dataMode === 'DELAYED'
          ? { status: 'CAUTION', reason: 'Feed delayed; verify live quote before placing orders.' }
          : { status: 'READY', reason: 'Live feed & pre-trade checks active in Paper Mode.' });

    const decisionSummary = {
      marketAnalysis: {
        trend: structure.trend,
        bias: rawConfluence.direction,
        rsi: rsi ? Number(rsi.toFixed(1)) : null,
        htfBias: htfInfo?.bias || 'neutral',
        keySupport: nearestSupport?.level ? Number(nearestSupport.level.toFixed(precision)) : null,
        keyResistance: nearestResistance?.level ? Number(nearestResistance.level.toFixed(precision)) : null,
        summary: `${structure.trend}${rsi ? ` • RSI ${rsi.toFixed(0)}` : ''}${htfInfo?.bias && htfInfo.bias !== 'neutral' ? ` • HTF ${htfInfo.bias.toUpperCase()}` : ''}`
      },
      tradeDecision: {
        status: tradeStatus,
        label: tradeLabel,
        direction: decisionDirection,
        score: signal.score > 0 ? signal.score : rawConfluence.score,
        reason: conciseReason,
        riskLevel,
        invalidation: invalidationText
      },
      executionDecision
    };

    return {
      symbol,
      timeframe,
      asOf: effectiveAsOf,
      currentPrice: Number(displayPrice.toFixed(precision)),
      precision,
      dataHealth,
      dataMode,
      htfBias: htfInfo,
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
        supertrendDir: supertrend?.direction || null,
        supertrendLevel: supertrend?.value ? Number(supertrend.value.toFixed(precision)) : null,
        mfi14: mfi,
        cci20: cci,
        williamsR14: williamsR,
        obv: obv != null ? Number(obv.toFixed(2)) : null,
        keltnerUpper: keltner?.upper ? Number(keltner.upper.toFixed(precision)) : null,
        keltnerLower: keltner?.lower ? Number(keltner.lower.toFixed(precision)) : null,
        donchianUpper: donchian?.upper ? Number(donchian.upper.toFixed(precision)) : null,
        donchianLower: donchian?.lower ? Number(donchian.lower.toFixed(precision)) : null,
        hma16: hma16 ? Number(hma16.toFixed(precision)) : null,
        vwma20: vwma20 ? Number(vwma20.toFixed(precision)) : null,
        roc12,
        cmf20,
        parabolicSar: sar?.sar ? Number(sar.sar.toFixed(precision)) : null,
        parabolicSarDir: sar?.direction || null,
        aroonUp: aroon?.up ?? null,
        aroonDown: aroon?.down ?? null,
        tsi: tsi?.tsi ?? null,
        tsiSignal: tsi?.signal ?? null,
        awesomeOscillator: ao != null ? Number(ao.toFixed(precision)) : null,
        cvd: latestCvd?.cvd ?? null,
        rvol: latestVol.rvol || 1.0,
        vsaSignal: latestVol.vsaSignal || 'NEUTRAL'
      },
      structure: {
        trend: structure.trend,
        swingsCount: swings.length,
        latestSwings: swings.slice(-6),
        bosEvents: bosEvents.slice(-5),
        chochEvents: chochEvents.slice(-5),
        srLevels: srLevels.slice(-6),
        sessionLevels,
        volumeProfile: {
          poc: vpProfile.poc != null ? Number(vpProfile.poc.toFixed(precision)) : null,
          vah: vpProfile.vah != null ? Number(vpProfile.vah.toFixed(precision)) : null,
          val: vpProfile.val != null ? Number(vpProfile.val.toFixed(precision)) : null
        },
        pivots: pivots ? {
          pp: Number(pivots.pp.toFixed(precision)),
          r1: Number(pivots.r1.toFixed(precision)),
          s1: Number(pivots.s1.toFixed(precision))
        } : null,
        nearestSupport,
        nearestResistance
      },
      smc: {
        orderBlocks: freshOBs.slice(-6),
        fvgs: openFvgs.slice(-6),
        breakerBlocks: breakerBlocks.slice(-4),
        ifvgs: ifvgs.slice(-4),
        bprs: bprs.slice(-4),
        smtDivergences,
        liquidityPools: liquidityPools.slice(-6),
        sweeps: sweeps.slice(-4),
        openingGaps,
        dealingRange: dealingRange ? { ...dealingRange, zone: priceZone, inOTE } : null,
        killzone
      },
      dayTrader: {
        orb,
        setups: classicalSetups,
        chartPatterns: chartPatterns.slice(-4)
      },
      signal: {
        ...signal,
        invalidation: invalidationText,
        tradePlan
      },
      decisionSummary
    };
  }
}
