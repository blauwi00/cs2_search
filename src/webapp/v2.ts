// API Ценолова 2.0 (этап A): «Накопление на скин» (/goals) и «Аудит сделки» (/deal-audit).
// Только реальные данные бота: цены Steam (market_quotes), цены площадок (site_prices), баланс Steam из настроек, комиссии из recs/fees.
// Каждый запрос — от авторизованного человека (initData проверена выше), чужие записи недоступны.
import { toKop, type FxRate } from '../currency/nbu.ts';
import * as db from '../storage/db.ts';
import { steamEvidence } from '../core/evidence.ts';
import { SITE_PRICE_KIND, SITE_MAX_AGE_SEC } from '../core/sites.ts';
import { getMeta } from '../core/channel.ts';
import { parseMarketHashName } from '../core/normalization.ts';
import { catalogHas } from '../catalog.ts';
import { steamBalanceFor } from '../core/steambalance.ts';
import { MARKETS, type Market } from '../core/recs.ts';
import { auditDeal, nameFromUrl, type AuditMarketData } from '../core/dealaudit.ts';
import { goalProgress, goalQuote, GOALS_LIMIT, DEPOSIT_MAX_KOP, type GoalWallet } from '../core/goals.ts';

export interface V2Ctx {
  d: D1Database; tid: number; now: number; method: string; path: string; seg: string[]; body: Record<string, unknown>;
  walletCur: () => Promise<{ per: number; code: string }>;
  json: (v: unknown, status?: number) => Response; bad: (e: string, status?: number) => Response;
  imagesFor: (d: D1Database, names: string[]) => Promise<Map<string, string>>;
}

const SITE_NAMES: Record<string, string> = { skinport: 'Skinport', csgomarket: 'Market.CSGO', waxpeer: 'Waxpeer', lisskins: 'LIS-SKINS', csfloat: 'CSFloat', buff163: 'Buff163', youpin898: 'YouPin', c5game: 'C5GAME' };
export const AUDIT_SAVE_PER_DAY = 30;

/** Цены одного предмета: Steam (объявление, медиана) и самое дешёвое объявление на каждой площадке (свежее 48 ч). */
export async function itemMarket(d: D1Database, itemId: number, name: string, usd: FxRate | null, now: number): Promise<AuditMarketData> {
  const quotes = (await db.quotesForItems(d, [itemId])).get(itemId) ?? [];
  const ev = steamEvidence(quotes, null, usd, now);
  const sites: AuditMarketData['sites'] = {};
  const sp = await d.prepare('SELECT json, updated_at FROM site_prices WHERE name = ?').bind(name).first<{ json: string; updated_at: number }>();
  if (sp && usd) {
    let srcAt: Record<string, number> = {}, c: Record<string, unknown> = {};
    try { srcAt = JSON.parse((await getMeta(d, 'site_src_at')) ?? '{}'); } catch { srcAt = {}; }
    try { c = JSON.parse(sp.json); } catch { c = {}; }
    for (const [k, v] of Object.entries(c)) {
      const at = srcAt[k] ?? sp.updated_at;
      if (typeof v !== 'number' || SITE_PRICE_KIND[k] === 'reference' || now - at > SITE_MAX_AGE_SEC) continue;
      const kop = toKop(v, 'USD', usd);
      if (kop) sites[k] = { kop, at };
    }
  }
  return {
    steamListing: ev.listing, steamMedian: ev.median24h ? { kop: ev.median24h.kop, at: ev.median24h.at, volume: ev.median24h.volume } : null,
    sites, uniquePriced: parseMarketHashName(name).uniquePriced,
  };
}

async function resolveItem(d: D1Database, name: string, now: number): Promise<{ id: number; name: string } | string> {
  const n = name.trim().slice(0, 200);
  if (n.length < 3) return 'Выбери предмет';
  const known = await d.prepare('SELECT id, market_hash_name AS name FROM items WHERE market_hash_name = ?').bind(n).first<{ id: number; name: string }>();
  if (known) return known;
  if (!(await catalogHas(d, n))) return 'Такого предмета нет в каталоге: выбери его из поиска';
  return { id: (await db.upsertItem(d, n, now)).id, name: n };
}
const kopIn = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) ? v : null);
const MARKET_KEYS = Object.keys(MARKETS) as Market[];

export async function handleV2(c: V2Ctx): Promise<Response | null> {
  const { d, tid, now, method, path, seg, body, json, bad } = c;
  // ---------- Накопление на скин ----------
  if (path === 'goals' && method === 'GET') {
    const rows = (await d.prepare(`SELECT g.*, i.market_hash_name AS name, COALESCE((SELECT SUM(amount_kop) FROM goal_deposits p WHERE p.goal_id = g.id), 0) AS saved
      FROM goals g JOIN items i ON i.id = g.item_id WHERE g.telegram_id = ? AND g.archived_at IS NULL ORDER BY g.created_at DESC LIMIT ?`).bind(tid, GOALS_LIMIT)
      .all<{ id: number; item_id: number; name: string; wallet: GoalWallet; base_quote_kop: number | null; base_quote_src: string | null; base_quote_at: number | null; created_at: number; done_at: number | null; saved: number }>()).results;
    const usd = (await db.loadLatestFx(d)).get('USD') ?? null;
    const needSteam = rows.some((r) => r.wallet === 'steam');
    const bal = needSteam ? await steamBalanceFor(d, tid, await db.getSettings(d, tid), now) : null;
    const imgs = await c.imagesFor(d, rows.map((r) => r.name));
    const upd: D1PreparedStatement[] = [];
    const goals = [];
    for (const r of rows) {
      const m = await itemMarket(d, r.item_id, r.name, usd, now);
      const q = goalQuote(r.wallet, m.steamListing, Object.entries(m.sites).flatMap(([k, v]) => (v ? [{ source: k, kop: v.kop, at: v.at }] : [])));
      // Базовая цена ставится один раз — когда цена цели впервые появилась.
      if (q && r.base_quote_kop == null) { upd.push(d.prepare('UPDATE goals SET base_quote_kop = ?, base_quote_src = ?, base_quote_at = ? WHERE id = ? AND base_quote_kop IS NULL').bind(q.kop, q.source, now, r.id)); r.base_quote_kop = q.kop; r.base_quote_at = now; }
      const eligible = r.wallet === 'steam' ? (bal && !bal.mismatch ? Math.max(0, bal.kop) : null) : r.saved;
      const p = goalProgress(eligible, q, r.base_quote_kop);
      if (p.done && !r.done_at) upd.push(d.prepare('UPDATE goals SET done_at = ? WHERE id = ? AND done_at IS NULL').bind(now, r.id));
      goals.push({
        id: r.id, name: r.name, img: imgs.get(r.name) ?? null, wallet: r.wallet, createdAt: r.created_at, doneAt: r.done_at ?? (p.done ? now : null),
        quote: q ? { kop: q.kop, at: q.at, source: q.source, sourceName: q.source === 'steam' ? 'Steam' : SITE_NAMES[q.source] ?? q.source } : null,
        baseKop: r.base_quote_kop, baseAt: r.base_quote_at, saved: r.wallet === 'cash' ? r.saved : null,
        steam: r.wallet === 'steam' ? (bal ? { kop: bal.kop, at: bal.at, stale: bal.stale, mismatch: bal.mismatch } : null) : null,
        progress: p, uniquePriced: m.uniquePriced,
      });
    }
    if (upd.length) await d.batch(upd);
    return json({ ok: true, goals, limit: GOALS_LIMIT });
  }
  if (path === 'goals' && method === 'POST') {
    const wallet = body.wallet === 'steam' || body.wallet === 'cash' ? body.wallet : null;
    if (!wallet) return bad('Выбери, на какие деньги копишь: баланс Steam или внешние деньги');
    const n = (await d.prepare('SELECT COUNT(*) AS n FROM goals WHERE telegram_id = ? AND archived_at IS NULL').bind(tid).first<{ n: number }>())?.n ?? 0;
    if (n >= GOALS_LIMIT) return bad(`Не больше ${GOALS_LIMIT} целей одновременно`);
    const it = await resolveItem(d, typeof body.name === 'string' ? body.name : '', now);
    if (typeof it === 'string') return bad(it);
    const dup = await d.prepare('SELECT id FROM goals WHERE telegram_id = ? AND item_id = ? AND wallet = ? AND archived_at IS NULL').bind(tid, it.id, wallet).first<{ id: number }>();
    if (dup) return json({ ok: true, id: dup.id, existed: true });
    const g = await d.prepare('INSERT INTO goals (telegram_id, item_id, wallet, created_at) VALUES (?, ?, ?, ?) RETURNING id').bind(tid, it.id, wallet, now).first<{ id: number }>();
    // Цена цели нужна регулярно: тихое наблюдение (в «Слежу» не показывается, уведомлений нет).
    await d.prepare(`INSERT OR IGNORE INTO watchlist (telegram_id, item_id, active, priority, created_at, source) VALUES (?, ?, 1, 1, ?, 'goal')`).bind(tid, it.id, now).run();
    return json({ ok: true, id: g?.id ?? null });
  }
  if (seg[0] === 'goals' && /^\d+$/.test(seg[1] ?? '') && method === 'POST') {
    const g = await d.prepare('SELECT id, item_id, wallet FROM goals WHERE id = ? AND telegram_id = ? AND archived_at IS NULL').bind(Number(seg[1]), tid).first<{ id: number; item_id: number; wallet: GoalWallet }>();
    if (!g) return bad('not_found', 404);
    if (seg[2] === 'deposit') {
      if (g.wallet !== 'cash') return bad('Для цели в Steam считается баланс Steam: обнови его в «Ещё → Баланс Steam»');
      const amount = kopIn(body.amountKop), key = typeof body.key === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.key) ? body.key : null;
      if (!amount || Math.abs(amount) > DEPOSIT_MAX_KOP) return bad('Впиши сумму');
      if (!key) return bad('bad_key');
      if (amount < 0) {
        const saved = (await d.prepare('SELECT COALESCE(SUM(amount_kop), 0) AS s FROM goal_deposits WHERE goal_id = ?').bind(g.id).first<{ s: number }>())?.s ?? 0;
        if (saved + amount < 0) return bad('Нельзя снять больше, чем накоплено');
      }
      const note = typeof body.note === 'string' ? body.note.replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 80) : null;
      const r = await d.prepare('INSERT OR IGNORE INTO goal_deposits (goal_id, telegram_id, amount_kop, note, idem_key, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(g.id, tid, amount, note || null, key, now).run();
      return json({ ok: true, repeated: r.meta.changes === 0 });
    }
    if (seg[2] === 'archive') {
      await d.batch([
        d.prepare('UPDATE goals SET archived_at = ? WHERE id = ?').bind(now, g.id),
        // Тихое наблюдение убираем, если других активных целей на этот предмет нет (ручное наблюдение не трогаем).
        d.prepare(`DELETE FROM watchlist WHERE telegram_id = ? AND item_id = ? AND source = 'goal'
          AND NOT EXISTS (SELECT 1 FROM goals WHERE telegram_id = ? AND item_id = ? AND archived_at IS NULL)`).bind(tid, g.item_id, tid, g.item_id),
      ]);
      return json({ ok: true });
    }
    return bad('not_found', 404);
  }
  if (seg[0] === 'goals' && /^\d+$/.test(seg[1] ?? '') && seg[2] === 'deposits' && method === 'GET') {
    const g = await d.prepare('SELECT id FROM goals WHERE id = ? AND telegram_id = ?').bind(Number(seg[1]), tid).first<{ id: number }>();
    if (!g) return bad('not_found', 404);
    const r = (await d.prepare('SELECT amount_kop AS kop, note, created_at AS at FROM goal_deposits WHERE goal_id = ? ORDER BY created_at DESC, id DESC LIMIT 50').bind(g.id).all()).results;
    return json({ ok: true, deposits: r });
  }
  // ---------- Аудит сделки ----------
  if ((path === 'deal-audit' || path === 'deal-audit/save') && method === 'POST') {
    let name = typeof body.name === 'string' ? body.name : '';
    if (typeof body.url === 'string' && body.url.trim()) {
      const u = nameFromUrl(body.url.slice(0, 500));
      if (!u.name) return bad(u.error ?? 'Не похоже на ссылку');
      name = u.name;
    }
    const it = await resolveItem(d, name, now);
    if (typeof it === 'string') return bad(it);
    const buyKop = kopIn(body.buyKop);
    if (buyKop == null || buyKop < 0 || buyKop > 10_000_000_000) return bad('Впиши цену покупки');
    const sellAt = MARKET_KEYS.includes(body.sellAt as Market) ? body.sellAt as Market : null;
    if (!sellAt) return bad('Выбери, где продаёшь');
    const buyAt = typeof body.buyAt === 'string' && /^[a-z0-9]{2,16}$/.test(body.buyAt) ? body.buyAt : 'other';
    const sellKopRaw = kopIn(body.sellKop);
    const sellKop = sellKopRaw != null && sellKopRaw > 0 ? sellKopRaw : null;
    const usd = (await db.loadLatestFx(d)).get('USD') ?? null;
    const m = await itemMarket(d, it.id, it.name, usd, now);
    const wallet = await c.walletCur();
    const input = { name: it.name, buyKop, buyAt, sellAt, sellKop, cashOut: body.cashOut === true, wallet: { per: wallet.per } };
    const res = auditDeal(input, m, now);
    const img = (await c.imagesFor(d, [it.name])).get(it.name) ?? null;
    if (path === 'deal-audit/save') {
      const n = (await d.prepare('SELECT COUNT(*) AS n FROM audit_runs WHERE telegram_id = ? AND created_at >= ?').bind(tid, now - 86400).first<{ n: number }>())?.n ?? 0;
      if (n >= AUDIT_SAVE_PER_DAY) return bad('Слишком много сохранений за сутки');
      await d.prepare('INSERT INTO audit_runs (telegram_id, item_id, input_json, result_json, version, created_at) VALUES (?, ?, ?, ?, 1, ?)').bind(tid, it.id, JSON.stringify(input), JSON.stringify(res), now).run();
    }
    return json({ ok: true, itemId: it.id, name: it.name, img, input, result: res, saved: path === 'deal-audit/save', now });
  }
  if (path === 'deal-audit/history' && method === 'GET') {
    const r = (await d.prepare(`SELECT a.id, a.input_json AS input, a.result_json AS result, a.created_at AS at FROM audit_runs a WHERE a.telegram_id = ? ORDER BY a.created_at DESC LIMIT 20`).bind(tid).all<{ id: number; input: string; result: string; at: number }>()).results;
    return json({ ok: true, runs: r.map((x) => ({ id: x.id, at: x.at, input: JSON.parse(x.input), result: JSON.parse(x.result) })) });
  }
  return null;
}
