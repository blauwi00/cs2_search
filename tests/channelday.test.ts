// Симуляция суток канала: runCycle каждые 5 минут с 08:00 до 23:00 по Варшаве на разных наборах данных.
// Цель — в обычный день не меньше 5 разных постов, все проходят проверку, между плановыми — не меньше 45 минут,
// а если сборщик молчит — нет постов с ценами и владелец получает предупреждение.
import test from 'node:test';
import assert from 'node:assert/strict';
import { migratedDb, testEnv, mockFetch, json, fixtureJson, ADMIN } from './helpers.ts';
import { setMetaStmt, kindsToday, ANNOUNCEMENTS } from '../src/core/channel.ts';
import { lintPost, type ChPack } from '../src/core/chposts.ts';
import { runCycle } from '../src/core/runner.ts';
import { handleIngest } from '../src/ingest.ts';
import * as db from '../src/storage/db.ts';

const EUR = { base: 'EUR' as const, rateMicro: 45_000_000, rateDate: '2026-12-01', source: 'nbu' };
const USD = { base: 'USD' as const, rateMicro: 40_000_000, rateDate: '2026-12-01', source: 'nbu' };
const SECRET = 'ingest_secret_test_123';
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);

function pack(at: number, day: string): ChPack {
  const st = (n: string, c: number, y: number) => ({ name: `Sticker | ${n} (Gold) | Singapore 2026`, c, n: 4, y, b: null });
  return {
    at, day, yday: null, baseDay: '2026-11-27',
    major: { total: 168, items: [st('xelex', 3731, 3700), st('rain', 3403, 3403), st('device', 3314, 3406), st('ropz', 2715, 2600), { name: 'Singapore 2026 Viewer Pass', c: 1036, n: 4, y: 1117, b: 1200 }] },
    spread: [{ name: 'AK-47 | Redline (Field-Tested)', by: { skinport: 3100, csgomarket: 3000, waxpeer: 2900, csfloat: 2700 }, sp: 14.8 }],
    colls: [0, 1, 2].map((i) => ({ name: `The Test ${i} Collection`, n: 12, k: 12, top: [{ name: `AK-47 | A${i} (Field-Tested)`, c: 9000 }, { name: `AWP | B${i} (Field-Tested)`, c: 5000 }, { name: `M4A4 | C${i} (Field-Tested)`, c: 2000 }], low: { name: `P250 | D${i} (Field-Tested)`, c: 30 }, crate: null })),
  };
}

interface Scenario { name: string; day: string; rich: boolean; quiet: boolean; collector: boolean }

async function simulate(sc: Scenario) {
  const d = migratedDb(); const D = d as unknown as D1Database;
  const env = testEnv(d, { INGEST_SECRET: SECRET });
  const day0 = Date.parse(`${sc.day}T07:00:00Z`) / 1000; // 08:00 по Варшаве (зима, UTC+1)
  await db.storeFx(D, [EUR, USD], day0);
  await D.batch([setMetaStmt(D, 'channel_id', '-1001234'), setMetaStmt(D, 'bot_username', 'cenolow_bot'), setMetaStmt(D, 'announce_done', JSON.stringify(ANNOUNCEMENTS.map((a) => a.id)))]);
  const ins: D1PreparedStatement[] = [];
  if (sc.collector) {
    // Индексы за 10 дней (по вчерашний UTC-день): тихий рынок — почти ровно, обычный — заметнее.
    for (let k = 1; k <= 10; k++) {
      const dd = iso(day0 - k * 86400);
      ['knives', 'gloves', 'cases', 'stickers', 'agents'].forEach((cat, i) => {
        const v = sc.quiet ? 95000 + k * 10 + i : 95000 + k * (i % 2 ? 400 : -300);
        ins.push(D.prepare('INSERT INTO index_points (cat, day, value_milli, n, basket, coverage_bp, incomplete) VALUES (?, ?, ?, 100, 120, 9000, 0)').bind(cat, dd, v));
      });
    }
    ins.push(setMetaStmt(D, 'channel_pack', JSON.stringify(pack(day0 - 3600, iso(day0)))));
    ins.push(setMetaStmt(D, 'market_day', JSON.stringify({ from: iso(day0 - 86400), to: iso(day0), at: day0 + 3600, cheap: [],
      cats: Object.fromEntries(['all', 'knives', 'gloves', 'cases', 'stickers', 'weapons'].map((c) => [c, { d: sc.quiet ? -0.3 : -1.6, by: { waxpeer: -0.3, csfloat: -0.2 }, n: 500, down: 2, up: 0 }])) })));
    if (sc.rich) {
      for (const [i, n] of ['AK-47 | Asiimov (Field-Tested)', '★ Karambit | Fade (Factory New)', 'AWP | Dragon Lore (Field-Tested)', 'Glock-18 | Fade (Factory New)'].entries()) {
        ins.push(D.prepare(`INSERT INTO anomaly_events (key, day, item, kind, change_bp, z_milli, confirmed, markets, price_cents, med_cents, obs, created_at) VALUES (?, ?, ?, 'price', ?, 9000, 1, 3, ?, ?, 7, ?)`)
          .bind(`${iso(day0)}|${n}`, iso(day0), n, i % 2 ? -2400 : 3100, 10000 + i * 1000, 8000, day0));
      }
    }
  }
  if (ins.length) await D.batch(ins);
  if (sc.rich) {
    for (const t of [day0 - 600, day0]) await handleIngest(new Request('https://w/ingest', { method: 'POST', headers: { 'X-Ingest-Secret': SECRET }, body: JSON.stringify({ kind: 'scan', fetchedAt: t, items: [
      { name: 'Revolution Case', offers: { skinport: { p: 10, q: 50 } }, s7: { median: 13, volume: 300 }, s30: { median: 12.5, volume: 1200 } },
    ] }) }), env, t);
  }
  const sent: { method: string; at: number; body: Record<string, any> }[] = [];
  let now = day0;
  let msg = 100;
  const { fetcher } = mockFetch([
    { match: (u) => u.startsWith('https://api.telegram.org/'), respond: (u, init) => {
      const b = JSON.parse(String(init?.body ?? '{}')); if (b.caption !== undefined && b.text === undefined) b.text = b.caption;
      const method = u.split('/').pop()!; sent.push({ method, at: now, body: b });
      if (method === 'getMe') return json({ ok: true, result: { id: 42, username: 'cenolow_bot' } });
      return json({ ok: true, result: { message_id: ++msg } });
    } },
    { match: (u) => u.startsWith('https://bank.gov.ua/'), respond: () => json(fixtureJson('nbu.json')) },
  ]);
  for (; now <= day0 + 15 * 3600; now += 300) await runCycle(env, { now, fetcher });
  const posts = sent.filter((s) => (s.method === 'sendMessage' || s.method === 'sendPhoto') && s.body.chat_id === -1001234);
  const toAdmin = sent.filter((s) => s.method === 'sendMessage' && s.body.chat_id === ADMIN).map((s) => String(s.body.text));
  if (process.env.CHDAY_PRINT) for (const p of posts) console.log(sc.name, new Date((p.at + 3600) * 1000).toISOString().slice(11, 16), p.method, String(p.body.text).split('\n')[0]);
  return { posts, toAdmin, kinds: await kindsToday(D, now - 3600) };
}

const check = (r: Awaited<ReturnType<typeof simulate>>, min: number) => {
  assert.ok(r.posts.length >= min, `постов ${r.posts.length}, нужно ≥ ${min}: ${r.posts.map((p) => String(p.body.text).split('\n')[0]).join(' | ')}`);
  assert.equal(new Set(r.kinds).size, r.kinds.length, 'виды не повторяются');
  for (const p of r.posts) assert.deepEqual(lintPost(String(p.body.text), p.method === 'sendPhoto'), [], String(p.body.text).slice(0, 80));
  const heads = r.posts.map((p) => String(p.body.text).split('\n')[0]);
  assert.equal(new Set(heads).size, heads.length, 'заголовки не повторяются');
  for (let i = 1; i < r.posts.length; i++) assert.ok(r.posts[i]!.at - r.posts[i - 1]!.at >= 45 * 60 - 1, `между постами ≥45 мин: ${heads[i - 1]} → ${heads[i]}`);
  const hour = (t: number) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: '2-digit', hourCycle: 'h23' }).format(new Date(t * 1000)));
  for (const p of r.posts) assert.ok(hour(p.at) >= 9 && hour(p.at) < 23, 'днём');
};

test('сутки канала A: богатый день — 5+ разных постов', async () => {
  const r = await simulate({ name: 'A', day: '2026-12-09', rich: true, quiet: false, collector: true });
  check(r, 5);
  assert.ok(r.kinds.includes('radar') && r.kinds.includes('pulse'), r.kinds.join(','));
});

test('сутки канала B: тихий рынок, идей и аномалий нет, Steam молчит — всё равно 5+ постов', async () => {
  const r = await simulate({ name: 'B', day: '2026-12-10', rich: false, quiet: true, collector: true });
  check(r, 5);
  assert.ok(r.kinds.includes('majorsites'), 'табло мейджора по площадкам вместо Steam: ' + r.kinds.join(','));
});

test('сутки канала C: воскресенье — 6+ постов, есть итоги недели', async () => {
  const r = await simulate({ name: 'C', day: '2026-12-13', rich: false, quiet: true, collector: true });
  check(r, 6);
  assert.ok(r.kinds.includes('weekly'));
});

test('сутки канала E: после мейджора — рубрика «Коллекция дня»', async () => {
  const r = await simulate({ name: 'E', day: '2026-12-17', rich: false, quiet: true, collector: true });
  check(r, 5);
  assert.ok(!r.kinds.includes('majorsites') && r.kinds.includes('collection'), r.kinds.join(','));
});

test('сутки канала D: сборщик молчит — нет постов с ценами, владелец предупреждён', async () => {
  const r = await simulate({ name: 'D', day: '2026-12-10', rich: false, quiet: true, collector: false });
  assert.ok(r.kinds.every((k) => k === 'guide' || k === 'story'), 'только посты без рыночных цен: ' + r.kinds.join(','));
  assert.ok(r.posts.length < 5);
  assert.ok(r.toAdmin.some((t) => /Канал: сегодня вышло \d из 5/.test(t)), r.toAdmin.join('\n---\n').slice(0, 500));
});
