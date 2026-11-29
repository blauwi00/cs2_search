// Ценолов 2.0, этап C: индексы, радар, влияние обновлений, машина времени.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migratedDb, testEnv, ADMIN } from './helpers.ts';
import { signInitData } from '../src/webapp/auth.ts';
import { handleAppApi } from '../src/webapp/api.ts';
import { handleIngest } from '../src/ingest.ts';
import { runTimeMachine } from '../src/core/timemachine.ts';
// @ts-expect-error — модуль сборщика на JS
import { baskets, indexPoint, radar, indexCategory } from '../.github/scripts/v2market.mjs';

const NOW = Date.parse('2026-11-30T12:00:00Z') / 1000;
const M = (o: Record<string, Record<string, number>>) => new Map(Object.entries(o));

test('индекс: фиксированная корзина, геометрическое среднее, покрытие, ошибки объявлений не влияют', () => {
  assert.equal(indexCategory('Fracture Case'), 'cases'); assert.equal(indexCategory('★ Karambit | Fade (Factory New)'), 'knives');
  assert.equal(indexCategory('★ StatTrak™ Karambit | Fade (Factory New)'), null, 'StatTrak-ножи не смешиваем');
  assert.equal(indexCategory("Cmdr. Mae 'Dead Cold' Jamison | SWAT"), 'agents');
  const base = M({ 'A Case': { csfloat: 100 }, 'B Case': { csfloat: 400 }, 'C Case': { csfloat: 50 } });
  const bk = baskets(base); assert.deepEqual(bk.cases, ['A Case', 'B Case'], 'дешевле $1 в базовый день — не в корзине');
  const p = indexPoint(base, M({ 'A Case': { csfloat: 200 }, 'B Case': { csfloat: 200 }, 'D Case': { csfloat: 999 } }), bk.cases);
  assert.equal(p.value, 100, '×2 и ×0,5 → геометрическое среднее = 100'); assert.equal(p.coverage, 1);
  const half = indexPoint(base, M({ 'A Case': { csfloat: 110 } }), bk.cases);
  assert.equal(half.coverage, 0.5); assert.equal(half.incomplete, true);
  assert.equal(indexPoint(base, M({ 'A Case': { csfloat: 100000 } }), bk.cases), null, 'рост в 1000 раз — ошибка, точки нет');
});

test('радар: медиана площадок против прошлых 7 дней, MAD, подтверждение двумя площадками, мало наблюдений — нет события', () => {
  const day = (p: number, ws?: number) => M({ X: { waxpeer: ws ?? p, csfloat: p, skinport: p, buff163: p } });
  const days = [day(1000), day(1010), day(990), day(1005), day(995), day(1000), day(1002), day(1500)];
  const ev = radar(days, '2026-11-30');
  assert.equal(ev.length, 1); assert.equal(ev[0].changeBp, 5000); assert.equal(ev[0].confirmed, true); assert.equal(ev[0].key, '2026-11-30|X');
  assert.equal(radar([day(1000), day(1000), day(1000), day(1500)], 'd').length, 0, 'мало истории');
  assert.equal(radar([...days.slice(0, 7), day(1100)], 'd').length, 0, '+10% — не событие');
  assert.equal(radar([...days.slice(0, 7), day(50000)], 'd').length, 0, '×50 — ошибка объявления, не рынок');
});

test('машина времени: без заглядывания в будущее, комиссия, сравнение с удержанием', () => {
  const v = [100, 100, 90, 92, 99, 100, 101, 100, 100];
  const s = v.map((x, i) => ({ day: `2026-11-${String(13 + i).padStart(2, '0')}`, value: x }));
  const r = runTimeMachine(s, { dropPct: 5, takePct: 5, holdDays: 10, lookDays: 7, sellFeeBp: 0 })!;
  assert.equal(r.trades[0]!.buyDay, '2026-11-16', 'сигнал 15-го (90), покупка по значению 16-го');
  assert.equal(r.trades[0]!.buyValue, 92); assert.equal(r.trades[0]!.sellDay, '2026-11-18', 'цель +5% достигнута 17-го (99), продажа 18-го');
  const withFee = runTimeMachine(s, { dropPct: 5, takePct: 5, holdDays: 10, lookDays: 7, sellFeeBp: 1500 })!;
  assert.ok(withFee.returnBp < r.returnBp); assert.equal(r.holdBp, 0, 'удержание 100 → 100 без комиссии');
  assert.equal(runTimeMachine(s.slice(0, 5), { dropPct: 5, takePct: 5, holdDays: 10, lookDays: 7, sellFeeBp: 0 }), null, 'меньше 7 точек — нет результата');
  // Будущее не влияет на прошлые решения: обрезанная серия даёт те же первые сделки.
  const cut = runTimeMachine(s.slice(0, 7), { dropPct: 5, takePct: 5, holdDays: 10, lookDays: 7, sellFeeBp: 0 })!;
  assert.deepEqual(cut.trades[0], r.trades[0]);
});

async function api(env: ReturnType<typeof testEnv>, uid: number, path: string, method = 'GET', body?: unknown) {
  const init = await signInitData({ auth_date: String(NOW), query_id: 'Q', user: JSON.stringify({ id: uid }) }, 'TEST_TOKEN');
  const r = await handleAppApi(new Request('https://w/app/api/' + path, { method, headers: { 'X-Init-Data': init }, body: body ? JSON.stringify(body) : undefined }), env, NOW);
  return { status: r.status, body: await r.json() as Record<string, any> };
}

test('приём от сборщика и API: индексы, радар с отключением похожих, обновления, машина времени', async () => {
  const d = migratedDb(); const env = testEnv(d, { INGEST_SECRET: 'ingest_secret_test_123' });
  const hdr = { 'X-Ingest-Secret': 'ingest_secret_test_123' };
  const items = await (await handleIngest(new Request('https://w/ingest/items', { headers: hdr }), env, NOW)).json() as { needV2Market: boolean };
  assert.equal(items.needV2Market, true);
  const indices = Array.from({ length: 10 }, (_, i) => ({ cat: 'cases', day: `2026-11-${String(20 + i).padStart(2, '0')}`, value: 100 - i, n: 27, basket: 27, coverage: 1, incomplete: false }));
  indices.push({ cat: 'moon', day: '2026-11-20', value: 1, n: 1, basket: 1, coverage: 1, incomplete: false } as never);
  const anomalies = [{ day: '2026-11-29', item: 'P90 | Scorched (Well-Worn)', changeBp: 17786, z: 104.8, confirmed: true, markets: 3, priceCents: 728, medCents: 262, obs: 7 }];
  const r = await handleIngest(new Request('https://w/ingest', { method: 'POST', headers: hdr, body: JSON.stringify({ kind: 'v2_market', fetchedAt: NOW, day: '2026-11-30', indices, anomalies }) }), env, NOW);
  assert.equal(r.status, 200);
  const again = await (await handleIngest(new Request('https://w/ingest/items', { headers: hdr }), env, NOW + 60)).json() as { needV2Market: boolean };
  assert.equal(again.needV2Market, false, 'за сегодня уже посчитано');
  const ix = await api(env, 1, 'indices');
  const cases = ix.body.indices.find((x: { cat: string }) => x.cat === 'cases');
  assert.equal(cases.points.length, 10); assert.equal(cases.last.value, 91); assert.equal(cases.change.d7, Math.round(((91 - 98) / 98) * 10000));
  assert.ok(!ix.body.indices.some((x: { cat: string }) => x.cat === 'moon'), 'неизвестная категория отброшена');
  const an = await api(env, 1, 'anomalies?days=7');
  assert.equal(an.body.events.length, 1); assert.equal(an.body.events[0].confirmed, true);
  assert.equal((await api(env, 1, 'anomalies/mute', 'POST', { item: 'P90 | Scorched (Factory New)' })).body.pattern, 'P90 | Scorched');
  assert.equal((await api(env, 1, 'anomalies?days=7')).body.events.length, 0, 'похожие (тот же скин) скрыты');
  assert.equal((await api(env, 2, 'anomalies?days=7')).body.events.length, 1, 'у другого человека видно');
  d.db.exec(`INSERT INTO news (gid, title, url, snippet, published_at, source, importance) VALUES ('v1', 'Counter-Strike 2 Update', 'https://store.steampowered.com/news/app/730/view/1', NULL, ${Date.parse('2026-11-24T10:00:00Z') / 1000}, 'valve', 50)`);
  const im = await api(env, 1, 'market-impact');
  const u = im.body.updates[0];
  assert.equal(u.covered, true); assert.equal(u.impact.find((x: { cat: string }) => x.cat === 'cases').d1, Math.round(((95 - 97) / 97) * 10000), 'день до (23-го) → день после (25-го)');
  assert.equal(u.impact.find((x: { cat: string }) => x.cat === 'knives').d1, null, 'нет данных — null, не 0');
  const bt = await api(env, 1, 'backtests', 'POST', { cat: 'cases', dropPct: 3, takePct: 2, holdDays: 3, fee: 'market' });
  assert.equal(bt.status, 200); assert.equal(bt.body.result.points, 10); assert.ok(bt.body.result.holdBp < 0);
  assert.equal((await api(env, 1, 'backtests', 'POST', { cat: 'gloves' })).body.result, null, 'нет истории — нет результата');
  void ADMIN;
});
