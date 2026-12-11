import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseOpenPrices as open, parseOpenItem } from '../src/api/steam.ts';
const now = Date.parse('2026-12-11T00:19:00Z') / 1000;
const e = (ask: unknown, age: number, currency = 'USD') => ({ ask, currency, updated_at: new Date((now - age) * 1000).toISOString() });
test('OpenSkin reads independently timestamped asks, not median or response dates', () => {
  assert.deepEqual(open({
    steam: { ...e(.13, 14400), median: 1.99, sell_order_count: 600 }, csfloat: e(.091, 1800),
    skinport: { ...e(.12, 400), ask_volume: 20 }, buff: e(.08, 3600), youpin: e(.08, 1800),
    updated_at: new Date(now * 1000).toISOString(),
  }, now), {
    steam: { cents: 13, at: now - 14400, listings: 600 }, skinport: { cents: 12, at: now - 400, listings: 20 },
    csfloat: { cents: 9, at: now - 1800, listings: null }, buff163: { cents: 8, at: now - 3600, listings: null },
    youpin898: { cents: 8, at: now - 1800, listings: null },
  });
});
test('OpenSkin quarantines stale, out-of-stock, crossed currency, future and missing-date quotes', () => {
  assert.deepEqual(open({
    steam: e(.13, 21601), csfloat: e('0.12', 180), skinport: { ...e(.12, 200), ask_volume: 0 },
    buff: e(.67, 200, 'CNY'), youpin: e(.12, -5), updated_at: new Date(now * 1000).toISOString(),
  }, now), {});
  assert.deepEqual(open({ steam: { ask: .13, currency: 'USD' } }, now), {});
});

test('on-demand results must match the full Steam market hash name', () => {
  const prices = { steam: e(.13, 30) };
  assert.deepEqual(parseOpenItem({ item: 'Revolution Case', prices }, 'Dreams & Nightmares Case', now), {});
  assert.equal(parseOpenItem({ item: 'Revolution Case', prices }, 'Revolution Case', now).steam?.cents, 13);
});
