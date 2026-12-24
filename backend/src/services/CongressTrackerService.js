/**
 * Congressional STOCK Act Periodic Transaction Report (PTR) Tracker
 * Ports core trader-pelosi capabilities into the Node backend using official
 * US House Clerk public disclosures (zero mock data, strict 30-45 day delay framing).
 */

import zlib from 'node:zlib';

const HOUSE_INDEX_URL = (year) => `https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${year}FD.zip`;
const HOUSE_PTR_PDF_URL = (year, docId) => `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`;
const HOUSE_FD_PDF_URL = (year, docId) => `https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${year}/${docId}.pdf`;
const SENATE_MANUAL_URL = 'https://efdsearch.senate.gov/search/';
const STOCK_ACT_CAVEAT = 'Public STOCK Act filings are due within 30-45 days after a trade. There is no inside information here; amounts are reported as ranges, and Senate PTRs require manual lookup at efdsearch.senate.gov.';

const FILING_TYPES = {
  P: 'Periodic Transaction Report',
  O: 'Annual report',
  A: 'Amendment',
  C: 'Candidate report',
  X: 'Extension',
  T: 'Termination report',
  W: 'Waiver',
  D: 'Disclosure',
  H: 'New filer report'
};

const OWNERS = {
  SP: 'spouse',
  JT: 'joint',
  DC: 'dependent child',
  '': 'self'
};

const TXN_TYPES = {
  P: 'purchase',
  S: 'sale',
  'S (partial)': 'partial sale',
  E: 'exchange'
};

const MAX_XML_BYTES = 25 * 1024 * 1024;

function decodeXmlText(raw) {
  return String(raw || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

export function normalizeMdyToIso(mdy) {
  const m = String(mdy || '').match(/^\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*$/);
  if (!m) return null;
  const month = Number(m[1]);
  const day = Number(m[2]);
  let year = Number(m[3]);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return dt.toISOString().slice(0, 10);
}

/**
 * Pure Node ZIP central-directory reader for House Clerk <YEAR>FD.zip bundles.
 * Supports STORE (0) and DEFLATE (8) without third-party dependencies.
 */
export function extractXmlFromZipBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('Invalid House Clerk archive buffer.');
  }
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
    return buf.toString('utf8');
  }

  // Locate End of Central Directory (PK\x05\x06) searching backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('ZIP End of Central Directory header not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let cursor = cdOffset;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= buf.length; idx++) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);
    const fileName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');

    cursor += 46 + nameLen + extraLen + commentLen;

    if (!fileName.toLowerCase().endsWith('.xml')) continue;
    if (uncompressedSize > MAX_XML_BYTES || compressedSize > MAX_XML_BYTES) {
      throw new Error('XML entry exceeds safe size limit.');
    }
    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error('Invalid local ZIP file header.');
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      throw new Error('Truncated ZIP entry.');
    }
    const compressed = buf.subarray(dataStart, dataEnd);
    if (method === 0) return compressed.toString('utf8');
    if (method === 8) {
      const inflated = zlib.inflateRawSync(compressed, { maxOutputLength: MAX_XML_BYTES });
      return inflated.toString('utf8');
    }
    throw new Error(`Unsupported ZIP compression method: ${method}`);
  }

  throw new Error('No XML index file found inside House Clerk ZIP archive.');
}

export function parseHouseIndexXml(xmlText, fallbackYear) {
  const filings = [];
  const memberRegex = /<Member>([\s\S]*?)<\/Member>/gi;
  let match;

  while ((match = memberRegex.exec(xmlText)) !== null) {
    const block = match[1];
    const readTag = (tag) => {
      const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? decodeXmlText(m[1]) : '';
    };
    const docId = readTag('DocID');
    const filingType = readTag('FilingType');
    const year = Number(readTag('Year')) || fallbackYear;
    const prefix = readTag('Prefix');
    const first = readTag('First');
    const last = readTag('Last');
    const suffix = readTag('Suffix');
    const district = readTag('StateDst');
    const filingDateRaw = readTag('FilingDate');
    const filingDate = normalizeMdyToIso(filingDateRaw);
    const name = [prefix, first, last, suffix].filter(Boolean).join(' ').trim();
    const pdfUrl = docId
      ? (filingType === 'P' ? HOUSE_PTR_PDF_URL(year, docId) : HOUSE_FD_PDF_URL(year, docId))
      : null;

    if (!docId) continue;
    filings.push({
      docId,
      year,
      filingType,
      filingTypeName: FILING_TYPES[filingType] || filingType,
      name,
      first,
      last,
      district,
      filingDate,
      filingDateRaw,
      pdfUrl
    });
  }

  filings.sort((a, b) => {
    const dateCmp = String(b.filingDate || '').localeCompare(String(a.filingDate || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.docId).localeCompare(String(a.docId));
  });

  return filings;
}

export function parsePtrText(text, { filedDate = null } = {}) {
  const lines = String(text || '').split(/\r?\n/);
  const rows = [];
  const filedMs = filedDate ? Date.parse(`${filedDate}T00:00:00Z`) : NaN;

  const rowRe = /\b(P|S(?:\s*\(partial\))?|E)\s+(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{1,2}\/\d{1,2}\/\d{2,4})?\s*(\$[\d,]+\s*-\s*\$[\d,]+|Over\s+\$[\d,]+)/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(rowRe);
    if (!m) continue;

    const ownerMatch = line.match(/^\s*(SP|JT|DC)\b/);
    const ownerCode = ownerMatch ? ownerMatch[1] : '';
    const rawTxn = m[1].replace(/\s+/g, ' ').trim();
    const txnCode = rawTxn.toLowerCase().startsWith('s (partial)') ? 'S (partial)' : rawTxn.toUpperCase();
    const tradeDate = normalizeMdyToIso(m[2]);
    const notifDate = m[3] ? normalizeMdyToIso(m[3]) : null;
    const amountRange = m[4].replace(/\s+/g, ' ').trim();

    const prePart = line.slice(0, m.index).replace(/^\s*(SP|JT|DC)\b\s*/, '').trim();
    const contextBlob = `${prePart} ${lines[i + 1] || ''}`;
    const tickerMatch = contextBlob.match(/\(([A-Z]{1,6}(?:\.[A-Z])?)\)/);
    const ticker = tickerMatch ? tickerMatch[1] : null;
    const assetName = prePart.replace(/\s+\[[A-Z]{2}\]\s*$/, '').trim();

    let delayDays = null;
    if (tradeDate && Number.isFinite(filedMs)) {
      const tradeMs = Date.parse(`${tradeDate}T00:00:00Z`);
      if (Number.isFinite(tradeMs)) {
        delayDays = Math.max(0, Math.round((filedMs - tradeMs) / 86400000));
      }
    }

    rows.push({
      owner: OWNERS[ownerCode] || 'self',
      ownerCode,
      assetName: assetName || 'Undisclosed Asset',
      ticker,
      action: TXN_TYPES[txnCode] || txnCode,
      txnCode,
      tradeDate,
      notificationDate: notifDate,
      amountRange,
      delayDays,
      late: delayDays != null ? delayDays > 45 : false
    });
  }

  return rows;
}

export class CongressTrackerService {
  constructor({ fetchFn = null, cacheTtlMs = 60 * 60 * 1000 } = {}) {
    this.fetchFn = fetchFn || ((...args) => fetch(...args));
    this.cacheTtlMs = cacheTtlMs;
    this.indexCache = new Map();
  }

  async _fetchYearIndex(year) {
    const now = Date.now();
    const cached = this.indexCache.get(year);
    if (cached && now - cached.fetchedAt < this.cacheTtlMs) {
      return cached.filings;
    }

    const url = HOUSE_INDEX_URL(year);
    const res = await this.fetchFn(url, {
      headers: {
        'User-Agent': 'SidAlgoTerminal/2.2 (contact@sid-algo-terminal.org)',
        Accept: 'application/zip, application/xml, text/xml'
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!res.ok) {
      throw new Error(`House Clerk index HTTP ${res.status} for ${year}`);
    }
    const arrayBuf = await res.arrayBuffer();
    const xmlText = extractXmlFromZipBuffer(Buffer.from(arrayBuf));
    const filings = parseHouseIndexXml(xmlText, year);
    this.indexCache.set(year, { fetchedAt: now, filings });
    return filings;
  }

  _matchesMember(filing, memberQuery) {
    const q = String(memberQuery || '').trim().toLowerCase();
    if (!q) return true;
    const full = `${filing.first} ${filing.last}`.toLowerCase();
    const rev = `${filing.last}, ${filing.first}`.toLowerCase();
    return (
      filing.name.toLowerCase().includes(q)
      || filing.last.toLowerCase().includes(q)
      || full.includes(q)
      || rev.includes(q)
    );
  }

  async getDisclosures({ year, member = '', type = 'P', since = '', limit = 40 } = {}) {
    const currentYear = new Date().getUTCFullYear();
    const targetYear = Math.min(currentYear + 1, Math.max(2012, Number(year) || currentYear));
    const normLimit = Math.min(200, Math.max(1, Number(limit) || 40));
    const normType = type === undefined || type === null ? 'P' : String(type).toUpperCase().trim();
    const cleanSince = /^\d{4}-\d{2}-\d{2}$/.test(String(since || '').trim()) ? String(since).trim() : '';

    try {
      const all = await this._fetchYearIndex(targetYear);
      let filtered = all;
      if (normType) {
        filtered = filtered.filter((f) => f.filingType === normType);
      }
      if (member && String(member).trim()) {
        filtered = filtered.filter((f) => this._matchesMember(f, member));
      }
      if (cleanSince) {
        filtered = filtered.filter((f) => f.filingDate && f.filingDate >= cleanSince);
      }

      return {
        available: true,
        source: 'HOUSE_CLERK_PUBLIC_DISC',
        year: targetYear,
        totalMatched: filtered.length,
        filings: filtered.slice(0, normLimit),
        caveat: STOCK_ACT_CAVEAT,
        senateManualUrl: SENATE_MANUAL_URL
      };
    } catch (err) {
      return {
        available: false,
        source: 'HOUSE_CLERK_PUBLIC_DISC',
        year: targetYear,
        totalMatched: 0,
        filings: [],
        reason: err.message || 'House Clerk disclosure index unavailable.',
        caveat: STOCK_ACT_CAVEAT,
        senateManualUrl: SENATE_MANUAL_URL
      };
    }
  }
}
