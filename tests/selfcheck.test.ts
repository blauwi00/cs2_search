import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selfCheckIssues, dueIssues, CHANNEL_SILENT_SEC } from '../src/core/selfcheck.ts';

const NOW = Date.parse('2026-12-01T12:00:00Z') / 1000;
const ok = { now: NOW, today: '2026-12-01', channel: true, lastPostAt: NOW - 3600, errors: { n: 0, last: null }, marketTo: '2026-12-01', majorFresh: 50 };

test('всё в порядке — сообщений нет', () => assert.deepEqual(selfCheckIssues(ok), []));

test('проблемы: канал молчит, ошибки, рынок не обновлялся, табло без цен', () => {
  const keys = selfCheckIssues({ ...ok, lastPostAt: NOW - CHANNEL_SILENT_SEC - 60, errors: { n: 7, last: 'D1_ERROR: x' }, marketTo: '2026-11-27', majorFresh: 1 }).map((i) => i.key);
  assert.deepEqual(keys, ['channel', 'errors', 'market', 'major']);
  assert.deepEqual(selfCheckIssues({ ...ok, channel: false, lastPostAt: null }), [], 'канал не подключён — не ругаемся');
  assert.deepEqual(selfCheckIssues({ ...ok, today: '2026-12-20', majorFresh: 0 }).map((i) => i.key), ['market'], 'после финала мейджора табло не проверяем');
});

test('повтор по одной проблеме — не чаще раза в сутки', () => {
  const issues = [{ key: 'channel', text: 'x' }, { key: 'errors', text: 'y' }];
  assert.deepEqual(dueIssues(issues, { channel: NOW - 3600 }, NOW).map((i) => i.key), ['errors']);
  assert.deepEqual(dueIssues(issues, { channel: NOW - 25 * 3600 }, NOW).length, 2);
});
