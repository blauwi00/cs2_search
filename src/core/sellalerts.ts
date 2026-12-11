// Цель продажи для Steam-инвентаря: свежий минимальный лот Steam или более свежий снимок OpenSkin.
// Дошла до цели — одно уведомление, цель помечается выполненной.
import * as db from '../storage/db.ts';
import { toKop, type FxRate } from '../currency/nbu.ts';
import { loadUserSettings, nextAllowed } from './audience.ts';
import { TERMS_VERSION } from './terms.ts';
import { formatUah } from '../utils/money.ts';
import { esc, type Keyboard } from '../telegram/api.ts';
import { steamSellerProceeds } from './fees.ts';
import { LIVE_MAX_AGE_SEC } from './evidence.ts';
import type { OpenQuote } from '../api/steam.ts';
import { storedOpenSteam } from './open-prices.ts';

export const MAX_SELL_ALERTS = 50;

type SteamLive = { price_kop: number | null; fetched_at: number };
export type SellQuote = { kop: number; at: number; source: 'steam' | 'openskin' };

export function pickSellQuote(live: SteamLive | null | undefined, open: OpenQuote | undefined, usd: FxRate | null, now: number): SellQuote | null {
  const fresh = (at: number) => Number.isInteger(at) && at <= now && now - at < LIVE_MAX_AGE_SEC;
  const direct: SellQuote | null = live?.price_kop && fresh(live.fetched_at)
    ? { kop: live.price_kop, at: live.fetched_at, source: 'steam' } : null;
  if (open && fresh(open.at) && (!direct || open.at > direct.at)) {
    const kop = toKop(open.cents, 'USD', usd);
    if (kop && kop > 0) return { kop, at: open.at, source: 'openskin' };
  }
  return direct;
}

// Retain the direct-only helper for existing consumers.
export function steamEstKop(live: SteamLive | null | undefined, _sa: { d1: number | null; d7: number | null; updated_at?: number } | null | undefined, _usd: FxRate | null, now: number): number | null {
  return pickSellQuote(live, undefined, null, now)?.kop ?? null;
}

interface Ctx { db: D1Database; now: number }

export async function jobSellAlerts(ctx: Ctx): Promise<{ sent: number }> {
  const d = ctx.db;
  const rows = (await d.prepare(`SELECT a.telegram_id AS tid, a.item_id AS id, a.target_kop AS target, i.market_hash_name AS name,
      q.price_kop AS live_kop, q.fetched_at AS live_at
    FROM sell_alerts a JOIN items i ON i.id = a.item_id
    LEFT JOIN market_quotes q ON q.item_id = a.item_id AND q.source = 'steam' AND q.price_type = 'lowest_listing'
    WHERE a.notified_at IS NULL LIMIT 400`).all<{ tid: number; id: number; target: number; name: string; live_kop: number | null; live_at: number | null }>()).results;
  if (!rows.length) return { sent: 0 };
  const ids = [...new Set(rows.map(r => r.id))];
  const open = new Map<number, OpenQuote>();
  for (let i = 0; i < ids.length; i += 90) {
    for (const [id, quote] of await storedOpenSteam(d, ids.slice(i, i + 90), ctx.now)) open.set(id, quote);
  }
  const usd = open.size ? (await db.loadLatestFx(d)).get('USD') ?? null : null;
  const hit = rows.flatMap(r => {
    const quote = pickSellQuote(r.live_at ? { price_kop: r.live_kop, fetched_at: r.live_at } : null, open.get(r.id), usd, ctx.now);
    return quote && quote.kop >= r.target ? [{ ...r, quote }] : [];
  });
  if (!hit.length) return { sent: 0 };
  const tids = [...new Set(hit.map(r => r.tid))];
  const st = new Map<number, db.Settings>();
  for (let i = 0; i < tids.length; i += 90) {
    for (const [tid, settings] of await loadUserSettings(d, tids.slice(i, i + 90))) st.set(tid, settings);
  }
  const eligible = hit.filter(r => {
    const s = st.get(r.tid);
    return s?.notify_enabled === '1' && s.sig_target === '1' && s.terms_ok === TERMS_VERSION
      && nextAllowed(ctx.now, db.num(s.quiet_start), db.num(s.quiet_end)) < r.quote.at + LIVE_MAX_AGE_SEC;
  }).slice(0, 40);
  if (!eligible.length) return { sent: 0 };
  const origin = (await d.prepare(`SELECT value FROM meta WHERE key = 'public_origin'`).first<{ value: string }>())?.value ?? null;
  const writes: D1PreparedStatement[] = [];
  let sent = 0;
  for (const r of eligible) {
    const s = st.get(r.tid)!;
    const net = steamSellerProceeds(Math.max(3, r.quote.kop))?.sellerReceives ?? null;
    const text = [
      '🎯 <b>Цена дошла до твоей цели</b>', '',
      `<b>${esc(r.name)}</b>`,
      `${r.quote.source === 'openskin' ? 'Снимок цены Steam (OpenSkin)' : 'Последняя цена Steam'} ≈ <b>${formatUah(r.quote.kop)}</b> (цель ${formatUah(r.target)})`,
      net ? `На баланс придёт ≈ ${formatUah(net)} за 1 шт. после 15% Steam` : '',
      '', '<i>Цена может быстро уйти обратно — проверь на странице Steam перед продажей. Поставить новую цель можно в приложении.</i>',
    ].filter((x) => x !== '').join('\n').replace('\n\n<i>', '\n\n<i>');
    const kb: Keyboard = [
      [{ text: '💰 Открыть в Steam', url: `https://steamcommunity.com/market/listings/730/${encodeURIComponent(r.name)}` }],
      ...(origin ? [[{ text: '🎒 Инвентарь в приложении', web_app: { url: `${origin}/app#inv` } }]] : []),
    ];
    writes.push(d.prepare(`INSERT OR IGNORE INTO outbox (telegram_id, kind, ref, signal_id, text, keyboard, edit_msg_id, not_before, created_at)
      SELECT ?, 'sell_target', ?, NULL, ?, ?, NULL, ?, ?
      WHERE EXISTS (SELECT 1 FROM sell_alerts WHERE telegram_id = ? AND item_id = ? AND target_kop = ? AND notified_at IS NULL)`)
      .bind(r.tid, `sell:${r.id}:${r.target}:${r.quote.at + LIVE_MAX_AGE_SEC}:${ctx.now}`, text, JSON.stringify(kb),
        nextAllowed(ctx.now, db.num(s.quiet_start), db.num(s.quiet_end)), ctx.now, r.tid, r.id, r.target));
    writes.push(d.prepare('UPDATE sell_alerts SET notified_at = ? WHERE telegram_id = ? AND item_id = ? AND target_kop = ? AND notified_at IS NULL')
      .bind(ctx.now, r.tid, r.id, r.target));
    sent++;
  }
  for (let i = 0; i < writes.length; i += 90) await d.batch(writes.slice(i, i + 90));
  return { sent };
}
