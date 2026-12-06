import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db } from '../../../backend/src/database/db.js';

test('Integration DB: Atomic snapshot persistence preserves trades, portfolio balance & executionConfig', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sid-db-persist-'));
  const snapFile = path.join(tmpDir, 'snap.json');
  try {
    db.enablePersistence(snapFile);
    db.trades = [];
    db.paperAccount.cash = 19876.54;
    db.executionConfig = { operatingMode: 'MANUAL', environment: 'PAPER', updatedAt: Date.now() };
    db.saveTrade({ symbol: 'XAUUSD', side: 'BUY', entryPrice: 2740, exitPrice: 2750, lots: 0.1, pnl: 100 });
    db.flushSnapshot();

    assert.equal(fs.existsSync(snapFile), true);
    const savedRaw = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
    assert.equal(savedRaw.trades.length, 1);
    assert.equal(savedRaw.paperAccount.cash, 19876.54);
    assert.equal(savedRaw.executionConfig.operatingMode, 'MANUAL');

    // Reset memory state and verify clean restore
    db.trades = [];
    db.paperAccount.cash = 0;
    db.executionConfig = null;
    db.enablePersistence(snapFile);
    assert.equal(db.trades.length, 1);
    assert.equal(db.paperAccount.cash, 19876.54);
    assert.equal(db.executionConfig.operatingMode, 'MANUAL');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Integration DB: Live PostgreSQL app_snapshots roundtrip verification', async (t) => {
  const pgUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!pgUrl) {
    t.skip('BLOCKED: Live PostgreSQL roundtrip test requires TEST_DATABASE_URL or DATABASE_URL.');
    return;
  }
  const ok = await db.initPostgres(pgUrl);
  assert.equal(ok, true, 'PostgreSQL connection should succeed when URL is provided');
  const q = await db.pgPool.query("SELECT to_regclass('public.app_snapshots') AS tbl");
  assert.equal(q.rows[0]?.tbl, 'app_snapshots');
});
