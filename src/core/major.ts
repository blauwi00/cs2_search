// «Табло мейджора» (рубрика канала в 13:00 по Варшаве): живые цены Steam на наклейки и сувенирные наборы мейджора.
// PGL Major Singapore 2026 идёт 24.11–13.12.2026; капсул нет — наклейки продаются поштучно, поэтому берём всё с «Singapore 2026» в названии.
// Цена — самое дешёвое объявление Steam (steam_live, домашний сборщик), не сделка. Изменение — к цене первого дня, когда предмет попал в табло.
// После финала табло выходит, пока цены двигаются (≥2% хоть у одного предмета к прошлому табло), иначе в 13:00 — обычная рубрика.
import type { Currency } from '../types/market.ts';
import { toKop, type FxRate } from '../currency/nbu.ts';
import { steamBuyerPriceForReceived } from './fees.ts';
import { esc, money, pct } from './postfmt.ts';
import { ruDate } from './postfmt.ts';
import { parseSteamPriceString } from '../utils/money.ts';

export const MAJOR_TAG = 'Singapore 2026';
export const MAJOR_TITLE = 'Сингапур';
export const MAJOR_FINAL = '2026-12-13';
export const MAJOR_FRESH_SEC = 4 * 86400;   // steam_live обновляет неизменную цену раз в 3 дня — старше 4 суток считаем устаревшей
export const MAJOR_MIN_LISTINGS = 20;       // реже — цена случайна
export const MAJOR_MOVE_BP = 200;           // после финала: выходим, только если что-то сдвинулось на 2%+

/** src: 'live' — домашний сборщик (listings = объявлений), 'po' — точечная цена Steam со сборщика GitHub (listings = продаж за сутки). */
export interface MajorRow { name: string; cents: number; listings: number | null; at: number; src?: 'live' | 'po' }
export const MAJOR_MIN_SALES = 3;           // точечная цена: меньше 3 продаж за сутки — цена случайна
export const MAJOR_PO_MAX = 1500;
export type PoMap = Record<string, [number, number | null, number]>; // имя → [центы USD, продаж за сутки, когда]

/** Точечные цены Steam (priceoverview в долларах) от сборщика GitHub: только предметы мейджора. */
export function parseMajorPo(items: unknown, now: number): PoMap {
  const out: PoMap = {};
  for (const r of (Array.isArray(items) ? items : []).slice(0, 20) as Record<string, unknown>[]) {
    const name = typeof r?.name === 'string' && r.name.length <= 160 && r.name.includes(MAJOR_TAG) ? r.name : null;
    const cents = parseSteamPriceString(typeof r?.lowest_price === 'string' ? r.lowest_price : null);
    if (!name || !cents || cents > 100_000_000) continue;
    const v = typeof r.volume === 'string' ? Number(r.volume.replace(/[^\d]/g, '')) : NaN;
    out[name] = [cents, Number.isFinite(v) ? v : null, now];
  }
  return out;
}
export function mergePo(cur: PoMap, fresh: PoMap): PoMap {
  const all = { ...cur, ...fresh };
  return Object.fromEntries(Object.entries(all).sort((a, b) => b[1][2] - a[1][2]).slice(0, MAJOR_PO_MAX));
}
/** Строки для табло: живые цены домашнего сборщика важнее; точечные — если живых по предмету нет. */
export function mergeRows(live: MajorRow[], po: PoMap): MajorRow[] {
  const have = new Set(live.map((r) => r.name));
  return [...live.map((r) => ({ ...r, src: 'live' as const })), ...Object.entries(po).filter(([n]) => !have.has(n)).map(([name, [cents, vol, at]]) => ({ name, cents, listings: vol, at, src: 'po' as const }))];
}
export interface BoardItem { name: string; short: string; cents: number; listings: number; baseCents: number; baseDay: string; sales?: boolean }
export interface Board { packs: BoardItem[]; top: BoardItem[]; popular: BoardItem[] }
export type BaseMap = Record<string, [number, string]>;

export const shortName = (n: string): string =>
  n.replace(/^Sticker \| /, '').replace(` | ${MAJOR_TAG}`, '').replace(`${MAJOR_TAG} `, '').trim();

/** Табло из строк steam_live. Мало данных (меньше трёх предметов) — null: рубрика уступит место обычной. */
export function pickBoard(rows: MajorRow[], base: BaseMap, now: number, day: string): { board: Board; base: BaseMap } | null {
  const ok = rows.filter((r) => r.name.includes(MAJOR_TAG) && r.cents > 0 && (r.listings ?? 0) >= (r.src === 'po' ? MAJOR_MIN_SALES : MAJOR_MIN_LISTINGS) && now - r.at <= MAJOR_FRESH_SEC);
  const packs = ok.filter((r) => /Souvenir Package$/.test(r.name)).sort((a, b) => (b.listings ?? 0) - (a.listings ?? 0)).slice(0, 4);
  const stickers = ok.filter((r) => /^Sticker \| /.test(r.name));
  const top = [...stickers].sort((a, b) => b.cents - a.cents).slice(0, 5);
  const popular = stickers.filter((r) => !top.includes(r)).sort((a, b) => (b.listings ?? 0) - (a.listings ?? 0)).slice(0, 3);
  if (packs.length + top.length < 3) return null;
  const nb: BaseMap = { ...base };
  const item = (r: MajorRow): BoardItem => {
    if (!nb[r.name] && Object.keys(nb).length < 400) nb[r.name] = [r.cents, day];
    if (!nb[r.name]) return { name: r.name, short: shortName(r.name), cents: r.cents, listings: r.listings ?? 0, baseCents: r.cents, baseDay: day, sales: r.src === 'po' };
    const [bc, bd] = nb[r.name]!;
    return { name: r.name, short: shortName(r.name), cents: r.cents, listings: r.listings ?? 0, baseCents: bc, baseDay: bd, sales: r.src === 'po' };
  };
  return { board: { packs: packs.map(item), top: top.map(item), popular: popular.map(item) }, base: nb };
}

const all = (b: Board): BoardItem[] => [...b.packs, ...b.top, ...b.popular];
export const changeBp = (x: BoardItem): number => Math.trunc(((x.cents - x.baseCents) * 10000) / x.baseCents);

/** После финала: есть ли движение к прошлому табло. До финала — всегда да. */
export function boardMoved(b: Board, last: Record<string, number>, day: string): boolean {
  if (day <= MAJOR_FINAL) return true;
  return all(b).some((x) => last[x.name] && Math.abs(((x.cents - last[x.name]!) * 10000) / last[x.name]!) >= MAJOR_MOVE_BP);
}

const dm = (day: string): string => `${day.slice(8, 10)}.${day.slice(5, 7)}`;

export function majorPost(b: Board, fx: Map<Currency, FxRate>, now: number, day: string): string {
  const usd = fx.get('USD') ?? null;
  const k = (c: number) => (usd ? toKop(c, 'USD', usd) : null);
  const line = (x: BoardItem) => {
    const ch = changeBp(x);
    const since = x.baseDay < day ? ` (${pct(ch)} с ${dm(x.baseDay)})` : '';
    return `• ${esc(x.short)} — <b>${money(k(x.cents))}</b>${since} · ${x.sales ? 'продаж за сутки' : 'объявлений'} ${x.listings.toLocaleString('ru-RU')}`;
  };
  const lead = b.top[0] ?? b.packs[0]!;
  const even = steamBuyerPriceForReceived(lead.cents).buyerPays;
  const out = [`🏆 <b>Табло мейджора · ${MAJOR_TITLE}</b> · ${ruDate(now)}`, ''];
  if (b.top[0]) out.push(`<b>Самая дорогая наклейка на рынке: ${esc(b.top[0].short)} — ${money(k(b.top[0].cents))}</b>`, '');
  if (b.packs.length) out.push('<b>Сувенирные наборы</b>', ...b.packs.map(line), '');
  if (b.top.length) out.push('<b>Самые дорогие наклейки</b>', ...b.top.map(line), '');
  if (b.popular.length) out.push('<b>Больше всего на рынке</b>', ...b.popular.map(line), '');
  out.push(
    `Цена — самое дешёвое объявление в Steam сейчас, а не сделка. Купил за ${money(k(lead.cents))} — чтобы вернуть деньги после комиссии Steam, продавать нужно от ${money(k(even))}.`,
    '',
    day <= MAJOR_FINAL ? `<i>Мейджор идёт до ${dm(MAJOR_FINAL)}. Это справочные цифры, не совет покупать.</i>` : '<i>Мейджор закончился, табло выходит, пока цены двигаются. Это справочные цифры, не совет покупать.</i>',
  );
  return out.join('\n');
}

/** Собрать табло дня: строки steam_live с тегом мейджора, снимок начала (meta major_base), прошлое табло (meta major_last). */
export async function composeMajor(d: D1Database, fx: Map<Currency, FxRate>, now: number, day: string, base: BaseMap, last: Record<string, number>, po: PoMap = {}):
  Promise<{ text: string; lead: string; meta: [string, string][] } | null> {
  const rows = (await d.prepare('SELECT name, cents, listings, at FROM steam_live WHERE name LIKE ?').bind(`%${MAJOR_TAG}%`).all<MajorRow>()).results;
  const r = pickBoard(mergeRows(rows, po), base, now, day);
  if (!r || !boardMoved(r.board, last, day)) return null;
  const shown = all(r.board);
  return {
    text: majorPost(r.board, fx, now, day),
    lead: (r.board.top[0] ?? r.board.packs[0]!).name,
    meta: [['major_base', JSON.stringify(r.base)], ['major_last', JSON.stringify(Object.fromEntries(shown.map((x) => [x.name, x.cents])))]],
  };
}
