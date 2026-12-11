import test from 'node:test';
import assert from 'node:assert/strict';
import { jobEvaluate } from '../src/core/pipeline.ts';
import { SYSTEM_SETTINGS } from '../src/core/audience.ts';
import { newBudget } from '../src/storage/budget.ts';
import * as db from '../src/storage/db.ts';
import { ADMIN, migratedDb, testEnv } from './helpers.ts';

const now = Date.parse('2026-12-11T12:00:00Z') / 1000;
const name = 'Revolution Case';

async function queueTargets(thresholds: number[], price: number) {
  const d = migratedDb();
  const D = d as unknown as D1Database;
  const env = testEnv(d);
  const it = await db.upsertItem(D, name, now);
  for (const [i, target] of thresholds.entries()) {
    const uid = ADMIN + 10 + i;
    await db.ensureUser(D, uid, false, now);
    await db.addWatch(D, uid, it.id, now);
    const w = (await db.listWatch(D, uid))[0]!;
    await db.setWatchTarget(D, uid, w.id, target);
  }
  await db.storeFx(D, [{ base: 'USD', rateMicro: 40000000, rateDate: '2026-12-11', source: 'nbu' }], now);
  await D.prepare('INSERT INTO meta (key,value) VALUES (?,?)')
    .bind('open_quote:' + name, JSON.stringify({ steam: { cents: price / 40, at: now - 60, listings: null } })).run();
  const ctx = { db: D, env, adminId: ADMIN, now, budget: newBudget(), reserveD1: 0,
    settings: SYSTEM_SETTINGS, cache: { counters: new Map() } } as Parameters<typeof jobEvaluate>[0];
  await jobEvaluate(ctx);
  return (await D.prepare("SELECT telegram_id, ref FROM outbox WHERE kind='target' ORDER BY telegram_id")
    .all<{ telegram_id: number; ref: string }>()).results;
}

test('buy target alerts: stricter nonmatching target does not block another user', async () => {
  const rows = await queueTargets([480, 720], 600);
  assert.deepEqual(rows.map(r => r.telegram_id), [ADMIN + 11]);
});

test('buy target alerts: seven different targets queue without a first-five cap', async () => {
  const rows = await queueTargets([720, 721, 722, 723, 724, 725, 726], 600);
  assert.deepEqual(rows.map(r => r.telegram_id), Array.from({ length: 7 }, (_, i) => ADMIN + 10 + i));
  assert.ok(rows.every(r => /^open-skin:\d+:\d+:\d+$/.test(r.ref)));
});
