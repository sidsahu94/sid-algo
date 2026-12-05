/**
 * Live Economic Calendar & Pre-Event Embargo Service
 * Fetches real weekly macro releases (ForexFactory public calendar JSON) with exact UTC scheduled timestamps.
 * Never fabricates boot-relative fake NFP/CPI timestamps in production.
 */

export const IMPACT_TIERS = {
  RED: { label: 'HIGH', blackoutBeforeMinutes: 15, blackoutAfterMinutes: 5 },
  ORANGE: { label: 'MEDIUM', blackoutBeforeMinutes: 5, blackoutAfterMinutes: 2 },
  YELLOW: { label: 'LOW', blackoutBeforeMinutes: 0, blackoutAfterMinutes: 0 },
  HOLIDAY: { label: 'HOLIDAY', blackoutBeforeMinutes: 0, blackoutAfterMinutes: 0 }
};

function mapImpact(rawImpact) {
  const s = String(rawImpact || '').toUpperCase();
  if (s === 'HIGH' || s === 'RED') return 'RED';
  if (s === 'MEDIUM' || s === 'ORANGE') return 'ORANGE';
  if (s === 'HOLIDAY') return 'HOLIDAY';
  return 'YELLOW';
}

export class CalendarService {
  constructor(customEvents = null) {
    this.events = Array.isArray(customEvents) ? customEvents : [];
    this.source = Array.isArray(customEvents) ? 'CUSTOM' : 'UNSYNCED';
    this.lastSyncAt = 0;
  }

  async refreshLiveEvents() {
    const urls = [
      'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
      'https://cdn-nfs.faireconomy.media/ff_calendar_thisweek.json'
    ];
    let lastErr = null;
    for (const url of urls) {
      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'sid-algo-terminal/2.2',
            'Accept': 'application/json'
          },
          signal: AbortSignal.timeout(6000)
        });
        if (!res.ok) {
          lastErr = `HTTP ${res.status}`;
          continue;
        }
        const rows = await res.json();
        if (!Array.isArray(rows)) {
          lastErr = 'Invalid calendar JSON array';
          continue;
        }

        const parsed = rows
          .map((r, idx) => {
            const ts = Date.parse(r.date);
            if (!Number.isFinite(ts)) return null;
            return {
              id: `ff_${ts}_${idx}`,
              event: r.title,
              country: r.country,
              currency: String(r.country || '').toUpperCase(),
              impact: mapImpact(r.impact),
              scheduledTime: ts,
              forecast: r.forecast || null,
              previous: r.previous || null,
              actual: r.actual || null,
              source: 'FOREX_FACTORY_LIVE'
            };
          })
          .filter(Boolean);

        this.events = parsed;
        this.source = 'LIVE_CALENDAR';
        this.lastSyncAt = Date.now();
        return { synced: true, count: parsed.length, source: this.source };
      } catch (err) {
        lastErr = err.message;
      }
    }

    if (this.events.length > 0 && Date.now() - this.lastSyncAt < 7 * 86400 * 1000) {
      this.source = 'CACHED_WEEKLY';
      return { synced: false, count: this.events.length, error: lastErr, source: this.source };
    }

    this.source = 'UNAVAILABLE';
    return { synced: false, count: this.events.length, error: lastErr, source: this.source };
  }

  getEvents({ currency, impact, from = 0, to = Infinity, limit = 50 } = {}) {
    let filtered = this.events.filter(e => e.scheduledTime >= from && e.scheduledTime <= to);
    if (currency) filtered = filtered.filter(e => e.currency === currency.toUpperCase());
    if (impact) filtered = filtered.filter(e => e.impact === impact.toUpperCase());

    filtered.sort((a, b) => a.scheduledTime - b.scheduledTime);
    return filtered.slice(0, limit);
  }

  checkEmbargo(currentTime = Date.now(), currency = 'USD') {
    const targetCur = String(currency || 'USD').toUpperCase();
    const relevantEvents = this.events.filter(e => e.currency === targetCur);

    for (const evt of relevantEvents) {
      const tierConfig = IMPACT_TIERS[evt.impact] || IMPACT_TIERS.YELLOW;
      if (tierConfig.blackoutBeforeMinutes === 0 && tierConfig.blackoutAfterMinutes === 0) continue;

      const blackoutStart = evt.scheduledTime - (tierConfig.blackoutBeforeMinutes * 60000);
      const blackoutEnd = evt.scheduledTime + (tierConfig.blackoutAfterMinutes * 60000);

      if (currentTime >= blackoutStart && currentTime <= blackoutEnd) {
        const diffMs = evt.scheduledTime - currentTime;
        const minutesToEvent = Math.ceil(diffMs / 60000);

        const banner = minutesToEvent > 0
          ? `${evt.event} (${evt.currency}) in ${minutesToEvent} minute${minutesToEvent === 1 ? '' : 's'} — reduce size or trail stop.`
          : `${evt.event} (${evt.currency}) released ${Math.abs(minutesToEvent)}m ago — high volatility blackout active.`;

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
      banner: null,
      source: this.source
    };
  }

  addEvent(event) {
    const id = event.id || `evt-${this.events.length + 1}`;
    const record = { id, ...event };
    const idx = this.events.findIndex(e => e.id === id);
    if (idx >= 0) this.events[idx] = record;
    else this.events.push(record);
    return record;
  }
}
