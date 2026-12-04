/**
 * Economic Calendar & Pre-Event Embargo Service (Section 14.1)
 * 
 * Manages macroeconomic event schedules, impact tiers (RED, ORANGE, YELLOW),
 * and enforces strict pre-event embargo windows (blackouts) where new signal generation
 * is vetoed and position risk alerts are raised.
 */

export const IMPACT_TIERS = {
  RED: { label: 'HIGH', blackoutBeforeMinutes: 15, blackoutAfterMinutes: 5 },
  ORANGE: { label: 'MEDIUM', blackoutBeforeMinutes: 5, blackoutAfterMinutes: 2 },
  YELLOW: { label: 'LOW', blackoutBeforeMinutes: 0, blackoutAfterMinutes: 0 },
  HOLIDAY: { label: 'HOLIDAY', blackoutBeforeMinutes: 0, blackoutAfterMinutes: 0 }
};

export class CalendarService {
  constructor(customEvents = null) {
    this.events = customEvents || this._initializeSeedEvents();
  }

  /**
   * Initializes realistic benchmark economic events.
   */
  _initializeSeedEvents() {
    const baseTime = Date.now();
    const minMs = 60000;

    return [
      {
        id: 'evt-001',
        event: 'Non-Farm Payrolls',
        country: 'US',
        currency: 'USD',
        impact: 'RED',
        scheduledTime: baseTime + (180 * minMs), // Upcoming in 3 hours (outside immediate 15m blackout)
        forecast: '185K',
        previous: '220K',
        actual: null
      },
      {
        id: 'evt-002',
        event: 'Unemployment Rate',
        country: 'US',
        currency: 'USD',
        impact: 'RED',
        scheduledTime: baseTime + (180 * minMs),
        forecast: '3.9%',
        previous: '3.8%',
        actual: null
      },
      {
        id: 'evt-003',
        event: 'CPI m/m',
        country: 'US',
        currency: 'USD',
        impact: 'RED',
        scheduledTime: baseTime + (1440 * minMs), // Tomorrow
        forecast: '0.3%',
        previous: '0.4%',
        actual: null
      },
      {
        id: 'evt-004',
        event: 'ECB Monetary Policy Statement',
        country: 'EU',
        currency: 'EUR',
        impact: 'RED',
        scheduledTime: baseTime + (2880 * minMs),
        forecast: '3.75%',
        previous: '4.00%',
        actual: null
      },
      {
        id: 'evt-005',
        event: 'Flash Manufacturing PMI',
        country: 'US',
        currency: 'USD',
        impact: 'ORANGE',
        scheduledTime: baseTime + (180 * minMs),
        forecast: '50.2',
        previous: '49.8',
        actual: null
      }
    ];
  }

  /**
   * Retrieves upcoming or past events with filtering.
   */
  getEvents({ currency, impact, from = 0, to = Infinity, limit = 50 } = {}) {
    let filtered = this.events.filter(e => e.scheduledTime >= from && e.scheduledTime <= to);
    if (currency) filtered = filtered.filter(e => e.currency === currency);
    if (impact) filtered = filtered.filter(e => e.impact === impact);

    filtered.sort((a, b) => a.scheduledTime - b.scheduledTime);
    return filtered.slice(0, limit);
  }

  /**
   * Checks whether a currency or symbol is under an active pre/post event blackout embargo.
   * @param {number} currentTime
   * @param {string} currency e.g. 'USD'
   */
  checkEmbargo(currentTime = Date.now(), currency = 'USD') {
    const relevantEvents = this.events.filter(e => e.currency === currency);

    for (const evt of relevantEvents) {
      const tierConfig = IMPACT_TIERS[evt.impact] || IMPACT_TIERS.YELLOW;
      if (tierConfig.blackoutBeforeMinutes === 0 && tierConfig.blackoutAfterMinutes === 0) continue;

      const blackoutStart = evt.scheduledTime - (tierConfig.blackoutBeforeMinutes * 60000);
      const blackoutEnd = evt.scheduledTime + (tierConfig.blackoutAfterMinutes * 60000);

      if (currentTime >= blackoutStart && currentTime <= blackoutEnd) {
        const diffMs = evt.scheduledTime - currentTime;
        const minutesToEvent = Math.ceil(diffMs / 60000);

        let banner = '';
        if (minutesToEvent > 0) {
          banner = `${evt.event} (${evt.currency}) in ${minutesToEvent} minute${minutesToEvent === 1 ? '' : 's'} — reduce size or trail stop.`;
        } else {
          banner = `${evt.event} (${evt.currency}) released ${Math.abs(minutesToEvent)}m ago — high volatility blackout active.`;
        }

        return {
          active: true,
          event: evt,
          impact: evt.impact,
          minutesToEvent,
          blackoutStart,
          blackoutEnd,
          restriction: 'NO_NEW_SIGNALS',
          banner
        };
      }
    }

    return {
      active: false,
      event: null,
      restriction: 'NONE',
      banner: null
    };
  }

  /**
   * Appends or updates an economic calendar event.
   */
  addEvent(event) {
    const id = event.id || `evt-${this.events.length + 1}`;
    const record = { id, ...event };
    const idx = this.events.findIndex(e => e.id === id);
    if (idx >= 0) {
      this.events[idx] = record;
    } else {
      this.events.push(record);
    }
    return record;
  }
}
