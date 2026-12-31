/**
 * Market News & SEC EDGAR XBRL Fundamentals Service
 * Filters equities cleanly, caches CIK ticker map (24h) + XBRL companyfacts (6h),
 * and extracts real GAAP Revenue, Net Income, Diluted EPS, Cash, and Debt.
 */

import { getSymbolSpec } from '@trading-platform/shared';

const UA = 'Mozilla/5.0 (compatible; trading-platform/2.0; day-trader-skill)';

const KEYWORDS = [
  { tag: 'earnings', regex: /\bearnings\b|\bresults\b|\bEPS\b|\bguidance\b|\bforecast\b/i },
  { tag: 'analyst', regex: /\bupgrade[sd]?\b|\bdowngrade[sd]?\b|price target|\boutperform\b|\bunderperform\b/i },
  { tag: 'legal', regex: /\blawsuit\b|\bsued\b|\bprobe\b|\binvestigation\b|\bSEC charges\b|\bantitrust\b/i },
  { tag: 'deal', regex: /\bacqui(?:re|res|red|sition)\b|\bmerger\b|\bbuyout\b|\btakeover\b|\bdeal\b/i },
  { tag: 'capital', regex: /\bdividend\b|\bbuyback\b|\brepurchase\b|\bstock split\b|\boffering\b/i },
  { tag: 'people', regex: /\bCEO\b|\bCFO\b|\bresign|\bsteps down\b|\bappoint/i },
  { tag: 'risk', regex: /\brecall\b|\bbankrupt|\bdefault\b|\bdelist|\bhack|\bbreach\b|\boutage\b/i },
  { tag: 'halt', regex: /\bhalt(?:s|ed)?\b|\btrading (?:pause|suspen)/i },
  { tag: 'regulatory', regex: /\bFDA\b|\bapproval\b|\bapproves\b|\bclinical\b|\bFTC\b|\bDOJ\b/i },
  { tag: 'macro', regex: /\bFed\b|\bFOMC\b|\bCPI\b|\binflation\b|\bjobs report\b|\bpayrolls\b|\btariffs?\b|\bGold\b|\bBitcoin\b/i }
];

function decodeXmlEntities(str) {
  return (str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .trim();
}

function extractLatestUsGaapMetric(usGaap, tagCandidates) {
  if (!usGaap) return null;
  for (const tag of tagCandidates) {
    const obj = usGaap[tag];
    if (!obj?.units) continue;
    const unitKey = Object.keys(obj.units)[0];
    const items = obj.units[unitKey];
    if (!Array.isArray(items) || items.length === 0) continue;

    // Pick most recently ended/filed quarterly/annual 10-Q/10-K report
    const filtered = items
      .filter(i => i.form === '10-K' || i.form === '10-Q')
      .sort((a, b) => Date.parse(b.end || b.filed || 0) - Date.parse(a.end || a.filed || 0));

    const latest = filtered[0] || items[items.length - 1];
    if (latest) {
      return {
        tag,
        val: latest.val,
        unit: unitKey,
        form: latest.form || null,
        end: latest.end || null,
        filed: latest.filed || null
      };
    }
  }
  return null;
}

export class NewsIntelService {
  constructor({ yahooProvider }) {
    this.yahooProvider = yahooProvider;
    this.newsCache = new Map();
    this.tickersCache = null;
    this.tickersFetchedAt = 0;
    this._tickersPromise = null;
    this.factsCache = new Map();
  }

  _toNewsTicker(symbol) {
    return this.yahooProvider ? this.yahooProvider.toYahooSymbol(symbol) : symbol;
  }

  tagHeadline(text) {
    const tags = [];
    for (const kw of KEYWORDS) {
      if (kw.regex.test(text)) tags.push(kw.tag);
    }
    return tags;
  }

  async getHeadlines({ symbols = ['BTCUSDT', 'XAUUSD', 'TSLA', 'NVDA'], limit = 30 } = {}) {
    const items = [];

    await Promise.all(symbols.slice(0, 8).map(async (sym) => {
      const yTicker = this._toNewsTicker(sym);
      const cached = this.newsCache.get(yTicker);
      const ttl = cached?.articles?.length ? 60000 : 10000;
      if (cached && Date.now() - cached.fetchedAt < ttl) {
        items.push(...cached.articles);
        return;
      }

      const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(yTicker)}&region=US&lang=en-US`;
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate' },
          signal: AbortSignal.timeout(5000)
        });
        if (!res.ok) return;
        const xml = await res.text();
        const parsed = this.parseRssXml(xml, sym);
        if (this.newsCache.size >= 150) {
          const oldest = this.newsCache.keys().next().value;
          this.newsCache.delete(oldest);
        }
        this.newsCache.set(yTicker, { fetchedAt: Date.now(), articles: parsed });
        items.push(...parsed);
      } catch {
        // Ignore transient network errors per symbol
      }
    }));

    const dedupMap = new Map();
    for (const item of items) {
      const key = (item.link || item.title || '').trim().toLowerCase();
      if (!key) continue;
      if (!dedupMap.has(key)) {
        dedupMap.set(key, {
          ...item,
          tickers: item.ticker ? [item.ticker] : []
        });
      } else {
        const existing = dedupMap.get(key);
        if (item.ticker && !existing.tickers.includes(item.ticker)) {
          existing.tickers.push(item.ticker);
          existing.ticker = existing.tickers.join(', ');
        }
        if (Array.isArray(item.tags)) {
          for (const t of item.tags) {
            if (!existing.tags.includes(t)) existing.tags.push(t);
          }
        }
      }
    }

    const deduped = Array.from(dedupMap.values());
    deduped.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    return deduped.slice(0, limit);
  }

  parseRssXml(xmlText, ticker) {
    const articles = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match;
    while ((match = itemRegex.exec(xmlText)) !== null) {
      const block = match[1];
      const getTag = (tag) => {
        const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return m
          ? decodeXmlEntities(m[1]).replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim()
          : '';
      };
      const title = getTag('title');
      const rawLink = getTag('link');
      const link = /^https?:\/\//i.test(rawLink) ? rawLink : '';
      const pubDate = getTag('pubDate');
      const description = getTag('description');
      const parsedTs = pubDate ? Date.parse(pubDate) : NaN;
      const ts = Number.isFinite(parsedTs) ? parsedTs : Date.now();

      if (title) {
        articles.push({
          id: `${ticker}-${ts}-${title.slice(0, 12)}`,
          ticker,
          source: 'Yahoo Finance RSS',
          title,
          summary: description.slice(0, 240),
          link,
          tags: this.tagHeadline(`${title} ${description}`),
          publishedAt: new Date(ts).toISOString(),
          timestamp: ts
        });
      }
    }
    return articles;
  }

  async getCompanyFacts(ticker) {
    const sym = String(ticker || '').toUpperCase().replace(/[/_-]/g, '');
    const spec = getSymbolSpec(sym);
    if (!['EQUITY', 'ETF'].includes(spec.assetClass)) {
      return {
        available: false,
        ticker: sym,
        reason: `${sym} (${spec.assetClass}) is not a US SEC-reporting corporate equity.`
      };
    }

    const cached = this.factsCache.get(sym);
    if (cached && Date.now() - cached.fetchedAt < 6 * 3600000) {
      return cached.data;
    }

    // SEC EDGAR requires identifiable AppName/Version (contact@domain) User-Agent header
    const ua = process.env.SEC_USER_AGENT || 'SidAlgoTerminal/2.2 (contact@sid-algo-terminal.org)';

    try {
      if (!this.tickersCache || Date.now() - this.tickersFetchedAt > 24 * 3600000) {
        if (!this._tickersPromise) {
          this._tickersPromise = (async () => {
            const listRes = await fetch('https://www.sec.gov/files/company_tickers.json', {
              headers: { 'User-Agent': ua, 'Accept-Encoding': 'gzip, deflate' },
              signal: AbortSignal.timeout(6000)
            });
            if (!listRes.ok) throw new Error(`SEC tickers HTTP ${listRes.status}`);
            this.tickersCache = await listRes.json();
            this.tickersFetchedAt = Date.now();
            return this.tickersCache;
          })().finally(() => {
            this._tickersPromise = null;
          });
        }
        await this._tickersPromise;
      }

      const target = sym.replace('.', '-');
      const found = Object.values(this.tickersCache).find(e => e.ticker === target);
      if (!found) {
        return { available: false, ticker: sym, reason: `Ticker ${sym} not registered in SEC EDGAR (ETFs/ADRs may be excluded).` };
      }

      const cik = String(found.cik_str).padStart(10, '0');
      const factsRes = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
        headers: { 'User-Agent': ua, 'Accept-Encoding': 'gzip, deflate' },
        signal: AbortSignal.timeout(8000)
      });
      if (!factsRes.ok) throw new Error(`SEC companyfacts HTTP ${factsRes.status}`);
      const cf = await factsRes.json();

      const usGaap = cf.facts?.['us-gaap'] || {};
      const metrics = {
        revenue: extractLatestUsGaapMetric(usGaap, ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet']),
        netIncome: extractLatestUsGaapMetric(usGaap, ['NetIncomeLoss']),
        epsDiluted: extractLatestUsGaapMetric(usGaap, ['EarningsPerShareDiluted', 'EarningsPerShareBasic']),
        cashAndEquiv: extractLatestUsGaapMetric(usGaap, ['CashAndCashEquivalentsAtCarryingValue']),
        longTermDebt: extractLatestUsGaapMetric(usGaap, ['LongTermDebtNoncurrent', 'LongTermDebt'])
      };

      const result = {
        available: true,
        ticker: sym,
        cik,
        entityName: cf.entityName || found.title,
        taxonomies: Object.keys(cf.facts || {}),
        metrics
      };
      if (this.factsCache.size >= 150) {
        const oldest = this.factsCache.keys().next().value;
        this.factsCache.delete(oldest);
      }
      this.factsCache.set(sym, { fetchedAt: Date.now(), data: result });
      return result;
    } catch (err) {
      return { available: false, ticker: sym, reason: err.message };
    }
  }
}
