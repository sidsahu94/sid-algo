/**
 * Stage 6: Gap Detector
 * Detects missing intervals in candle sequences across all supported timeframes and distinguishes
 * legitimate trading pauses (weekend gaps) from abnormal data stream dropouts.
 */

import { getSymbolSpec, TIMEFRAME_MS } from '@trading-platform/shared';

export class GapDetector {
  /**
   * Evaluates gap between two consecutive bars.
   * @param {string} symbol
   * @param {string} timeframe
   * @param {number} prevTimestamp
   * @param {number} nextTimestamp
   * @returns {{ isGap: boolean, isMarketHolidayOrWeekend: boolean, missingBars: number, timeframe: string }}
   */
  evaluateGap(symbol, timeframe, prevTimestamp, nextTimestamp) {
    const spec = getSymbolSpec(symbol);
    const expectedIntervalMs = TIMEFRAME_MS[timeframe] || 60000;
    const diffMs = nextTimestamp - prevTimestamp;

    if (!Number.isFinite(diffMs) || diffMs <= expectedIntervalMs * 1.1) {
      return { isGap: false, isMarketHolidayOrWeekend: false, missingBars: 0, timeframe };
    }

    const missingBars = Math.max(0, Math.floor(diffMs / expectedIntervalMs) - 1);
    if (missingBars === 0) {
      return { isGap: false, isMarketHolidayOrWeekend: false, missingBars: 0, timeframe };
    }

    // Check bounded weekend close (Friday UTC evening to Sunday/Monday reopen <= ~56h)
    const prevDate = new Date(prevTimestamp);
    const nextDate = new Date(nextTimestamp);
    const prevDay = prevDate.getUTCDay();
    const nextDay = nextDate.getUTCDay();
    const isFridayToMon = (prevDay === 5 || prevDay === 6) && (nextDay === 0 || nextDay === 1);
    const isReasonableWeekend = diffMs <= 60 * 3600 * 1000; // <= 60 hours weekend close

    const isMarketWeekend = Boolean(spec.weekendGaps && isFridayToMon && isReasonableWeekend);

    return {
      isGap: true,
      isMarketHolidayOrWeekend: isMarketWeekend,
      missingBars,
      timeframe
    };
  }
}

export const gapDetector = new GapDetector();
