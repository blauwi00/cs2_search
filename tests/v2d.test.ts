// Ценолов 2.0, этап D: сообщество — приватность по умолчанию, только виртуальные счета, без личных данных.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migratedDb, testEnv } from './helpers.ts';
import * as db from '../src/storage/db.ts';
import { signInitData } from '../src/webapp/auth.ts';
import { handleAppApi } from '../src/webapp/api.ts';
import { catalogLines } from '../src/catalog.ts';
import { publicStats } from '../src/core/community.ts';
import { deleteUserStmts } from '../src/core/terms.ts';

const NOW = Date.parse('2026-11-30T12:00:00Z') / 1000;
async function api(env: ReturnType<typeof testEnv>, uid: number, path: string, method = 'GET', body?: unknown) {
  const init = await signInitData({ auth_date: String(NOW), query_id: 'Q', user: JSON.stringify({ id: uid }) }, 'TEST_TOKEN');
  const r = await handleAppApi(new Request('https://w/app/api/' + path, { method, headers: { 'X-Init-Data': init }, body: body ? JSON.stringify(body) : undefined }), env, NOW);
  return { status: r.status, body: await r.json() as Record<string, any>, raw: '' };
}

test('статистика: доходность по закрытым сделкам, просадка, рейтинг только после 7 дней и 5 сделок', () => {
  const ev = [{ kind: 'buy' as const, item: 'X', market: 'skinport' as const, qty: 1, priceKop: 1000, feeKop: 0, at: 1 }, { kind: 'sell' as const, item: 'X', market: 'skinport' as const, qty: 1, priceKop: 1200, feeKop: 96, at: 2 }];
  const s = publicStats(10000, NOW - 3 * 86400, ev, NOW);
  assert.equal(s.returnBp, 104, '+104 коп. к 100 ₴ = +1,04%'); assert.equal(s.trades, 2); assert.equal(s.ranked, false); assert.match(s.reason!, /7 дней/);
  assert.equal(publicStats(10000, NOW - 10 * 86400, ev, NOW).reason, 'в рейтинге — от 5 сделок');
});

test('сообщество: по умолчанию приватно, публично — только с виртуальным счётом, без ID, подписка, жалобы, удаление данных', async () => {
  const d = migratedDb(); const D = d as unknown as D1Database; const env = testEnv(d);
  await db.storeFx(D, [{ base: 'USD', rateMicro: 40_000_000, rateDate: '2026-11-30', source: 'nbu' }], NOW);
  await D.prepare('INSERT INTO catalog_chunks (chunk, names, updated_at) VALUES (0, ?, ?)').bind(catalogLines(['AK-47 | Slate (Field-Tested)']), 1).run();
  assert.equal((await api(env, 1, 'community/profile', 'POST', { alias: 'a', public: false })).status, 400, 'короткий псевдоним');
  assert.equal((await api(env, 1, 'community/profile', 'POST', { alias: 'Trader_1', public: true })).status, 400, 'без виртуального счёта публиковать нечего');
  assert.equal((await api(env, 1, 'community/profile', 'POST', { alias: 'Trader_1', public: false })).status, 200);
  assert.equal((await api(env, 2, 'community')).body.profiles.length, 0, 'приватный профиль не виден');
  await api(env, 1, 'paper/start', 'POST', { startKop: 100000 });
  assert.equal((await api(env, 1, 'community/profile', 'POST', { public: true })).body.public, true);
  assert.equal((await api(env, 2, 'community/profile', 'POST', { alias: 'trader_1', public: false })).status, 400, 'псевдоним занят (без учёта регистра)');
  const list = await api(env, 2, 'community');
  assert.equal(list.body.profiles.length, 1); assert.equal(list.body.profiles[0].alias, 'Trader_1');
  assert.ok(!JSON.stringify(list.body).includes('"t"') && !/telegram|steam_id|cashKop|startKop/i.test(JSON.stringify(list.body)), 'ни ID, ни балансов');
  const p = await api(env, 2, 'community/p/Trader_1');
  assert.equal(p.status, 200); assert.ok(!/cashKop|startKop|telegram/i.test(JSON.stringify(p.body)));
  assert.equal((await api(env, 2, 'community/follow', 'POST', { alias: 'Trader_1' })).body.on, true);
  assert.equal((await api(env, 2, 'community')).body.profiles[0].followed, true);
  assert.equal((await api(env, 1, 'community/follow', 'POST', { alias: 'Trader_1' })).status, 404, 'на себя не подписаться');
  for (let u = 10; u < 15; u++) await api(env, u, 'community/report', 'POST', { alias: 'Trader_1', reason: 'спам' });
  assert.equal((await api(env, 3, 'community')).body.profiles.length, 0, 'после 5 жалоб профиль скрыт до проверки');
  await D.batch(deleteUserStmts(D, 1));
  assert.equal((d.db.prepare('SELECT COUNT(*) AS n FROM public_profiles').get() as { n: number }).n, 0);
  assert.equal((d.db.prepare('SELECT COUNT(*) AS n FROM follows').get() as { n: number }).n, 0, 'удаление данных убирает и подписки');
});
