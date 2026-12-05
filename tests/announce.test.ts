import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announcePending } from '../src/core/pipeline.ts';
import { ANNOUNCEMENTS } from '../src/core/channel.ts';

// 3 декабря 2026, 13:00 по Варшаве (12:00 UTC) — время рубрики.
const noon = Date.parse('2026-12-03T12:00:00Z') / 1000;

test('все объявления вышли — ветка объявлений не перекрывает посты по расписанию', () => {
  assert.equal(announcePending(noon, ANNOUNCEMENTS.map((a) => a.id)), false);
});
test('невыпущенное объявление днём — выходит', () => {
  assert.equal(announcePending(noon, []), true);
});
test('ночью объявления не выходят', () => {
  assert.equal(announcePending(Date.parse('2026-12-03T22:30:00Z') / 1000, []), false);
});

test('рефералки: не чаще одного поста на 20 других', async () => {
  const { refsGapOk, REFS_EVERY } = await import('../src/core/pipeline.ts');
  assert.equal(REFS_EVERY, 20);
  assert.equal(refsGapOk(null), true);   // ещё ни разу не выходил
  assert.equal(refsGapOk(0), false);
  assert.equal(refsGapOk(19), false);
  assert.equal(refsGapOk(20), true);
});
test('рефералки: в посте канала сказано, где взять ссылки, и самих ссылок нет', async () => {
  const { refsChannelPost, REFS_HEAD } = await import('../src/core/refs.ts');
  const t = refsChannelPost({ links: [{ name: 'X', url: 'https://example.com/r', promo: 'P1' }], text: 'Условия', daily: true });
  assert.ok(t.includes(REFS_HEAD) && t.includes('в боте') && !t.includes('example.com') && !t.includes('P1'));
});
