// Ценолов 2.0, этап B: цепочки, симулятор, оптимизатор инвентаря.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migratedDb, testEnv } from './helpers.ts';
import * as db from '../src/storage/db.ts';
import { signInitData } from '../src/webapp/auth.ts';
import { handleAppApi } from '../src/webapp/api.ts';
import { catalogLines } from '../src/catalog.ts';
import { findChains, canBuy, type ChainDeal } from '../src/core/chains.ts';
import { replay, paperSellNet, equityCurve, type PaperEvent } from '../src/core/paper.ts';
import { optimizeRow, optimizeTotals } from '../src/core/optimize.ts';
import { steamNetKop } from '../src/core/fees.ts';

const NOW = Date.parse('2026-11-30T12:00:00Z') / 1000;
const D = (name: string, buyAt: string, sellAt: string, pay: number, get: number): ChainDeal => ({ name, buyAt, sellAt, payKop: pay, getKop: get, profitKop: get - pay, wallet: sellAt === 'steam' ? 'steam_wallet' : 'cash' });

test('цепочки: кошельки не смешиваются, деньги не используются дважды, будущие шаги условные', () => {
  assert.equal(canBuy('steam', 'skinport'), false, 'баланс Steam на площадку не вывести');
  assert.equal(canBuy('cash', 'steam'), true, 'наличные можно завести в Steam');
  const deals = [D('A', 'skinport', 'steam', 1000, 1300), D('B', 'steam', 'waxpeer', 1200, 1250), D('C', 'skinport', 'csgomarket', 900, 950), D('Big', 'skinport', 'steam', 5000, 9000)];
  const one = findChains(deals, 1000, 'steam', 3, 7);
  assert.ok(one.every((c) => c.steps.length === 1), 'горизонт 7 дней — один шаг');
  assert.ok(one.every((c) => c.steps[0]!.deal.buyAt === 'steam'), 'с баланса Steam — только покупки в Steam');
  assert.equal(one.length, 0, 'B стоит 1200 — на 1000 не хватает');
  const cash = findChains(deals, 1000, 'cash', 3, 21);
  const best = cash[0]!;
  assert.deepEqual([...best.steps.map((s) => s.deal.name)].sort(), ['A', 'B', 'C'], 'три шага: A (наличные → Steam), B (Steam → наличные), C (наличные)');
  assert.deepEqual(best.steps.map((s) => s.conditional), [false, true, true]);
  assert.equal(best.profitKop, 50 + 300 + 50);
  for (const st of best.steps) assert.ok(st.deal.buyAt === 'steam' || st.walletIn === 'cash', 'на площадке — только наличными');
  assert.ok(!cash.some((c) => c.steps.some((s) => s.deal.name === 'Big')), 'дороже бюджета — нет');
  assert.equal(new Set(best.steps.map((s) => s.deal.name)).size, best.steps.length, 'предмет в маршруте один раз');
});

test('симулятор: покупка, продажа с −1% и комиссией, средняя цена, кривая капитала без переоценки прошлого', () => {
  const s = paperSellNet(10000, 'skinport')!;
  assert.deepEqual([s.priceKop, s.feeKop, s.netKop], [9900, 792, 9108]);
  assert.equal(paperSellNet(10000, 'steam')!.netKop, steamNetKop(9900));
  const ev: PaperEvent[] = [
    { kind: 'buy', item: 'X', market: 'skinport', qty: 2, priceKop: 5000, feeKop: 0, at: 1 },
    { kind: 'sell', item: 'X', market: 'skinport', qty: 1, priceKop: 6000, feeKop: 480, at: 2 },
    { kind: 'sell', item: 'X', market: 'skinport', qty: 5, priceKop: 6000, feeKop: 0, at: 3 }, // больше, чем есть — не считается
  ];
  const r = replay(20000, ev);
  assert.equal(r.cashKop, 20000 - 10000 + 5520); assert.equal(r.realizedKop, 520); assert.equal(r.positions[0]!.qty, 1); assert.equal(r.trades, 2);
  assert.deepEqual(equityCurve(20000, ev.slice(0, 2)).map((x) => x.kop), [20000, 20520]);
});

test('оптимизатор: Steam и деньги раздельно, вывод учтён, заблокированное отдельно, итоги не складываются', () => {
  const row = optimizeRow({ name: 'X', qty: 2, marketable: true, steamListing: 10000, steamVolume: 80, sites: { skinport: 8000, csgomarket: 8200, waxpeer: 7000 }, uniquePriced: false });
  assert.equal(row.steamNet, steamNetKop(10000));
  assert.equal(row.cash!.market, 'csgomarket', 'Skinport: 8000 − 8% = 7360; Market.CSGO: 8200 − 5% − вывод 5% = 7400');
  const cm = row.cashAll.find((x) => x.market === 'csgomarket')!; assert.equal(cm.net, 8200 - 410 - 390);
  assert.equal(row.liquidity, 'high');
  const locked = optimizeRow({ name: 'L', qty: 3, marketable: false, steamListing: 5000, steamVolume: null, sites: {}, uniquePriced: false });
  const t = optimizeTotals([row, locked]);
  assert.equal(t.lockedQty, 3); assert.equal(t.steamKop, row.steamNet! * 2); assert.equal(t.cashKop, row.cash!.net * 2);
  const none = optimizeRow({ name: 'N', qty: 1, marketable: true, steamListing: null, steamVolume: null, sites: {}, uniquePriced: false });
  assert.deepEqual([none.steamNet, none.cash, none.liquidity], [null, null, 'unknown']);
});

async function api(env: ReturnType<typeof testEnv>, uid: number, path: string, method = 'GET', body?: unknown) {
  const init = await signInitData({ auth_date: String(NOW), query_id: 'Q', user: JSON.stringify({ id: uid }) }, 'TEST_TOKEN');
  const r = await handleAppApi(new Request('https://w/app/api/' + path, { method, headers: { 'X-Init-Data': init }, body: body ? JSON.stringify(body) : undefined }), env, NOW);
  return { status: r.status, body: await r.json() as Record<string, any> };
}
const NAME = 'AK-47 | Slate (Field-Tested)';

test('API симулятора: открыть счёт, сделка по свежей цене, повтор не задваивает, нельзя продать больше и потратить больше', async () => {
  const d = migratedDb(); const DB = d as unknown as D1Database; const env = testEnv(d);
  await db.storeFx(DB, [{ base: 'USD', rateMicro: 40_000_000, rateDate: '2026-11-30', source: 'nbu' }], NOW);
  await DB.prepare('INSERT INTO catalog_chunks (chunk, names, updated_at) VALUES (0, ?, ?)').bind(catalogLines([NAME]), 1).run();
  assert.equal((await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'buy', qty: 1, key: 'k_00000001' })).status, 400, 'без счёта');
  assert.equal((await api(env, 1, 'paper/start', 'POST', { startKop: 50 })).status, 400);
  assert.equal((await api(env, 1, 'paper/start', 'POST', { startKop: 100000 })).status, 200);
  assert.equal((await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'buy', qty: 1, key: 'k_00000002' })).status, 400, 'нет цены — сделки нет');
  d.db.exec(`INSERT INTO site_prices (name, json, updated_at) VALUES ('${NAME}', '{"skinport":500}', ${NOW})`);
  await db.upsertItem(DB, NAME, NOW);
  const t = await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'buy', qty: 2, key: 'k_00000003' });
  assert.equal(t.status, 200); assert.equal(t.body.priceKop, 20000);
  assert.equal((await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'buy', qty: 2, key: 'k_00000003' })).body.repeated, true);
  assert.equal((await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'buy', qty: 4, key: 'k_00000004' })).status, 400, 'не хватает денег');
  assert.equal((await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'sell', qty: 3, key: 'k_00000005' })).status, 400, 'больше, чем есть');
  const s = await api(env, 1, 'paper/trade', 'POST', { name: NAME, market: 'skinport', side: 'sell', qty: 1, key: 'k_00000006' });
  assert.equal(s.body.priceKop, 19800); assert.equal(s.body.feeKop, 1584);
  const st = await api(env, 1, 'paper');
  assert.equal(st.body.account.cashKop, 100000 - 40000 + 19800 - 1584); assert.equal(st.body.positions[0].qty, 1); assert.equal(st.body.account.trades, 2);
  assert.equal((await api(env, 2, 'paper')).body.account, null, 'чужой счёт не виден');
  assert.equal((d.db.prepare('SELECT COUNT(*) AS n FROM trades').get() as { n: number }).n, 0, 'настоящий журнал не тронут');
});

test('API оптимизатора и цепочек: пустые данные — честно пусто', async () => {
  const d = migratedDb(); const env = testEnv(d);
  const o = await api(env, 1, 'inventory-optimize');
  assert.equal(o.status, 200); assert.equal(o.body.linked, false); assert.deepEqual(o.body.rows, []);
  const r = await api(env, 1, 'routes', 'POST', { budgetKop: 100000, funds: 'cash', maxSteps: 3, horizonDays: 21 });
  assert.equal(r.status, 200); assert.deepEqual(r.body.chains, []); assert.equal(r.body.stale, true);
  assert.equal((await api(env, 1, 'routes', 'POST', { budgetKop: 0 })).status, 400);
});
