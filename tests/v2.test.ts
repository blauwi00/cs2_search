// Ценолов 2.0, этап A: аудит сделки и накопление на скин — финансовая математика и API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migratedDb, testEnv } from './helpers.ts';
import * as db from '../src/storage/db.ts';
import { signInitData } from '../src/webapp/auth.ts';
import { handleAppApi } from '../src/webapp/api.ts';
import { catalogLines } from '../src/catalog.ts';
import { auditDeal, netAfterSale, nameFromUrl, liquidityOf, type AuditMarketData } from '../src/core/dealaudit.ts';
import { goalProgress, goalQuote, GOALS_LIMIT } from '../src/core/goals.ts';
import { steamNetKop } from '../src/core/fees.ts';

const NOW = Date.parse('2026-11-30T12:00:00Z') / 1000;
const W = { per: 1 };
const M = (over: Partial<AuditMarketData> = {}): AuditMarketData => ({ steamListing: { kop: 10000, at: NOW - 600 }, steamMedian: { kop: 9800, at: NOW - 600, volume: 120 }, sites: { skinport: { kop: 7000, at: NOW - 3600 }, csgomarket: { kop: 7500, at: NOW - 3600 } }, uniquePriced: false, ...over });

test('комиссии: Steam по своему алгоритму (минимальные суммы), площадки — комиссия продавца и вывод', () => {
  assert.equal(netAfterSale(10000, 'steam', false, W).netKop, steamNetKop(10000, W));
  assert.equal(netAfterSale(3, 'steam', false, W).netKop, 1, 'минимальная цена: продавцу 1 копейка, по 1 копейке комиссий');
  assert.equal(netAfterSale(2, 'steam', false, W).netKop, null, 'ниже минимальной цены выставления — продать нельзя');
  const sp = netAfterSale(10000, 'skinport', false, W);
  assert.deepEqual([sp.feeKop, sp.netKop], [800, 9200]);
  const cm = netAfterSale(10000, 'csgomarket', true, W);
  assert.deepEqual([cm.feeKop, cm.withdrawKop, cm.netKop], [500, 475, 9025], '5% продавцу, потом 5% вывода от остатка');
  assert.equal(netAfterSale(10000, 'lisskins', true, W).netKop, null, 'комиссия вывода неизвестна — итог на карту не считаем');
  assert.equal(netAfterSale(0, 'skinport', false, W).netKop, null);
});

test('аудит: чистый результат, сценарии ±5/10%, сравнение с рынком, ликвидность, предупреждения', () => {
  const r = auditDeal({ name: 'X', buyKop: 7000, buyAt: 'skinport', sellAt: 'steam', sellKop: null, cashOut: false, wallet: W }, M(), NOW);
  assert.equal(r.quality, 'full'); assert.equal(r.sellSource, 'market'); assert.equal(r.sellKop, 10000);
  assert.equal(r.resultKop, steamNetKop(10000, W)! - 7000);
  assert.deepEqual(r.scenarios.map((x) => x.pct), [-10, -5, 0, 5, 10]);
  assert.equal(r.scenarios[2]!.resultKop, r.resultKop);
  assert.ok(r.scenarios[0]!.resultKop! < r.resultKop! && r.scenarios[4]!.resultKop! > r.resultKop!);
  assert.equal(r.market.buyVsMarketBp, 0, 'купил ровно по цене Skinport');
  assert.equal(r.market.liquidity, 'high');
  assert.ok(r.warnings.some((w) => /защита обмена/.test(w)));
  const own = auditDeal({ name: 'X', buyKop: 7700, buyAt: 'skinport', sellAt: 'skinport', sellKop: 9000, cashOut: false, wallet: W }, M(), NOW);
  assert.equal(own.sellSource, 'user'); assert.equal(own.resultKop, 9000 - 720 - 7700); assert.equal(own.market.buyVsMarketBp, 1000, 'на 10% дороже рынка');
  const cash = auditDeal({ name: 'X', buyKop: 7000, buyAt: 'other', sellAt: 'steam', sellKop: null, cashOut: true, wallet: W }, M(), NOW);
  assert.ok(cash.warnings.some((w) => /вывести на карту нельзя/.test(w)));
});

test('аудит без данных: частичный результат без выдуманных чисел', () => {
  const none = auditDeal({ name: 'X', buyKop: 5000, buyAt: 'other', sellAt: 'waxpeer', sellKop: null, cashOut: false, wallet: W }, M({ sites: {} }), NOW);
  assert.equal(none.quality, 'none'); assert.equal(none.resultKop, null); assert.deepEqual(none.scenarios, []);
  assert.ok(none.warnings.some((w) => /Нет цены продажи/.test(w)));
  const stale = auditDeal({ name: 'X', buyKop: 5000, buyAt: 'other', sellAt: 'steam', sellKop: null, cashOut: false, wallet: W }, M({ steamListing: { kop: 10000, at: NOW - 3 * 86400 }, steamMedian: null }), NOW);
  assert.ok(stale.warnings.some((w) => /устарела/.test(w))); assert.equal(stale.market.liquidity, 'unknown');
  const uniq = auditDeal({ name: 'X', buyKop: 5000, buyAt: 'other', sellAt: 'steam', sellKop: null, cashOut: false, wallet: W }, M({ uniquePriced: true }), NOW);
  assert.ok(uniq.warnings.some((w) => /float, паттерн, фаза/.test(w)));
  assert.equal(liquidityOf(4), 'low'); assert.equal(liquidityOf(5), 'mid');
});

test('ссылка: только https и формат лота Steam, без запросов по ссылке', () => {
  assert.equal(nameFromUrl('https://steamcommunity.com/market/listings/730/AK-47%20%7C%20Slate%20(Field-Tested)').name, 'AK-47 | Slate (Field-Tested)');
  assert.ok(nameFromUrl('http://steamcommunity.com/market/listings/730/X').error);
  assert.ok(nameFromUrl('https://evil.example/market/listings/730/X').error);
  assert.ok(nameFromUrl('https://skinport.com/item/ak-47-slate-field-tested').error, 'неподдерживаемый формат — честная ошибка');
  assert.deepEqual(nameFromUrl('AK-47 | Slate'), { name: null, error: null }, 'не ссылка — значит название');
});

test('цель: прогресс = подходящие деньги / цена, движение цены отдельно', () => {
  const p = goalProgress(2500, { kop: 10000, at: NOW, source: 'steam' }, 8000);
  assert.deepEqual([p.pctBp, p.leftKop, p.done, p.priceMoveKop, p.priceMoveBp], [2500, 7500, false, 2000, 2500]);
  assert.equal(goalProgress(12000, { kop: 10000, at: NOW, source: 'steam' }, null).pctBp, 10000);
  assert.equal(goalProgress(null, { kop: 10000, at: NOW, source: 'steam' }, null).pctBp, null, 'баланс неизвестен — процента нет');
  assert.equal(goalProgress(100, null, null).leftKop, null, 'цены нет — остатка нет');
  assert.equal(goalQuote('steam', null, [{ source: 'skinport', kop: 5, at: 1 }]), null, 'Steam-цель — только цена Steam');
  assert.equal(goalQuote('cash', null, [{ source: 'skinport', kop: 900, at: 1 }, { source: 'waxpeer', kop: 800, at: 1 }])!.source, 'waxpeer');
});

async function api(env: ReturnType<typeof testEnv>, uid: number, path: string, method = 'GET', body?: unknown) {
  const init = await signInitData({ auth_date: String(NOW), query_id: 'Q', user: JSON.stringify({ id: uid }) }, 'TEST_TOKEN');
  const r = await handleAppApi(new Request('https://w/app/api/' + path, { method, headers: { 'X-Init-Data': init }, body: body ? JSON.stringify(body) : undefined }), env, NOW);
  return { status: r.status, body: await r.json() as Record<string, any> };
}
const NAME = 'AK-47 | Slate (Field-Tested)';
async function setup() {
  const d = migratedDb(); const D = d as unknown as D1Database; const env = testEnv(d);
  await db.storeFx(D, [{ base: 'USD', rateMicro: 40_000_000, rateDate: '2026-11-30', source: 'nbu' }], NOW);
  await D.prepare('INSERT INTO catalog_chunks (chunk, names, updated_at) VALUES (0, ?, ?)').bind(catalogLines([NAME, 'AWP | Atheris (Field-Tested)']), 1).run();
  return { d, D, env };
}

test('API целей: создание, тихое наблюдение, накопления с идемпотентностью, чужие цели недоступны, лимит', async () => {
  const { d, env } = await setup();
  assert.equal((await api(env, 1, 'goals', 'POST', { name: 'Нет такого', wallet: 'cash' })).status, 400);
  const g = await api(env, 1, 'goals', 'POST', { name: NAME, wallet: 'cash' });
  assert.equal(g.status, 200); const id = g.body.id;
  assert.equal((await api(env, 1, 'goals', 'POST', { name: NAME, wallet: 'cash' })).body.existed, true, 'повторное нажатие — та же цель');
  const w = d.db.prepare("SELECT source FROM watchlist WHERE telegram_id = 1").get() as { source: string };
  assert.equal(w.source, 'goal', 'цена цели собирается тихим наблюдением');
  assert.equal((await api(env, 1, 'watch')).body.items.length, 0, 'в «Слежу» не видно');
  const dep = { amountKop: 50000, key: 'k_12345678' };
  const d1 = await api(env, 1, `goals/${id}/deposit`, 'POST', dep); assert.equal(d1.body.repeated, false, JSON.stringify(d1.body));
  assert.equal((await api(env, 1, `goals/${id}/deposit`, 'POST', dep)).body.repeated, true, 'двойное нажатие не задваивает');
  assert.equal((await api(env, 1, `goals/${id}/deposit`, 'POST', { amountKop: -60000, key: 'k_87654321' })).status, 400, 'нельзя снять больше накопленного');
  assert.equal((await api(env, 2, `goals/${id}/deposit`, 'POST', { amountKop: 1, key: 'k_00000000' })).status, 404, 'чужая цель');
  const item = d.db.prepare('SELECT id FROM items WHERE market_hash_name = ?').get(NAME) as { id: number };
  d.db.exec(`INSERT INTO site_prices (name, json, updated_at) VALUES ('${NAME}', '{"skinport":500,"waxpeer":450}', ${NOW})`);
  const list = await api(env, 1, 'goals');
  const gg = list.body.goals[0];
  assert.equal(gg.saved, 50000); assert.equal(gg.quote.source, 'waxpeer'); assert.equal(gg.quote.kop, 18000, '$4,50 × 40 ₴');
  assert.equal(gg.progress.done, true, '500 ₴ накоплено ≥ 180 ₴');
  assert.equal(gg.baseKop, 18000, 'базовая цена зафиксирована при первом появлении');
  assert.equal((await api(env, 1, 'goals', 'POST', { name: NAME, wallet: 'steam' })).status, 200);
  const steamGoal = (await api(env, 1, 'goals')).body.goals.find((x: { wallet: string }) => x.wallet === 'steam');
  assert.equal(steamGoal.quote, null, 'для Steam-цели цена площадок не подходит');
  d.db.exec(`INSERT INTO market_quotes (item_id, source, price_type, price_minor, currency, price_kop, fetched_at, quality) VALUES (${item.id}, 'steam', 'lowest_listing', 21000, 'UAH', 21000, ${NOW - 60}, 'ok')`);
  assert.equal((await api(env, 1, 'goals')).body.goals.find((x: { wallet: string }) => x.wallet === 'steam').quote.kop, 21000);
  assert.equal((await api(env, 1, `goals/${steamGoal.id}/deposit`, 'POST', { amountKop: 100, key: 'k_abcdefgh' })).status, 400, 'в Steam-цель вручную не пополняют');
  assert.equal((await api(env, 1, `goals/${id}/archive`, 'POST', {})).status, 200);
  assert.equal((d.db.prepare("SELECT COUNT(*) AS n FROM watchlist WHERE telegram_id = 1").get() as { n: number }).n, 1, 'наблюдение остаётся, пока есть другая цель на предмет');
  assert.equal(GOALS_LIMIT, 5);
});

test('API аудита: по ссылке Steam и по названию, сохранение с лимитом, история только своя', async () => {
  const { d, env } = await setup();
  const r = await api(env, 1, 'deal-audit', 'POST', { url: 'https://steamcommunity.com/market/listings/730/AK-47%20%7C%20Slate%20(Field-Tested)', buyKop: 10000, buyAt: 'skinport', sellAt: 'skinport', sellKop: 15000 });
  assert.equal(r.status, 200); assert.equal(r.body.name, NAME); assert.equal(r.body.result.resultKop, 15000 - 1200 - 10000);
  assert.equal((await api(env, 1, 'deal-audit', 'POST', { url: 'https://evil.example/x', buyKop: 1, sellAt: 'steam' })).status, 400);
  assert.equal((await api(env, 1, 'deal-audit', 'POST', { name: NAME, buyKop: 1, sellAt: 'moon' })).status, 400, 'неизвестная площадка');
  assert.equal((await api(env, 1, 'deal-audit', 'POST', { name: NAME, buyKop: -5, sellAt: 'steam' })).status, 400);
  assert.equal((await api(env, 1, 'deal-audit/save', 'POST', { name: NAME, buyKop: 10000, sellAt: 'steam' })).body.saved, true);
  assert.equal((await api(env, 1, 'deal-audit/history')).body.runs.length, 1);
  assert.equal((await api(env, 2, 'deal-audit/history')).body.runs.length, 0, 'чужие аудиты не видны');
  void d;
});
