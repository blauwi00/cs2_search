import test from 'node:test';
import assert from 'node:assert/strict';
import { handleIngest } from '../src/ingest.ts';
import { runCycle } from '../src/core/runner.ts';
import { jobSellAlerts, pickSellQuote } from '../src/core/sellalerts.ts';
import { TERMS_VERSION } from '../src/core/terms.ts';
import * as db from '../src/storage/db.ts';
import { ADMIN, migratedDb, mockFetch, telegramRoute, testEnv } from './helpers.ts';

const now = Date.parse('2026-12-11T12:00:00Z') / 1000;
const usd = { base: 'USD' as const, rateMicro: 40000000, rateDate: '2026-12-11', source: 'nbu' };
const buyer = ADMIN + 3;
const seller = ADMIN + 4;
const name = 'Revolution Case';
const secret = 'ingest_test_notifications_secret';

test('sell target price: newest fresh quote, direct wins ties, never use expired snapshot', () => {
  const snapshot = { cents: 100, at: now - 60, listings: null };
  assert.deepEqual(pickSellQuote({ price_kop: 3900, fetched_at: now - 120 }, snapshot, usd, now), {
    kop: 4000, at: now - 60, source: 'openskin',
  });
  assert.equal(pickSellQuote({ price_kop: 3900, fetched_at: now - 60 }, snapshot, usd, now)?.kop, 3900);
  assert.equal(pickSellQuote(null, snapshot, null, now), null);
  assert.equal(pickSellQuote(null, snapshot, usd, now + 21600), null);
});

test('outbox skips queued buy target changed by user and revalidates sell preference', async () => {
  const d = migratedDb(), D = d as unknown as D1Database;
  const e = testEnv(d, { INGEST_SECRET: secret, COLLECTOR: 'github' });
  const it = await db.upsertItem(D, name, now);
  await db.ensureUser(D, buyer, false, now);
  await db.ensureUser(D, seller, false, now);
  await db.addWatch(D, buyer, it.id, now);
  const w = (await db.listWatch(D, buyer))[0]!;
  await db.setWatchTarget(D, buyer, w.id, 4200);
  await db.setSetting(D, seller, 'terms_ok', TERMS_VERSION, now);
  for (const uid of [buyer, seller]) {
    await db.setSetting(D, uid, 'quiet_start', '13', now);
    await db.setSetting(D, uid, 'quiet_end', '14', now);
  }
  await db.storeFx(D, [usd], now);
  await D.prepare('INSERT INTO sell_alerts (telegram_id, item_id, target_kop, created_at, notified_at) VALUES (?, ?, ?, ?, NULL)')
    .bind(seller, it.id, 3900, now).run();
  const post = await handleIngest(new Request('https://w/ingest', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Ingest-Secret': secret },
    body: JSON.stringify({ kind: 'open_prices', items: [{ name, prices: {
      steam: { ask: 1, currency: 'USD', updated_at: new Date((now - 60) * 1000).toISOString() },
    }}] }),
  }), e, now);
  assert.equal(post.status, 200);
  assert.equal((await post.json() as { sellAlerts: number }).sellAlerts, 1, 'OpenSkin ingest evaluates sell target');
  const sent: { method: string; body: Record<string, unknown> }[] = [];
  const { fetcher } = mockFetch([telegramRoute(sent)]);
  await runCycle(e, { now: now + 60, fetcher, force: ['evaluate'] });
  const queued = await D.prepare("SELECT kind, text FROM outbox WHERE state = 'pending' AND kind IN ('target','sell_target')").all<{kind: string; text: string}>();
  assert.deepEqual(new Set(queued.results.map(x => x.kind)), new Set(['target', 'sell_target']));
  assert.match(queued.results.find(x => x.kind === 'sell_target')!.text, /OpenSkin/);
  await db.setWatchTarget(D, buyer, w.id, 3500);
  for (const uid of [buyer, seller]) {
    await db.setSetting(D, uid, 'quiet_start', '0', now + 61);
    await db.setSetting(D, uid, 'quiet_end', '0', now + 61);
  }
  await D.prepare("UPDATE outbox SET not_before = ? WHERE state = 'pending'").bind(now + 61).run();
  await db.setSetting(D, seller, 'sig_target', '0', now + 61);
  await runCycle(e, { now: now + 120, fetcher, force: ['outbox'] });
  assert.equal(sent.filter(x => x.method === 'sendMessage').length, 0);
  assert.equal((await D.prepare("SELECT COUNT(*) AS n FROM outbox WHERE state = 'dropped' AND kind IN ('target','sell_target')").first<{n: number}>())?.n, 2);
  assert.equal((await D.prepare('SELECT notified_at FROM sell_alerts WHERE telegram_id = ? AND item_id = ?').bind(seller, it.id).first<{notified_at: number | null}>())?.notified_at, null);

  await db.setSetting(D, seller, 'sig_target', '1', now + 121);
  assert.equal((await jobSellAlerts({ db: D, now: now + 180 })).sent, 1);
  await runCycle(e, { now: now + 240, fetcher, force: ['outbox'] });
  assert.equal(sent.filter(x => x.method === 'sendMessage' && x.body.chat_id === seller).length, 1);
});
