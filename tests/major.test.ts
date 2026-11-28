import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickBoard, boardMoved, majorPost, shortName, changeBp, MAJOR_FINAL, type MajorRow } from '../src/core/major.ts';

const NOW = Date.parse('2026-11-28T12:00:00Z') / 1000;
const row = (name: string, cents: number, listings = 100, at = NOW - 3600): MajorRow => ({ name, cents, listings, at });
const ROWS = [
  row('Singapore 2026 Mirage Souvenir Package', 120, 5000),
  row('Singapore 2026 Inferno Souvenir Package', 90, 8000),
  row('Sticker | s1mple (Gold) | Singapore 2026', 4500, 60),
  row('Sticker | Team Spirit (Holo) | Singapore 2026', 300, 900),
  row('Sticker | Vitality | Singapore 2026', 12, 40000),
  row('Sticker | Rare (Gold) | Singapore 2026', 9000, 3),          // мало объявлений — не берём
  row('Sticker | Old (Gold) | Singapore 2026', 8000, 500, NOW - 5 * 86400), // устарело — не берём
  row('AK-47 | Redline (Field-Tested)', 1000, 500),                 // не мейджор
];

test('табло: фильтры, группы, короткие имена', () => {
  const r = pickBoard(ROWS, {}, NOW, '2026-11-28')!;
  assert.deepEqual(r.board.packs.map((x) => x.short), ['Inferno Souvenir Package', 'Mirage Souvenir Package']);
  assert.equal(r.board.top[0]!.short, 's1mple (Gold)');
  assert.ok(!r.board.top.some((x) => /Rare|Old/.test(x.name)));
  assert.equal(shortName('Sticker | Vitality | Singapore 2026'), 'Vitality');
});

test('снимок первого дня не перезаписывается, изменение считается к нему', () => {
  const r1 = pickBoard(ROWS, {}, NOW, '2026-11-28')!;
  const rows2 = ROWS.map((x) => (x.name.includes('s1mple') ? { ...x, cents: 5400, at: NOW + 86000 } : { ...x, at: NOW + 86000 }));
  const r2 = pickBoard(rows2, r1.base, NOW + 86400, '2026-11-29')!;
  const s = r2.board.top.find((x) => x.name.includes('s1mple'))!;
  assert.equal(s.baseCents, 4500); assert.equal(s.baseDay, '2026-11-28'); assert.equal(changeBp(s), 2000);
});

test('мало данных — null; после финала табло выходит только при движении цены', () => {
  assert.equal(pickBoard([ROWS[0]!, ROWS[7]!], {}, NOW, '2026-11-28'), null);
  const b = pickBoard(ROWS, {}, NOW, '2026-11-28')!.board;
  const last = Object.fromEntries([...b.packs, ...b.top, ...b.popular].map((x) => [x.name, x.cents]));
  assert.equal(boardMoved(b, last, MAJOR_FINAL), true);
  assert.equal(boardMoved(b, last, '2026-12-20'), false);
  assert.equal(boardMoved(b, { ...last, [b.top[0]!.name]: 4000 }, '2026-12-20'), true);
});

test('текст: без прогнозов, с пометкой «не совет», цена «в ноль»', () => {
  const b = pickBoard(ROWS, {}, NOW, '2026-11-28')!.board;
  const t = majorPost(b, new Map([['USD', { base: 'USD', rateMicro: 41_000_000, rateDate: '2026-11-28', source: 't' }]]) as never, NOW, '2026-11-28');
  assert.ok(t.includes('Табло мейджора') && t.includes('не совет покупать') && t.includes('продавать нужно от'));
  assert.ok(!/выгодно|вырастет|стоит купить/i.test(t));
});
