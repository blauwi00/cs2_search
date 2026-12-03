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
