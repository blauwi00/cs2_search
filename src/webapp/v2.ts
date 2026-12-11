// API Ценолова 2.0 (этап A): «Накопление на скин» (/goals) и «Аудит сделки» (/deal-audit).
// Только реальные данные бота: цены Steam (market_quotes), цены площадок (site_prices), баланс Steam из настроек, комиссии из recs/fees.
// Каждый запрос — от авторизованного человека (initData проверена выше), чужие записи недоступны.
import { toKop, type FxRate } from '../currency/nbu.ts';
import * as db from '../storage/db.ts';
import { storedOpenPrices, withOpenSteam } from '../core/open-prices.ts';
import { steamEvidence } from '../core/evidence.ts';
import { SITE_PRICE_KIND, SITE_MAX_AGE_SEC } from '../core/sites.ts';
import { getMeta } from '../core/channel.ts';
import { parseMarketHashName } from '../core/normalization.ts';
import { catalogHas } from '../catalog.ts';
import { steamBalanceFor } from '../core/steambalance.ts';
import { MARKETS, type Market } from '../core/recs.ts';
import { auditDeal, nameFromUrl, type AuditMarketData } from '../core/dealaudit.ts';
import { findChains, type ChainDeal, type Funds } from '../core/chains.ts';
import { optimizeRow, optimizeTotals } from '../core/optimize.ts';
import { replay, equityCurve, paperSellNet, PAPER_MAX_AGE_SEC, PAPER_START_MIN_KOP, PAPER_START_MAX_KOP, type PaperEvent } from '../core/paper.ts';
import { runTimeMachine, type IndexPt } from '../core/timemachine.ts';
import { CAT_RU } from '../core/v2data.ts';
import { newsRuLines, type NewsItem } from '../core/insights.ts';
import { publicStats, ALIAS_RE } from '../core/community.ts';
import { goalProgress, goalQuote, GOALS_LIMIT, DEPOSIT_MAX_KOP, type GoalWallet } from '../core/goals.ts';

export interface V2Ctx {
  d: D1Database; tid: number; now: number; method: string; path: string; seg: string[]; body: Record<string, unknown>;
  walletCur: () => Promise<{ per: number; code: string }>;
  json: (v: unknown, status?: number) => Response; bad: (e: string, status?: number) => Response;
  imagesFor: (d: D1Database, names: string[]) => Promise<Map<string, string>>;
  /** Проверенные идеи «купить → продать» из последнего сканирования (те же, что во вкладке «Идеи»). */
  deals: () => Promise<{ fetchedAt: number | null; list: ChainDeal[] }>;
  query?: string;
}

const SITE_NAMES: Record<string, string> = { skinport: 'Skinport', csgomarket: 'Market.CSGO', waxpeer: 'Waxpeer', lisskins: 'LIS-SKINS', csfloat: 'CSFloat', buff163: 'Buff163', youpin898: 'YouPin', c5game: 'C5GAME' };
export const AUDIT_SAVE_PER_DAY = 30;

/** Цены одного предмета: Steam (объявление, медиана) и самое дешёвое объявление на каждой площадке (свежее 48 ч). */
export async function itemMarket(d: D1Database, itemId: number, name: string, usd: FxRate | null, now: number): Promise<AuditMarketData> {
  const [quoted, ext] = await Promise.all([db.quotesForItems(d, [itemId]), storedOpenPrices(d, name, now)]);
  const ev = steamEvidence(withOpenSteam(quoted.get(itemId) ?? [], itemId, ext.steam, usd), null, usd, now);
  const sites: AuditMarketData['sites'] = {};
  const sp = await d.prepare('SELECT json, updated_at FROM site_prices WHERE name = ?').bind(name).first<{ json: string; updated_at: number }>();
  if (sp && usd) {
    let srcAt: Record<string, number> = {}, c: Record<string, unknown> = {};
    try { srcAt = JSON.parse((await getMeta(d, 'site_src_at')) ?? '{}'); } catch { srcAt = {}; }
    try { c = JSON.parse(sp.json); } catch { c = {}; }
    for (const [k, v] of Object.entries(c)) {
      const at = Math.min(srcAt[k] ?? sp.updated_at, sp.updated_at);
      if (typeof v !== 'number' || SITE_PRICE_KIND[k] === 'reference' || now - at > SITE_MAX_AGE_SEC) continue;
      const kop = toKop(v, 'USD', usd);
      if (kop) sites[k] = { kop, at };
    }
  }
  if (usd) for (const [market, x] of Object.entries(ext)) {
    if (market === 'steam' || !x || x.at <= (sites[market]?.at ?? 0)) continue;
    const kop = toKop(x.cents, 'USD', usd);
    if (kop) sites[market] = { kop, at: x.at };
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
  // ---------- Цепочки перепродаж ----------
  if (path === 'routes' && method === 'POST') {
    const budget = kopIn(body.budgetKop);
    if (!budget || budget <= 0 || budget > 10_000_000_000) return bad('Впиши сумму, которой готов рискнуть');
    const funds: Funds = body.funds === 'cash' ? 'cash' : 'steam';
    const maxSteps = Math.max(1, Math.min(3, Number(body.maxSteps) || 1));
    const horizon = Math.max(7, Math.min(30, Number(body.horizonDays) || 7));
    const { fetchedAt, list } = await c.deals();
    const chains = findChains(list, budget, funds, maxSteps, horizon);
    const imgs = await c.imagesFor(d, [...new Set(chains.flatMap((x) => x.steps.map((s) => s.deal.name)))]);
    return json({ ok: true, fetchedAt, stale: !fetchedAt || now - fetchedAt > 2 * 3600, considered: list.length, chains: chains.map((ch) => ({ ...ch, steps: ch.steps.map((s) => ({ ...s, img: imgs.get(s.deal.name) ?? null, buyName: MARKETS[s.deal.buyAt as Market]?.name ?? s.deal.buyAt, sellName: MARKETS[s.deal.sellAt as Market]?.name ?? s.deal.sellAt })) })) });
  }
  if (path === 'routes/save' && method === 'POST') {
    const n = (await d.prepare('SELECT COUNT(*) AS n FROM saved_routes WHERE telegram_id = ? AND created_at >= ?').bind(tid, now - 86400).first<{ n: number }>())?.n ?? 0;
    if (n >= 20) return bad('Слишком много сохранений за сутки');
    const raw = JSON.stringify(body.chain ?? null);
    if (raw.length > 8000 || raw === 'null') return bad('bad_route');
    await d.prepare('INSERT INTO saved_routes (telegram_id, json, created_at) VALUES (?, ?, ?)').bind(tid, raw, now).run();
    return json({ ok: true });
  }
  if (path === 'routes/saved' && method === 'GET') {
    const r = (await d.prepare('SELECT id, json, created_at AS at FROM saved_routes WHERE telegram_id = ? ORDER BY created_at DESC LIMIT 20').bind(tid).all<{ id: number; json: string; at: number }>()).results;
    return json({ ok: true, routes: r.map((x) => ({ id: x.id, at: x.at, chain: JSON.parse(x.json) })) });
  }
  // ---------- Оптимизатор инвентаря ----------
  if (path === 'inventory-optimize' && method === 'GET') {
    const inv = (await d.prepare(`SELECT v.item_id AS id, i.market_hash_name AS name, SUM(v.qty) AS qty, MAX(v.marketable) AS marketable
      FROM steam_inventory v JOIN items i ON i.id = v.item_id WHERE v.telegram_id = ? GROUP BY v.item_id, v.marketable ORDER BY i.market_hash_name LIMIT 300`).bind(tid).all<{ id: number; name: string; qty: number; marketable: number }>()).results;
    const usd = (await db.loadLatestFx(d)).get('USD') ?? null;
    const wallet = await c.walletCur();
    const rows = [];
    for (let i = 0; i < inv.length; i += 40) {
      const part = inv.slice(i, i + 40);
      const q = await db.quotesForItems(d, [...new Set(part.map((x) => x.id))]);
      const sp = (await d.prepare(`SELECT name, json, updated_at FROM site_prices WHERE name IN (${part.map(() => '?').join(',')})`).bind(...part.map((x) => x.name)).all<{ name: string; json: string; updated_at: number }>()).results;
      for (const x of part) {
        const ev = steamEvidence(q.get(x.id) ?? [], null, usd, now);
        const sites: Record<string, number> = {};
        const row = sp.find((r) => r.name === x.name);
        if (row && usd && now - row.updated_at <= SITE_MAX_AGE_SEC) { try { for (const [k, v] of Object.entries(JSON.parse(row.json) as Record<string, unknown>)) { if (typeof v === 'number' && SITE_PRICE_KIND[k] !== 'reference') { const kk = toKop(v, 'USD', usd); if (kk) sites[k] = kk; } } } catch { /* пропуск */ } }
        rows.push(optimizeRow({ name: x.name, qty: x.qty, marketable: !!x.marketable, steamListing: ev.listing?.kop ?? null, steamVolume: ev.median24h?.volume ?? null, sites, uniquePriced: parseMarketHashName(x.name).uniquePriced }, wallet));
      }
    }
    const imgs = await c.imagesFor(d, rows.map((r) => r.name));
    const linked = !!(await d.prepare('SELECT steam_id FROM users WHERE telegram_id = ? AND (steam_id IS NOT NULL OR steam_vanity IS NOT NULL)').bind(tid).first());
    return json({ ok: true, linked, totals: optimizeTotals(rows), rows: rows.map((r) => ({ ...r, img: imgs.get(r.name) ?? null, cashName: r.cash ? MARKETS[r.cash.market].name : null })) });
  }
  // ---------- Симулятор ----------
  const paperAcc = () => d.prepare('SELECT id, start_kop, created_at FROM paper_accounts WHERE telegram_id = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1').bind(tid).first<{ id: number; start_kop: number; created_at: number }>();
  const paperEvents = async (acc: number) => (await d.prepare(`SELECT e.kind, i.market_hash_name AS item, e.market, e.qty, e.price_kop AS priceKop, e.fee_kop AS feeKop, e.created_at AS at, e.quote_at AS quoteAt
    FROM paper_events e JOIN items i ON i.id = e.item_id WHERE e.account_id = ? ORDER BY e.created_at, e.id LIMIT 500`).bind(acc).all<PaperEvent & { quoteAt: number }>()).results;
  if (path === 'paper' && method === 'GET') {
    const acc = await paperAcc();
    if (!acc) return json({ ok: true, account: null });
    const ev = await paperEvents(acc.id);
    const r = replay(acc.start_kop, ev);
    const usd = (await db.loadLatestFx(d)).get('USD') ?? null;
    const wallet = await c.walletCur();
    // Оценка позиций — по тем же правилам продажи (−1% к объявлению и комиссия), если есть свежая цена; иначе по цене покупки.
    const positions = [];
    for (const p of r.positions.slice(0, 30)) {
      const it = await d.prepare('SELECT id FROM items WHERE market_hash_name = ?').bind(p.item).first<{ id: number }>();
      const m = it ? await itemMarket(d, it.id, p.item, usd, now) : null;
      const pt = m ? (p.market === 'steam' ? m.steamListing : m.sites[p.market] ?? null) : null;
      const sell = pt && now - pt.at <= PAPER_MAX_AGE_SEC ? paperSellNet(pt.kop, p.market, wallet) : null;
      positions.push({ ...p, markKop: sell ? sell.netKop * p.qty : null, markAt: pt?.at ?? null });
    }
    const markTotal = positions.reduce((a, p) => a + (p.markKop ?? p.costKop), 0);
    const imgs = await c.imagesFor(d, positions.map((p) => p.item));
    return json({ ok: true, account: { id: acc.id, startKop: acc.start_kop, createdAt: acc.created_at, cashKop: r.cashKop, realizedKop: r.realizedKop, trades: r.trades, equityKop: r.cashKop + markTotal },
      positions: positions.map((p) => ({ ...p, img: imgs.get(p.item) ?? null, marketName: MARKETS[p.market].name })), curve: equityCurve(acc.start_kop, ev), events: ev.slice(-30).reverse() });
  }
  if (path === 'paper/start' && method === 'POST') {
    const start = kopIn(body.startKop);
    if (!start || start < PAPER_START_MIN_KOP || start > PAPER_START_MAX_KOP) return bad('Стартовый баланс — от 100 ₴ до 1 000 000 ₴');
    await d.batch([
      d.prepare('UPDATE paper_accounts SET closed_at = ? WHERE telegram_id = ? AND closed_at IS NULL').bind(now, tid),
      d.prepare('INSERT INTO paper_accounts (telegram_id, start_kop, created_at) VALUES (?, ?, ?)').bind(tid, start, now),
    ]);
    return json({ ok: true });
  }
  if (path === 'paper/trade' && method === 'POST') {
    const acc = await paperAcc();
    if (!acc) return bad('Сначала открой виртуальный счёт');
    const side = body.side === 'sell' ? 'sell' : body.side === 'buy' ? 'buy' : null;
    const market = MARKET_KEYS.includes(body.market as Market) ? body.market as Market : null;
    const qty = Number.isSafeInteger(body.qty) && (body.qty as number) >= 1 && (body.qty as number) <= 100 ? body.qty as number : null;
    const key = typeof body.key === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.key) ? body.key : null;
    if (!side || !market || !qty || !key) return bad('Проверь сделку: сторона, площадка, количество');
    const repeated = await d.prepare('SELECT id FROM paper_events WHERE telegram_id = ? AND idem_key = ?').bind(tid, key).first();
    if (repeated) return json({ ok: true, repeated: true });
    const day = (await d.prepare('SELECT COUNT(*) AS n FROM paper_events WHERE telegram_id = ? AND created_at >= ?').bind(tid, now - 86400).first<{ n: number }>())?.n ?? 0;
    if (day >= 100) return bad('Не больше 100 виртуальных сделок в сутки');
    const it = await resolveItem(d, typeof body.name === 'string' ? body.name : '', now);
    if (typeof it === 'string') return bad(it);
    const usd = (await db.loadLatestFx(d)).get('USD') ?? null;
    const m = await itemMarket(d, it.id, it.name, usd, now);
    const pt = market === 'steam' ? m.steamListing : m.sites[market] ?? null;
    if (!pt || now - pt.at > PAPER_MAX_AGE_SEC) return bad(`Нет свежей цены на ${MARKETS[market].name} — виртуальную сделку не проводим`);
    const ev = await paperEvents(acc.id);
    const st = replay(acc.start_kop, ev);
    let price: number, fee: number;
    if (side === 'buy') {
      price = pt.kop; fee = 0;
      if (price * qty > st.cashKop) return bad('Не хватает виртуальных денег');
    } else {
      const have = st.positions.find((p) => p.item === it.name && p.market === market);
      if (!have || have.qty < qty) return bad('В симуляции нет столько этого предмета на этой площадке');
      const s = paperSellNet(pt.kop, market, await c.walletCur());
      if (!s) return bad('Цена слишком мала для продажи');
      price = s.priceKop; fee = s.feeKop * qty;
    }
    await d.prepare(`INSERT OR IGNORE INTO paper_events (account_id, telegram_id, kind, item_id, market, qty, price_kop, fee_kop, quote_kop, quote_at, idem_key, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(acc.id, tid, side, it.id, market, qty, price, fee, pt.kop, pt.at, key, now).run();
    // Цена предмета нужна и дальше (оценка позиции) — тихое наблюдение, как у целей.
    if (side === 'buy') await d.prepare(`INSERT OR IGNORE INTO watchlist (telegram_id, item_id, active, priority, created_at, source) VALUES (?, ?, 1, 1, ?, 'goal')`).bind(tid, it.id, now).run();
    return json({ ok: true, priceKop: price, feeKop: fee, quoteAt: pt.at });
  }
  // ---------- Индексы рынка ----------
  const indexSeries = async (cat: string) => (await d.prepare('SELECT day, value_milli AS v, n, basket, coverage_bp AS cov, incomplete FROM index_points WHERE cat = ? ORDER BY day').bind(cat).all<{ day: string; v: number; n: number; basket: number; cov: number; incomplete: number }>()).results;
  if (path === 'indices' && method === 'GET') {
    const out = [];
    for (const cat of Object.keys(CAT_RU)) {
      const s = await indexSeries(cat);
      const last = s[s.length - 1] ?? null;
      const ago = (days: number) => (last ? s.filter((x) => Date.parse(x.day) <= Date.parse(last.day) - days * 86400000).pop() ?? null : null);
      const ch = (p: { v: number } | null) => (last && p ? Math.round(((last.v - p.v) / p.v) * 10000) : null);
      out.push({ cat, name: CAT_RU[cat], points: s.map((x) => ({ day: x.day, v: x.v / 1000, incomplete: !!x.incomplete })), last: last ? { day: last.day, value: last.v / 1000, n: last.n, basket: last.basket, coverageBp: last.cov, incomplete: !!last.incomplete } : null,
        change: { d7: ch(ago(7)), d30: ch(ago(30)), d90: ch(ago(90)) } });
    }
    return json({ ok: true, base: '2026-11-13', method: 'Фиксированная корзина на 13.11.2026: все предметы категории с ценой CSFloat от $1 в этот день. Один источник (CSFloat, самое дешёвое объявление). Значение = 100 × геометрическое среднее отношений сегодняшней цены к базовой. Состав не меняется задним числом. Покрытие меньше 70% — точка помечается неполной.', indices: out, collections: null });
  }
  // ---------- Радар аномалий ----------
  if (path === 'anomalies' && method === 'GET') {
    const days = Math.max(1, Math.min(14, Number(url(c).searchParams.get('days')) || 7));
    const since = new Date((now - days * 86400) * 1000).toISOString().slice(0, 10);
    const mutes = new Set((await d.prepare('SELECT pattern FROM anomaly_mutes WHERE telegram_id = ?').bind(tid).all<{ pattern: string }>()).results.map((x) => x.pattern));
    const rows = (await d.prepare('SELECT * FROM anomaly_events WHERE day >= ? ORDER BY day DESC, ABS(change_bp) DESC LIMIT 200').bind(since).all<{ key: string; day: string; item: string; kind: string; change_bp: number; z_milli: number | null; confirmed: number; markets: number; price_cents: number | null; med_cents: number | null; obs: number | null }>()).results
      .filter((r) => !mutes.has(baseName(r.item)));
    const usd = (await db.loadLatestFx(d)).get('USD') ?? null;
    const imgs = await c.imagesFor(d, rows.slice(0, 80).map((r) => r.item));
    return json({ ok: true, lastDay: (await getMeta(d, 'v2_market_day')) ?? null, muted: mutes.size, events: rows.slice(0, 80).map((r) => ({ key: r.key, day: r.day, item: r.item, kind: r.kind, changeBp: r.change_bp, z: r.z_milli == null ? null : r.z_milli / 1000, confirmed: !!r.confirmed, markets: r.markets, obs: r.obs,
      priceKop: r.price_cents && usd ? toKop(r.price_cents, 'USD', usd) : null, medKop: r.med_cents && usd ? toKop(r.med_cents, 'USD', usd) : null, img: imgs.get(r.item) ?? null })) });
  }
  if (path === 'anomalies/mute' && method === 'POST') {
    const item = typeof body.item === 'string' ? baseName(body.item.slice(0, 200)) : '';
    if (item.length < 3) return bad('bad_item');
    const n = (await d.prepare('SELECT COUNT(*) AS n FROM anomaly_mutes WHERE telegram_id = ?').bind(tid).first<{ n: number }>())?.n ?? 0;
    if (n >= 200) return bad('Слишком много отключённых');
    if (body.undo === true) await d.prepare('DELETE FROM anomaly_mutes WHERE telegram_id = ? AND pattern = ?').bind(tid, item).run();
    else await d.prepare('INSERT OR IGNORE INTO anomaly_mutes (telegram_id, pattern, created_at) VALUES (?, ?, ?)').bind(tid, item, now).run();
    return json({ ok: true, pattern: item });
  }
  // ---------- Влияние обновлений CS2 ----------
  if (path === 'market-impact' && method === 'GET') {
    const news = (await d.prepare(`SELECT gid, title, title_ru, url, published_at, importance, summary_ru FROM news WHERE source = 'valve' AND published_at >= ? ORDER BY published_at DESC LIMIT 20`).bind(now - 90 * 86400)
      .all<{ gid: string; title: string; title_ru: string | null; url: string; published_at: number; importance: number | null; summary_ru: string | null }>()).results;
    const series: Record<string, { day: string; v: number }[]> = {};
    for (const cat of Object.keys(CAT_RU)) series[cat] = (await indexSeries(cat)).map((x) => ({ day: x.day, v: x.v }));
    const at = (cat: string, dayStr: string) => series[cat]!.find((x) => x.day === dayStr) ?? null;
    const dstr = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
    return json({ ok: true, updates: news.map((n) => {
      const before = dstr(n.published_at - 86400), d1 = dstr(n.published_at + 86400), d7 = dstr(n.published_at + 7 * 86400);
      const impact = Object.keys(CAT_RU).map((cat) => {
        const b = at(cat, before), a1 = at(cat, d1), a7 = at(cat, d7);
        return { cat, name: CAT_RU[cat], d1: b && a1 ? Math.round(((a1.v - b.v) / b.v) * 10000) : null, d7: b && a7 ? Math.round(((a7.v - b.v) / b.v) * 10000) : null };
      });
      const lines = (newsRuLines({ ...n, snippet: null, source: 'valve' } as unknown as NewsItem) ?? []).slice(0, 6).map((x) => x.replace(/<[^>]+>/g, ''));
      return { id: n.gid, title: n.title_ru || n.title, original: n.title, url: n.url, at: n.published_at, importance: n.importance, lines, impact, covered: impact.some((x) => x.d1 != null) };
    }) });
  }
  // ---------- Машина времени ----------
  if (path === 'backtests' && method === 'POST') {
    const cat = typeof body.cat === 'string' && body.cat in CAT_RU ? body.cat : null;
    if (!cat) return bad('Выбери категорию');
    const p = { dropPct: clamp(body.dropPct, 1, 50, 5), takePct: clamp(body.takePct, 1, 100, 5), holdDays: clamp(body.holdDays, 1, 60, 7), lookDays: clamp(body.lookDays, 3, 30, 7), sellFeeBp: body.fee === 'steam' ? 1500 : body.fee === 'none' ? 0 : 500 };
    const pts: IndexPt[] = (await indexSeries(cat)).filter((x) => !x.incomplete).map((x) => ({ day: x.day, value: x.v / 1000 }));
    const r = runTimeMachine(pts, p);
    if (!r) return json({ ok: true, result: null, points: pts.length, need: 7 });
    return json({ ok: true, cat, name: CAT_RU[cat], params: p, result: r });
  }
  // ---------- Сообщество (публичные виртуальные портфели) ----------
  const accOf = (t: number) => d.prepare('SELECT id, start_kop, created_at FROM paper_accounts WHERE telegram_id = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1').bind(t).first<{ id: number; start_kop: number; created_at: number }>();
  const evOf = async (acc: number) => (await d.prepare(`SELECT e.kind, i.market_hash_name AS item, e.market, e.qty, e.price_kop AS priceKop, e.fee_kop AS feeKop, e.created_at AS at FROM paper_events e JOIN items i ON i.id = e.item_id WHERE e.account_id = ? ORDER BY e.created_at, e.id LIMIT 500`).bind(acc).all<PaperEvent>()).results;
  if (path === 'community' && method === 'GET') {
    const me = await d.prepare('SELECT alias, is_public FROM public_profiles WHERE telegram_id = ?').bind(tid).first<{ alias: string; is_public: number }>();
    const prof = (await d.prepare(`SELECT p.telegram_id AS t, p.alias FROM public_profiles p WHERE p.is_public = 1
      AND (SELECT COUNT(*) FROM profile_reports r WHERE r.target = p.telegram_id) < 5 ORDER BY p.updated_at DESC LIMIT 100`).all<{ t: number; alias: string }>()).results;
    const follows = new Set((await d.prepare('SELECT target FROM follows WHERE follower = ?').bind(tid).all<{ target: number }>()).results.map((x) => x.target));
    const list = [];
    for (const p of prof) {
      const acc = await accOf(p.t); if (!acc) continue;
      const st = publicStats(acc.start_kop, acc.created_at, await evOf(acc.id), now);
      list.push({ alias: p.alias, mine: p.t === tid, followed: follows.has(p.t), ...st });
    }
    list.sort((a, b) => Number(b.ranked) - Number(a.ranked) || b.returnBp - a.returnBp);
    return json({ ok: true, me: me ? { alias: me.alias, public: !!me.is_public } : null, profiles: list.slice(0, 50) });
  }
  if (seg[0] === 'community' && seg[1] === 'p' && seg[2] && method === 'GET') {
    const p = await d.prepare('SELECT telegram_id AS t, alias FROM public_profiles WHERE alias = ? AND is_public = 1').bind(decodeURIComponent(seg[2]).slice(0, 40)).first<{ t: number; alias: string }>();
    if (!p) return bad('not_found', 404);
    const acc = await accOf(p.t); if (!acc) return bad('not_found', 404);
    const ev = await evOf(acc.id);
    const r = replay(acc.start_kop, ev);
    const followed = !!(await d.prepare('SELECT 1 FROM follows WHERE follower = ? AND target = ?').bind(tid, p.t).first());
    // Только виртуальные позиции и журнал (названия предметов и проценты), без сумм счёта и личных данных.
    return json({ ok: true, alias: p.alias, mine: p.t === tid, followed, stats: publicStats(acc.start_kop, acc.created_at, ev, now),
      positions: r.positions.map((x) => ({ item: x.item, qty: x.qty, market: x.market })), journal: ev.slice(-20).reverse().map((e) => ({ kind: e.kind, item: e.item, qty: e.qty, market: e.market, at: e.at })) });
  }
  if (path === 'community/profile' && method === 'POST') {
    const alias = typeof body.alias === 'string' ? body.alias.trim() : '';
    const pub = body.public === true;
    const cur = await d.prepare('SELECT alias FROM public_profiles WHERE telegram_id = ?').bind(tid).first<{ alias: string }>();
    if (!cur && !ALIAS_RE.test(alias)) return bad('Псевдоним: 3–20 букв, цифр или «_»');
    if (pub && !(await accOf(tid))) return bad('Сначала открой виртуальный счёт в симуляторе: публикуется только он');
    try {
      if (!cur) await d.prepare('INSERT INTO public_profiles (telegram_id, alias, is_public, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind(tid, alias, pub ? 1 : 0, now, now).run();
      else await d.prepare('UPDATE public_profiles SET is_public = ?, updated_at = ?' + (alias && ALIAS_RE.test(alias) ? ', alias = ?' : '') + ' WHERE telegram_id = ?').bind(...(alias && ALIAS_RE.test(alias) ? [pub ? 1 : 0, now, alias, tid] : [pub ? 1 : 0, now, tid])).run();
    } catch { return bad('Этот псевдоним занят'); }
    return json({ ok: true, public: pub });
  }
  if (path === 'community/follow' && method === 'POST') {
    const p = await d.prepare('SELECT telegram_id AS t FROM public_profiles WHERE alias = ? AND is_public = 1').bind(typeof body.alias === 'string' ? body.alias : '').first<{ t: number }>();
    if (!p || p.t === tid) return bad('not_found', 404);
    const n = (await d.prepare('SELECT COUNT(*) AS n FROM follows WHERE follower = ?').bind(tid).first<{ n: number }>())?.n ?? 0;
    if (body.on === false) await d.prepare('DELETE FROM follows WHERE follower = ? AND target = ?').bind(tid, p.t).run();
    else { if (n >= 100) return bad('Не больше 100 подписок'); await d.prepare('INSERT OR IGNORE INTO follows (follower, target, created_at) VALUES (?, ?, ?)').bind(tid, p.t, now).run(); }
    return json({ ok: true, on: body.on !== false });
  }
  if (path === 'community/report' && method === 'POST') {
    const p = await d.prepare('SELECT telegram_id AS t FROM public_profiles WHERE alias = ?').bind(typeof body.alias === 'string' ? body.alias : '').first<{ t: number }>();
    if (!p || p.t === tid) return bad('not_found', 404);
    const reason = typeof body.reason === 'string' ? body.reason.replace(/[<>\u0000-\u001f]/g, '').slice(0, 200) : '';
    const dup = await d.prepare('SELECT 1 FROM profile_reports WHERE reporter = ? AND target = ?').bind(tid, p.t).first();
    if (!dup) await d.prepare('INSERT INTO profile_reports (reporter, target, reason, created_at) VALUES (?, ?, ?, ?)').bind(tid, p.t, reason || 'без причины', now).run();
    return json({ ok: true });
  }
  return null;
}
const clamp = (v: unknown, lo: number, hi: number, def: number): number => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
const baseName = (n: string): string => n.replace(/\s\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/, '').replace(/^StatTrak™ |^Souvenir /, '').trim();
const url = (c: V2Ctx): URL => new URL('https://x/?' + (c.query ?? ''));
