import test from 'node:test';
import assert from 'node:assert/strict';
import { jobOutbox } from '../src/core/pipeline.ts';
import { SYSTEM_SETTINGS } from '../src/core/audience.ts';
import { newBudget } from '../src/storage/budget.ts';
import { TERMS_VERSION } from '../src/core/terms.ts';
import * as db from '../src/storage/db.ts';
import { ADMIN, migratedDb, testEnv } from './helpers.ts';

const now = Date.parse('2026-12-11T12:00:00Z') / 1000;
const uid = ADMIN + 10;
const fixture = async (sendMessage: (id: number, text: string) => Promise<{message_id: number}>) => {
  const d = migratedDb(), D = d as unknown as D1Database;
  const env = testEnv(d);
  await db.ensureUser(D, uid, false, now);
  const ctx = { db: D, env, adminId: ADMIN, now, budget: newBudget(), reserveD1: 0,
    settings: SYSTEM_SETTINGS, cache: { counters: new Map() }, tg: { sendMessage } } as Parameters<typeof jobOutbox>[0];
  return { D, ctx };
};

test('outbox protects stale arbitration evidence even when signal is still notified and queue is young', async () => {
  const sent: string[] = [];
  const { D, ctx } = await fixture(async (_uid, text) => { sent.push(text); return { message_id: 1 }; });
  const create = async (name: string, evidenceAt: number, legacy = false, evaluatedAfterQueue = false) => {
    const it = await db.upsertItem(D, name, now);
    const created = now - 60;
    const sig = await db.upsertSignal(D, {
      dedupKey: 'arb:' + it.id, kind: 'arbitrage_steam', itemId: it.id, state: 'notified', priority: 'high',
      category: null, buySource: 'skinport', sellSource: 'steam', buyKop: 500, sellKop: 700, proceedsKop: 650,
      spreadKop: 150, roiBp: 3000, reason: 'test',
      snapshot: { buy: { fetched_at: evidenceAt }, steamLow: { fetched_at: now - 250 }, at: evaluatedAfterQueue ? created + 30 : created },
      now,
    });
    const ref = legacy ? `${sig.id}:${created}` : `arb:${sig.id}:${evidenceAt}:${created}`;
    await D.prepare("INSERT INTO outbox (telegram_id,kind,ref,signal_id,text,not_before,created_at) VALUES (?,'arbitrage',?,?,?,?,?)")
      .bind(uid, ref, sig.id, name, created, created).run();
  };
  await create('Stale From Old Evidence', now - 1801);
  await create('Fresh New Format', now - 210);
  await create('Fresh Known Legacy Evidence', now - 210, true);
  await create('Legacy Snapshot Changed', now - 210, true, true);
  await jobOutbox(ctx);
  assert.deepEqual(sent.sort(), ['Fresh Known Legacy Evidence', 'Fresh New Format']);
  assert.equal((await D.prepare("SELECT COUNT(*) AS n FROM outbox WHERE state='dropped'").first<{n: number}>())?.n, 2);
});

test('outbox rearms the sell target on Telegram 403 and for later unsent targets of the blocked chat', async () => {
  let attempts = 0;
  const { D, ctx } = await fixture(async () => { attempts++; throw new Error('Telegram 403 Forbidden'); });
  await db.setSetting(D, uid, 'terms_ok', TERMS_VERSION, now);
  await db.storeFx(D, [{ base: 'USD', rateMicro: 40000000, rateDate: '2026-12-11', source: 'nbu' }], now);
  for (const [i, name] of ['Revolution Case', 'Dreams & Nightmares Case'].entries()) {
    const it = await db.upsertItem(D, name, now);
    const created = now - 120 + i;
    const target = 540;
    await D.prepare('INSERT INTO meta (key,value) VALUES (?,?)')
      .bind('open_quote:' + name, JSON.stringify({ steam: { cents: 100, at: now - 250, listings: null } })).run();
    await D.prepare('INSERT INTO sell_alerts (telegram_id,item_id,target_kop,created_at,notified_at) VALUES (?,?,?,?,?)')
      .bind(uid, it.id, target, created - 120, created).run();
    await D.prepare("INSERT INTO outbox (telegram_id,kind,ref,text,not_before,created_at) VALUES (?,'sell_target',?,?,?,?)")
      .bind(uid, `sell:${it.id}:${target}:${now + 450}:${created}`, name, created, created).run();
  }
  await jobOutbox(ctx);
  assert.equal(attempts, 1, 'subsequent pending rows for blocked chat are never sent');
  assert.equal((await db.getSettings(D, uid)).notify_enabled, '0');
  assert.equal((await D.prepare("SELECT COUNT(*) AS n FROM outbox WHERE state='dropped'").first<{n: number}>())?.n, 2);
  assert.equal((await D.prepare("SELECT COUNT(*) AS n FROM sell_alerts WHERE notified_at IS NULL").first<{n: number}>())?.n, 2);
});
