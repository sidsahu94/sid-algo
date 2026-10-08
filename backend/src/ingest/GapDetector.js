/**
 * Stage 6: Gap Detector
 * Detects missing intervals in candle sequences and distinguishes
 * legitimate trading pauses (e.g. weekend gaps) from abnormal data stream dropouts.
 */

import { getSymbolSpec } from '@trading-platform/shared';

export class GapDetector {
  /**
   * Evaluates gap between two consecutive bars.
   * @param {string} symbol
   * @param {string} timeframe
   * @param {number} prevTimestamp
   * @param {number} nextTimestamp
   * @returns {{ isGap: boolean, isMarketHolidayOrWeekend: boolean, missingBars: number }}
   */
  evaluateGap(symbol, timeframe, prevTimestamp, nextTimestamp) {
    const spec = getSymbolSpec(symbol);
    const expectedIntervalMs = 60000; // 1m
    const diffMs = nextTimestamp - prevTimestamp;

    if (diffMs <= expectedIntervalMs) {
      return { isGap: false, isMarketHolidayOrWeekend: false, missingBars: 0 };
    }

    const missingBars = Math.floor(diffMs / expectedIntervalMs) - 1;

    // Check if weekend gap
    const prevDate = new Date(prevTimestamp);
    const nextDate = new Date(nextTimestamp);
    const isFridayToSunday = prevDate.getUTCDay() === 5 && (nextDate.getUTCDay() === 0 || nextDate.getUTCDay() === 1);

    const isMarketWeekend = spec.weekendGaps && isFridayToSunday;

    return {
      isGap: true,
      isMarketHolidayOrWeekend: isMarketWeekend,
      missingBars
    };
  }
}

export const gapDetector = new GapDetector();
