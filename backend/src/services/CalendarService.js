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
    const currencies = Array.isArray(currency)
      ? [...new Set(currency.map(c => String(c || '').toUpperCase()).filter(Boolean))]
      : [String(currency || 'USD').toUpperCase()];
    const relevantEvents = this.events.filter(e => currencies.includes(String(e.currency || '').toUpperCase()));
    const activeMatches = [];

    for (const evt of relevantEvents) {
      const tierConfig = IMPACT_TIERS[evt.impact] || IMPACT_TIERS.YELLOW;
      if (tierConfig.blackoutBeforeMinutes === 0 && tierConfig.blackoutAfterMinutes === 0) continue;

      const blackoutStart = evt.scheduledTime - (tierConfig.blackoutBeforeMinutes * 60000);
      const blackoutEnd = evt.scheduledTime + (tierConfig.blackoutAfterMinutes * 60000);

      if (currentTime >= blackoutStart && currentTime <= blackoutEnd) {
        const diffMs = evt.scheduledTime - currentTime;
        const minutesToEvent = Math.ceil(diffMs / 60000);
        const rank = evt.impact === 'RED' ? 3 : evt.impact === 'ORANGE' ? 2 : 1;
        activeMatches.push({ evt, rank, minutesToEvent, blackoutStart, blackoutEnd });
      }
    }

    if (activeMatches.length > 0) {
      activeMatches.sort((a, b) => b.rank - a.rank || Math.abs(a.minutesToEvent) - Math.abs(b.minutesToEvent));
      const primary = activeMatches[0];
      const names = activeMatches.map(m => `${m.evt.event} (${m.evt.currency})`).join(' + ');
      const banner = activeMatches.length > 1
        ? `${names} active blackout (${Math.abs(primary.minutesToEvent)}m window) — reduce size or trail stop.`
        : (primary.minutesToEvent > 0
            ? `${primary.evt.event} (${primary.evt.currency}) in ${primary.minutesToEvent} minute${primary.minutesToEvent === 1 ? '' : 's'} — reduce size or trail stop.`
            : `${primary.evt.event} (${primary.evt.currency}) released ${Math.abs(primary.minutesToEvent)}m ago — high volatility blackout active.`);

      return {
        active: true,
        event: primary.evt,
        concurrentEvents: activeMatches.map(m => m.evt),
        impact: primary.evt.impact,
        minutesToEvent: primary.minutesToEvent,
        blackoutStart: Math.min(...activeMatches.map(m => m.blackoutStart)),
        blackoutEnd: Math.max(...activeMatches.map(m => m.blackoutEnd)),
        restriction: 'NO_NEW_SIGNALS',
        banner
      };
    }

    return {
      active: false,
      event: null,
      concurrentEvents: [],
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
