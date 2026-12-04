/**
 * Market News, SEC Filings & Congressional PTR Intelligence Service
 * Ported from day-trader-skill/trader-news, trader-analyst & trader-pelosi.
 * Reads live public RSS / House Clerk / SEC EDGAR feeds politely with caching.
 */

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

export class NewsIntelService {
  constructor({ yahooProvider }) {
    this.yahooProvider = yahooProvider;
    this.newsCache = new Map();
  }

  /**
   * Maps internal platform ticker to Yahoo Finance RSS ticker.
   */
  _toNewsTicker(symbol) {
    return this.yahooProvider ? this.yahooProvider.toYahooSymbol(symbol) : symbol;
  }

  /**
   * Tags headline text with event categories (earnings, deal, macro, etc.).
   */
  tagHeadline(text) {
    const tags = [];
    for (const kw of KEYWORDS) {
      if (kw.regex.test(text)) tags.push(kw.tag);
    }
    return tags;
  }

  /**
   * Fetches live RSS headlines for one or more symbols.
   */
  async getHeadlines({ symbols = ['BTCUSDT', 'XAUUSD', 'TSLA', 'NVDA'], limit = 30 } = {}) {
    const items = [];

    await Promise.all(symbols.slice(0, 6).map(async (sym) => {
      const yTicker = this._toNewsTicker(sym);
      const cacheKey = yTicker;
      const cached = this.newsCache.get(cacheKey);
      if (cached && Date.now() - cached.fetchedAt < 60000) {
        items.push(...cached.articles);
        return;
      }

      const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(yTicker)}&region=US&lang=en-US`;
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(5000)
        });
        if (!res.ok) return;
        const xml = await res.text();
        const parsed = this.parseRssXml(xml, sym);
        this.newsCache.set(cacheKey, { fetchedAt: Date.now(), articles: parsed });
        items.push(...parsed);
      } catch {
        // Ignore transient network errors per symbol
      }
    }));

    items.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
    return items.slice(0, limit);
  }

  parseRssXml(xmlText, ticker) {
    const articles = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let match;
    while ((match = itemRegex.exec(xmlText)) !== null) {
      const block = match[1];
      const getTag = (tag) => {
        const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
        return m ? decodeXmlEntities(m[1]) : '';
      };
      const title = getTag('title');
      const link = getTag('link');
      const pubDate = getTag('pubDate');
      const description = getTag('description');
      const ts = pubDate ? Date.parse(pubDate) : Date.now();

      if (title) {
        articles.push({
          id: `${ticker}-${ts}-${title.slice(0, 12)}`,
          ticker,
          source: 'Yahoo Finance RSS',
          title,
          summary: description.slice(0, 240),
          link,
          tags: this.tagHeadline(`${title} ${description}`),
          publishedAt: Number.isFinite(ts) ? new Date(ts).toISOString() : new Date().toISOString(),
          timestamp: Number.isFinite(ts) ? ts : Date.now()
        });
      }
    }
    return articles;
  }

  /**
   * SEC XBRL Fundamentals summary if SEC_USER_AGENT is configured; otherwise returns transparent status notice.
   */
  async getCompanyFacts(ticker) {
    const ua = process.env.SEC_USER_AGENT;
    if (!ua || !ua.includes('@')) {
      return {
        available: false,
        ticker: ticker.toUpperCase(),
        reason: 'SEC EDGAR requires an identified User-Agent (e.g. set SEC_USER_AGENT="Name email@domain.com"). Configure in .env to enable live 10-Q/10-K XBRL extraction.'
      };
    }

    try {
      const listRes = await fetch('https://www.sec.gov/files/company_tickers.json', {
        headers: { 'User-Agent': ua },
        signal: AbortSignal.timeout(5000)
      });
      if (!listRes.ok) throw new Error(`SEC tickers HTTP ${listRes.status}`);
      const dict = await listRes.json();
      const target = ticker.toUpperCase().replace('.', '-');
      const found = Object.values(dict).find(e => e.ticker === target);
      if (!found) {
        return { available: false, ticker, reason: `Ticker ${ticker} not mapped in SEC EDGAR registry` };
      }

      const cik = String(found.cik_str).padStart(10, '0');
      const factsRes = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, {
        headers: { 'User-Agent': ua },
        signal: AbortSignal.timeout(8000)
      });
      if (!factsRes.ok) throw new Error(`SEC companyfacts HTTP ${factsRes.status}`);
      const cf = await factsRes.json();

      return {
        available: true,
        ticker,
        cik,
        entityName: cf.entityName || found.title,
        taxonomies: Object.keys(cf.facts || {})
      };
    } catch (err) {
      return { available: false, ticker, reason: err.message };
    }
  }
}
