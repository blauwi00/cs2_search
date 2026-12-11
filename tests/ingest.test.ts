import test from 'node:test';
import assert from 'node:assert/strict';
import { migratedDb, testEnv, mockFetch, json, telegramRoute, fixtureJson, ADMIN } from './helpers.ts';
import { handleIngest } from '../src/ingest.ts';
import { runCycle } from '../src/core/runner.ts';
import * as db from '../src/storage/db.ts';

const NOW = Date.parse('2026-11-04T12:00:00Z') / 1000;
type Sent = { method: string; body: Record<string, unknown> };
const SECRET = 'ingest_secret_test_123';

function env(d: ReturnType<typeof migratedDb>) { return testEnv(d, { INGEST_SECRET: SECRET, COLLECTOR: 'github' }); }
const post = (body: unknown, secret = SECRET) => new Request('https://w/ingest', {
  method: 'POST', headers: { 'X-Ingest-Secret': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

async function seed(d: ReturnType<typeof migratedDb>, name: string) {
  const D = d as unknown as D1Database;
  const it = await db.upsertItem(D, name, NOW);
  await db.addWatch(D, ADMIN, it.id, NOW);
  return it;
}

test('ingest: без верного секрета — 403; список предметов отдаётся сборщику', async () => {
  const d = migratedDb();
  const e = env(d);
  await seed(d, 'Revolution Case');
  assert.equal((await handleIngest(post({ kind: 'steam', items: [] }, 'wrong_secret_xxxx'), e, NOW)).status, 403);
  assert.equal((await handleIngest(new Request('https://w/ingest/items'), e, NOW)).status, 403);
  const r = await handleIngest(new Request('https://w/ingest/items', { headers: { 'X-Ingest-Secret': SECRET } }), e, NOW);
  assert.deepEqual((await r.json() as { items: string[] }).items, ['Revolution Case']);
  assert.equal((await handleIngest(post({ kind: 'nope', fetchedAt: NOW }), e, NOW)).status, 400);
  assert.equal((await handleIngest(post({ kind: 'steam', fetchedAt: NOW - 7200, items: [] }), e, NOW)).status, 400, 'старые данные не принимаются');
  const noSecret = testEnv(d, { COLLECTOR: 'github' });
  assert.equal((await handleIngest(post({ kind: 'steam' }), noSecret, NOW)).status, 403, 'без INGEST_SECRET приём закрыт');
});

test('ingest: ответы Steam проверяются теми же разборщиками; чужие предметы и ошибки не пишутся', async () => {
  const d = migratedDb();
  const e = env(d);
  const it = await seed(d, 'Revolution Case');
  const r = await handleIngest(post({ kind: 'steam', fetchedAt: NOW, items: [
    { name: 'Revolution Case', ok: true, body: { success: true, lowest_price: '10₴', median_price: '9,20₴', volume: '66,133' } },
    { name: 'Not Watched', ok: true, body: { success: true, lowest_price: '1₴' } },
    { name: 'Revolution Case', ok: false, status: 429 },
  ] }), e, NOW);
  const res = await r.json() as { stored: number; unknown: number; errors: number };
  assert.equal(res.stored, 2);
  assert.equal(res.unknown, 1);
  assert.equal(res.errors, 1);
  const q = await db.getQuotes(d as unknown as D1Database, it.id);
  assert.equal(q.find((x) => x.price_type === 'lowest_listing')!.price_kop, 1000);
  assert.equal(q.find((x) => x.price_type === 'median_24h')!.volume, 66133);
  const flag = d.db.prepare('SELECT needs_eval FROM items WHERE id = ?').get(it.id) as { needs_eval: number };
  assert.equal(flag.needs_eval, 2, 'цена Steam изменилась → проверить события Steam');
  const st = (await db.listSourceStatus(d as unknown as D1Database)).find((s) => s.source === 'collector');
  assert.equal(st?.status, 'ok');
});

test('режим сборщика: Worker не ходит в Steam/Skinport сам; сигнал приходит после данных сборщика', async () => {
  const d = migratedDb();
  const e = env(d);
  await seed(d, 'AK-47 | Redline (Field-Tested)');
  const sent: Sent[] = [];
  const { fetcher, calls } = mockFetch([
    telegramRoute(sent),
    { match: (u) => u.startsWith('https://bank.gov.ua/'), respond: () => json(fixtureJson('nbu.json')) },
  ]);
  await runCycle(e, { now: NOW, fetcher });
  assert.ok(!calls.some((c) => /steamcommunity|skinport/.test(c.url)), 'сам Worker к площадкам не обращается');

  await handleIngest(post({ kind: 'skinport_items', fetchedAt: NOW, items: (fixtureJson('skinport_items.json') as unknown[]) }), e, NOW);
  await handleIngest(post({ kind: 'steam', fetchedAt: NOW, items: [{ name: 'AK-47 | Redline (Field-Tested)', ok: true, body: fixtureJson('steam_priceoverview_uah.json') }] }), e, NOW);
  await runCycle(e, { now: NOW + 60, fetcher });
  const arb = sent.filter((s) => s.method === 'sendMessage' && String(s.body.text).includes('НАЙДЕНА ВОЗМОЖНОСТЬ'));
  assert.equal(arb.length, 1);
  assert.ok(String(arb[0].body.text).includes('382,50 ₴'), '8,50 EUR × 45 (тестовый курс) = 382,50 грн');
});

test('сборщик молчит дольше 45 минут — одно техническое предупреждение', async () => {
  const d = migratedDb();
  const e = env(d);
  await seed(d, 'Revolution Case');
  await handleIngest(post({ kind: 'steam', fetchedAt: NOW, items: [{ name: 'Revolution Case', ok: true, body: { success: true, lowest_price: '10₴' } }] }), e, NOW);
  const sent: Sent[] = [];
  const { fetcher } = mockFetch([telegramRoute(sent), { match: (u) => u.startsWith('https://bank.gov.ua/'), respond: () => json(fixtureJson('nbu.json')) }]);
  await d.db.exec(`INSERT OR IGNORE INTO scheduler_jobs (name, interval_sec, next_run_at) VALUES ('health', 300, 0)`);
  await runCycle(e, { now: NOW + 3600, fetcher, force: ['health'] });
  await runCycle(e, { now: NOW + 4000, fetcher, force: ['health'] });
  assert.equal(sent.filter((s) => String(s.body.text ?? '').includes('Сборщик цен')).length, 1);
});

test('картинки всего каталога: пачкой до 1000, курсор прохода сохраняется', async () => {
  const { migratedDb, testEnv } = await import('./helpers.ts');
  const { handleIngest } = await import('../src/ingest.ts');
  const d = migratedDb(); const env = testEnv(d, { INGEST_SECRET: 'ingest_secret_test_123' });
  const T = 1_793_000_000;
  const post = (body: object) => handleIngest(new Request('https://w.dev/ingest', { method: 'POST', headers: { 'X-Ingest-Secret': 'ingest_secret_test_123' }, body: JSON.stringify(body) }), env, T);
  const items = [{ name: '★ Karambit | Doppler (Factory New)', url: 'https://community.akamai.steamstatic.com/economy/image/abc' }, { name: 'Bad', url: 'https://evil.example/x.png' }];
  const r = await (await post({ kind: 'images', fetchedAt: T, cursor: 1000, items })).json() as { stored: number };
  assert.equal(r.stored, 1);
  const g = await (await handleIngest(new Request('https://w.dev/ingest/items', { headers: { 'X-Ingest-Secret': 'ingest_secret_test_123' } }), env, T)).json() as { imgCursor: number };
  assert.equal(g.imgCursor, 1000);
  await post({ kind: 'images', fetchedAt: T, cursor: -1, items: [] });
  const g2 = await (await handleIngest(new Request('https://w.dev/ingest/items', { headers: { 'X-Ingest-Secret': 'ingest_secret_test_123' } }), env, T + 8 * 86400)).json() as { imgCursor: number };
  assert.equal(g2.imgCursor, 0, 'через неделю — новый проход');
});

test('бережём Steam: после 429 — пауза, растущая при повторах; спокойный запуск — сброс', async () => {
  const { migratedDb, testEnv } = await import('./helpers.ts');
  const { handleIngest } = await import('../src/ingest.ts');
  const d = migratedDb(); const env = testEnv(d, { INGEST_SECRET: 'ingest_secret_test_123' });
  const T = 1_793_000_000;
  const post = (limited: boolean, at: number) => handleIngest(new Request('https://w.dev/ingest', { method: 'POST', headers: { 'X-Ingest-Secret': 'ingest_secret_test_123' }, body: JSON.stringify({ kind: 'steam_limit', fetchedAt: at, limited, requests: 5 }) }), env, at);
  const pause = async (at: number) => ((await (await handleIngest(new Request('https://w.dev/ingest/items', { headers: { 'X-Ingest-Secret': 'ingest_secret_test_123' } }), env, at)).json()) as any).steamPauseUntil;
  await post(true, T); assert.equal(await pause(T), T + 30 * 60);
  await post(true, T + 1800); assert.equal(await pause(T + 1800), T + 1800 + 60 * 60);
  await post(false, T + 7200); assert.equal(await pause(T + 7200), 0);
});

test('бережём записи D1: та же цена в течение 15 минут не переписывается, позже — обновляется время', async () => {
  const d = migratedDb();
  const e = env(d);
  const it = await seed(d, 'Revolution Case');
  const body = (at: number, price = '10₴') => post({ kind: 'steam', fetchedAt: at, items: [
    { name: 'Revolution Case', ok: true, body: { success: true, lowest_price: price, median_price: '9,20₴', volume: '66,133' } },
  ] });
  const D = d as unknown as D1Database;
  const fetched = async () => (await db.getQuotes(D, it.id)).find((x) => x.price_type === 'lowest_listing')!.fetched_at;
  await handleIngest(body(NOW), e, NOW);
  d.db.exec('UPDATE items SET needs_eval = 0');
  await handleIngest(body(NOW + 600), e, NOW + 600);
  assert.equal(await fetched(), NOW, 'без изменений через 10 мин — не пишем');
  assert.equal((d.db.prepare('SELECT needs_eval FROM items WHERE id = ?').get(it.id) as { needs_eval: number }).needs_eval, 0, 'и пересчёт не нужен');
  await handleIngest(body(NOW + 700, '11₴'), e, NOW + 700);
  assert.equal(await fetched(), NOW + 700, 'цена изменилась — пишем сразу');
  await handleIngest(body(NOW + 700 + db.QUOTE_REFRESH_SEC, '11₴'), e, NOW + 700 + db.QUOTE_REFRESH_SEC);
  assert.equal(await fetched(), NOW + 700 + db.QUOTE_REFRESH_SEC, 'через 15 мин — обновляем, чтобы данные не считались устаревшими');
});

test('домашний агент: свой ключ из приложения владельца — только цены Steam; общий ключ сборщика не нужен', async () => {
  const { signInitData } = await import('../src/webapp/auth.ts');
  const { handleAppApi } = await import('../src/webapp/api.ts');
  const d = migratedDb();
  const e = env(d);
  await seed(d, 'Revolution Case');
  const init = (id: number) => signInitData({ auth_date: String(NOW), query_id: 'Q', user: JSON.stringify({ id }) }, 'TEST_TOKEN');
  const keyFor = async (id: number) => (await handleAppApi(new Request('https://w/app/api/owner/agent-key', { method: 'POST', headers: { 'X-Init-Data': await init(id) } }), e, NOW)).json() as Promise<Record<string, any>>;
  assert.equal((await keyFor(999)).ok, false, 'ключ выдаётся только владельцу');
  const { key } = await keyFor(ADMIN);
  assert.match(key, /^ag_[0-9a-f]{48}$/);
  assert.ok(!JSON.stringify(d.db.prepare(`SELECT value FROM meta WHERE key = 'agent_key_hash'`).get()).includes(key), 'в базе — только хэш');
  const items = await handleIngest(new Request('https://w/ingest/items', { headers: { 'X-Ingest-Secret': key } }), e, NOW);
  assert.equal(items.status, 200, 'агент получает список предметов');
  const r = await handleIngest(post({ kind: 'steam', fetchedAt: NOW, items: [{ name: 'Revolution Case', ok: true, body: { success: true, lowest_price: '10₴', median_price: '9,20₴', volume: '66' } }] }, key), e, NOW);
  assert.equal(r.status, 200, 'цены Steam принимаются');
  assert.equal((await handleIngest(post({ kind: 'scan', fetchedAt: NOW, items: [] }, key), e, NOW)).status, 403, 'остальное — только с общим ключом');
  assert.equal((await handleIngest(new Request('https://w/ingest/backtest', { headers: { 'X-Ingest-Secret': key } }), e, NOW)).status, 403);
  assert.equal((await handleIngest(post({ kind: 'steam', fetchedAt: NOW, items: [] }, 'ag_' + '0'.repeat(48)), e, NOW)).status, 403, 'чужой ключ');
  const { key: key2 } = await keyFor(ADMIN);
  assert.equal((await handleIngest(post({ kind: 'agent_ping', fetchedAt: NOW, requests: 1, limited: false }, key), e, NOW)).status, 403, 'новый ключ отключает старый');
  assert.equal((await handleIngest(post({ kind: 'agent_ping', fetchedAt: NOW, requests: 1, limited: false }, key2), e, NOW)).status, 200);
});

test('OpenSkin ingestion uses marketplace timestamps and never replaces newer prices', async () => {
  const d = migratedDb();
  const e = env(d);
  const name = 'Revolution Case';
  const ask = (price: number, age: number) => ({ ask: price, currency: 'USD', updated_at: new Date((NOW - age) * 1000).toISOString() });
  const ingest = (prices: object) => handleIngest(post({ kind: 'open_prices', fetchedAt: NOW, items: [{ name, prices }] }), e, NOW);
  const first = await ingest({ steam: ask(.13, 14400), skinport: ask(.11, 300) });
  assert.equal(first.status, 200);
  assert.equal((await first.json() as any).stored, 1);
  assert.equal((await (await ingest({ steam: ask(.27, 15000), skinport: ask(.14, 4400) })).json() as any).stored, 0);
  assert.equal((await (await ingest({ steam: ask(.19, 15100), csfloat: ask(.09, 1200) })).json() as any).stored, 1);
  const stored = JSON.parse(String(d.db.prepare("SELECT value FROM meta WHERE key = ?").get('open_quote:' + name)?.value));
  assert.deepEqual(stored, { steam: { cents: 13, at: NOW - 14400, listings: null },
    skinport: { cents: 11, at: NOW - 300, listings: null }, csfloat: { cents: 9, at: NOW - 1200 } });
  assert.equal(d.db.prepare("SELECT COUNT(*) AS n FROM market_quotes").get()?.n, 0, 'does not activate existing alert paths');
});

test('Mini App displays OpenSkin Steam and cash listings with separate timestamps; direct Steam wins when newer', async () => {
  const { handleAppApi } = await import('../src/webapp/api.ts');
  const { signInitData } = await import('../src/webapp/auth.ts');
  const d = migratedDb(); const e = env(d);
  const name = 'Revolution Case';
  await seed(d, name);
  await db.storeFx(d as unknown as D1Database, [{ base: 'USD', rateMicro: 40000000, rateDate: '2026-11-04', source: 'nbu' }], NOW);
  const inst = await signInitData({ auth_date: String(NOW), query_id: 'P', user: JSON.stringify({ id: ADMIN }) }, 'TEST_TOKEN');
  const prices = () => handleAppApi(new Request('https://w/app/api/prices?name=' + encodeURIComponent(name), { headers: { 'X-Init-Data': inst } }), e, NOW).then(r => r.json()) as Promise<any>;
  const at = NOW - 14400, cashAt = NOW - 300;
  await handleIngest(post({ kind: 'open_prices', items: [{ name, prices: {
    steam: { ask: .13, currency: 'USD', updated_at: new Date(at * 1000).toISOString() },
    skinport: { ask: .11, currency: 'USD', updated_at: new Date(cashAt * 1000).toISOString() },
  } }] }), e, NOW);
  const p = await prices();
  assert.equal(p.steam?.kop, 520); assert.equal(p.steam?.prices.listing.at, at); assert.equal(p.steam?.provider, 'OpenSkin');
  assert.equal(p.sites.find((x: any) => x.key === 'skinport')?.kop, 440); assert.equal(p.sites.find((x: any) => x.key === 'skinport')?.at, cashAt);
  await handleIngest(post({ kind: 'steam', items: [{ name, ok: true, body: { success: true, lowest_price: '5,10₴' } }] }), e, NOW);
  const q = await prices();
  assert.equal(q.steam?.kop, 510); assert.equal(q.steam?.provider, null);
});
