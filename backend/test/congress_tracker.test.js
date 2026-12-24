import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  CongressTrackerService,
  extractXmlFromZipBuffer,
  parseHouseIndexXml,
  parsePtrText
} from '../src/services/CongressTrackerService.js';

function buildSingleEntryZip(filename, xmlContent) {
  const nameBuf = Buffer.from(filename, 'utf8');
  const rawBuf = Buffer.from(xmlContent, 'utf8');
  const compBuf = zlib.deflateRawSync(rawBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt16LE(0, 10);
  localHeader.writeUInt16LE(0, 12);
  localHeader.writeUInt32LE(0, 14);
  localHeader.writeUInt32LE(compBuf.length, 18);
  localHeader.writeUInt32LE(rawBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const cdOffset = localHeader.length + compBuf.length;
  const cdHeader = Buffer.alloc(46 + nameBuf.length);
  cdHeader.writeUInt32LE(0x02014b50, 0);
  cdHeader.writeUInt16LE(20, 4);
  cdHeader.writeUInt16LE(20, 6);
  cdHeader.writeUInt16LE(0, 8);
  cdHeader.writeUInt16LE(8, 10);
  cdHeader.writeUInt16LE(0, 12);
  cdHeader.writeUInt16LE(0, 14);
  cdHeader.writeUInt32LE(0, 16);
  cdHeader.writeUInt32LE(compBuf.length, 20);
  cdHeader.writeUInt32LE(rawBuf.length, 24);
  cdHeader.writeUInt16LE(nameBuf.length, 28);
  cdHeader.writeUInt16LE(0, 30);
  cdHeader.writeUInt16LE(0, 32);
  cdHeader.writeUInt16LE(0, 34);
  cdHeader.writeUInt16LE(0, 36);
  cdHeader.writeUInt32LE(0, 38);
  cdHeader.writeUInt32LE(0, 42);
  nameBuf.copy(cdHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([localHeader, compBuf, cdHeader, eocd]);
}

const SAMPLE_XML = `<?xml version="1.0" encoding="utf-8"?>
<FinancialDisclosure>
  <Member>
    <Prefix>Hon.</Prefix>
    <Last>Pelosi</Last>
    <First>Nancy</First>
    <Suffix></Suffix>
    <FilingType>P</FilingType>
    <StateDst>CA11</StateDst>
    <Year>2026</Year>
    <FilingDate>8/21/2026</FilingDate>
    <DocID>20035143</DocID>
  </Member>
  <Member>
    <Prefix>Hon.</Prefix>
    <Last>Gottheimer</Last>
    <First>Josh</First>
    <Suffix></Suffix>
    <FilingType>O</FilingType>
    <StateDst>NJ05</StateDst>
    <Year>2026</Year>
    <FilingDate>5/15/2026</FilingDate>
    <DocID>10061234</DocID>
  </Member>
</FinancialDisclosure>`;

test('CongressTrackerService extracts DEFLATE ZIP index, filters PTRs by member, and parses PTR rows', async () => {
  const zipBuf = buildSingleEntryZip('2026FD.xml', SAMPLE_XML);
  const xml = extractXmlFromZipBuffer(zipBuf);
  const all = parseHouseIndexXml(xml, 2026);
  assert.equal(all.length, 2);
  assert.equal(all[0].docId, '20035143');
  assert.equal(all[0].filingDate, '2026-08-21');
  assert.equal(all[0].pdfUrl, 'https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/2026/20035143.pdf');

  const svc = new CongressTrackerService({
    fetchFn: async () => ({
      ok: true,
      arrayBuffer: async () => zipBuf
    })
  });

  const res = await svc.getDisclosures({ year: 2026, member: 'pelosi', type: 'P' });
  assert.equal(res.available, true);
  assert.equal(res.filings.length, 1);
  assert.equal(res.filings[0].district, 'CA11');

  const ptrSample = 'SP Bloom Energy Corp (BE) [OP]   P 07/24/2026 08/01/2026 $1,000,001 - $5,000,000\nSP Old Corp (OLD) [ST]   S 05/01/2026 06/20/2026 $15,001 - $50,000';
  const rows = parsePtrText(ptrSample, { filedDate: '2026-08-21' });
  assert.equal(rows.length, 2);
  assert.equal(rows[0].owner, 'spouse');
  assert.equal(rows[0].ticker, 'BE');
  assert.equal(rows[0].action, 'purchase');
  assert.equal(rows[0].delayDays, 28);
  assert.equal(rows[0].late, false);
  assert.equal(rows[1].late, true);
});

test('CongressTrackerService fails honestly without fabricating filings when offline', async () => {
  const svc = new CongressTrackerService({
    fetchFn: async () => {
      throw new Error('Network unreachable');
    }
  });
  const res = await svc.getDisclosures({ year: 2026, member: 'pelosi' });
  assert.equal(res.available, false);
  assert.deepEqual(res.filings, []);
  assert.match(res.caveat, /30-45 days/i);
});
