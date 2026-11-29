import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMarketWeek, bigMoves, marketPost, marketDue, dayAlertCats, dayAlertKeys, marketDayPost } from '../src/core/marketweek.ts';
// @ts-expect-error — модуль сборщика на JS
import { computeMarketWeek, category } from '../.github/scripts/marketweek.mjs';

const NOW = Date.parse('2026-11-29T10:00:00Z') / 1000;
const W = {
  from: '2026-11-22', to: '2026-11-29',
  cats: {
    all: { d: -1.8, by: { waxpeer: -4.5, csfloat: -1.8, buff163: 0.1 }, n: 90000, down: 2, up: 1 },
    cases: { d: -8.3, by: { waxpeer: -8.3, csfloat: -6.4, buff163: -6.6 }, n: 130, down: 3, up: 0 },
    knives: { d: -3.5, by: { waxpeer: -4.9, csfloat: -3.5, buff163: -1.2 }, n: 14000, down: 3, up: 0 },
    knives_cheap: { d: -3.6, by: {}, n: 1, down: 0, up: 0 }, knives_exp: { d: 0, by: {}, n: 1, down: 0, up: 0 },
    gloves: { d: -4.2, by: { waxpeer: -4.2, csfloat: -5.4, buff163: -2.4 }, n: 2000, down: 3, up: 0 },
  },
  cheap: [{ name: '★ Navaja Knife | Safari Mesh (Field-Tested)', now: 3000, was: 3598, market: 'csfloat' }],
};

test('разбор: проверка полей, мусор отбрасывается', () => {
  const w = parseMarketWeek({ ...W, cats: { ...W.cats, bad: { d: 'x' } }, cheap: [...W.cheap, { name: 1 }] } as never)!;
  assert.equal(w.cheap.length, 1); assert.ok(!('bad' in w.cats));
  assert.equal(parseMarketWeek({ from: '2026-11-29', to: '2026-11-22', cats: W.cats } as never), null);
});

test('заметное движение: от 4% и площадки согласны', () => {
  assert.deepEqual(bigMoves(W as never), ['cases', 'gloves']);
});

test('пост: цифры в первой строке, без советов', () => {
  const t = marketPost(W as never, NOW);
  assert.match(t.split('\n')[0]!, /Рынок CS2 за неделю: кейсы −8,3%, перчатки −4,2%/);
  assert.ok(t.includes('Navaja Knife | Safari Mesh (Field-Tested) — <b>$30,00</b> (неделю назад $35,98, CSFloat)'));
  assert.ok(t.includes('не совет') && !/стоит купить|выгодно/i.test(t));
});

test('когда выходить: свежо + движение и не чаще раза в 2 дня; воскресенье — всегда', () => {
  assert.equal(marketDue(W as never, '2026-11-29', false, 0, NOW), true);
  assert.equal(marketDue(W as never, '2026-11-29', false, NOW - 3600, NOW), false);
  assert.equal(marketDue(W as never, '2026-12-05', true, 0, NOW), false, 'данные старше 2 суток');
  const calm = { ...W, cats: { all: W.cats.all, knives: W.cats.knives } };
  assert.equal(marketDue(calm as never, '2026-11-29', false, 0, NOW), false);
  assert.equal(marketDue(calm as never, '2026-11-29', true, 0, NOW), true);
});

test('сборщик: медианы по категориям, выбросы не влияют', () => {
  const A = new Map(), B = new Map();
  for (let i = 0; i < 30; i++) {
    A.set(`★ Karambit | X${i} (Field-Tested)`, { waxpeer: 10000, csfloat: 10000, buff163: 10000 });
    B.set(`★ Karambit | X${i} (Field-Tested)`, { waxpeer: 9000, csfloat: 9200, buff163: 9500 });
  }
  A.set('★ Karambit | Y (Field-Tested)', { waxpeer: 100000 }); B.set('★ Karambit | Y (Field-Tested)', { waxpeer: 100 }); // ошибка объявления
  const w = computeMarketWeek(A, B, '2026-11-22', '2026-11-29');
  assert.equal(w.cats.knives.d, -8);
  assert.equal(category('Fracture Case'), 'cases');
  assert.equal(category('★ Sport Gloves | Vice (Field-Tested)'), 'gloves');
});

test('срочно за сутки: от 3%, данные не старше 2 часов, по категории в одну сторону не чаще раза в сутки', () => {
  const D = { ...W, from: '2026-11-28', cats: { ...W.cats, knives: { d: -3.4, by: { waxpeer: -4, csfloat: -3.4, buff163: -2.9 }, n: 14000, down: 3, up: 0 } } };
  assert.deepEqual(dayAlertCats(D as never, {}, NOW, NOW - 600), ['cases', 'knives', 'gloves']);
  assert.deepEqual(dayAlertCats(D as never, {}, NOW, NOW - 3 * 3600), [], 'старые данные — молчим');
  assert.deepEqual(dayAlertCats(D as never, { 'knives:down': NOW - 3600, 'cases:down': NOW - 3600 }, NOW, NOW - 600), ['gloves']);
  assert.deepEqual(dayAlertCats(D as never, { 'knives:up': NOW - 3600 }, NOW, NOW - 600), ['cases', 'knives', 'gloves'], 'другое направление — новость');
  assert.deepEqual(dayAlertKeys(D as never, ['knives']), ['knives:down']);
  const t = marketDayPost(D as never, ['knives'], NOW);
  assert.match(t.split('\n')[0]!, /Сегодня дешевеют ножи −3,4% за сутки/);
  assert.ok(t.includes('Ножи по площадкам: Waxpeer −4%, CSFloat −3,4%, Buff163 −2,9%') && t.includes('вчера $35,98') && t.includes('не совет'));
});
