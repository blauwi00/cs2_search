// «Рынок за неделю»: сборщик сравнивает суточный архив цен площадок (сегодня и неделю назад) и присылает медианы по категориям.
// Пост выходит в 11:00 по Варшаве, если какая-то категория сдвинулась на MOVE_PCT% и больше (и площадки согласны по направлению),
// не чаще раза в 2 дня; по воскресеньям — всегда (недельная сводка). Цены — объявления площадок, не сделки.
import { esc } from '../telegram/api.ts';
import { ruDate } from './postfmt.ts';

export const MOVE_PCT = 4;
export const MARKET_COOLDOWN_SEC = 2 * 86400 - 3600;
const CATS = ['cases', 'knives', 'gloves', 'stickers', 'weapons'] as const;
const CAT_RU: Record<string, string> = { cases: 'Кейсы', knives: 'Ножи', gloves: 'Перчатки', stickers: 'Наклейки', weapons: 'Оружие (скины)', all: 'Весь рынок' };
const MKT_RU: Record<string, string> = { waxpeer: 'Waxpeer', csfloat: 'CSFloat', skinport: 'Skinport', buff163: 'Buff163', lisskins: 'LIS-SKINS' };

export interface CatMove { d: number; by: Record<string, number>; n: number; down: number; up: number }
export interface MarketWeek { from: string; to: string; cats: Record<string, CatMove>; cheap: { name: string; now: number; was: number; market: string }[] }

const num = (x: unknown, lo: number, hi: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);
const day = (x: unknown): string | null => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);

/** Проверка того, что прислал сборщик: ничему не доверяем. */
export function parseMarketWeek(b: Record<string, unknown>): MarketWeek | null {
  const from = day(b.from), to = day(b.to);
  if (!from || !to || from >= to) return null;
  const cats: Record<string, CatMove> = {};
  const raw = b.cats && typeof b.cats === 'object' ? b.cats as Record<string, Record<string, unknown>> : {};
  for (const c of ['all', 'knives_cheap', 'knives_exp', ...CATS]) {
    const v = raw[c]; if (!v) continue;
    const d = num(v.d, -90, 500); if (d === null) continue;
    const by: Record<string, number> = {};
    for (const [m, x] of Object.entries((v.by ?? {}) as Record<string, unknown>)) { const p = num(x, -90, 500); if (p !== null && m in MKT_RU) by[m] = p; }
    cats[c] = { d, by, n: num(v.n, 0, 1e7) ?? 0, down: num(v.down, 0, 10) ?? 0, up: num(v.up, 0, 10) ?? 0 };
  }
  const cheap = (Array.isArray(b.cheap) ? b.cheap : []).slice(0, 3).flatMap((x: Record<string, unknown>) => {
    const name = typeof x?.name === 'string' && x.name.length <= 120 ? x.name : null;
    const now = num(x?.now, 1, 1e8), was = num(x?.was, 1, 1e8), market = typeof x?.market === 'string' && x.market in MKT_RU ? x.market : null;
    return name && now && was && market ? [{ name, now, was, market }] : [];
  });
  return Object.keys(cats).length ? { from, to, cats, cheap } : null;
}

/** Есть ли заметное движение: категория сдвинулась на MOVE_PCT% и площадки в основном согласны. */
export function bigMoves(w: MarketWeek, minPct = MOVE_PCT): string[] {
  return CATS.filter((c) => { const m = w.cats[c]; return m && Math.abs(m.d) >= minPct && (m.d < 0 ? m.down : m.up) >= Math.max(2, Object.keys(m.by).length - 1); });
}

const sp = (p: number) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toFixed(1).replace('.', ',').replace(',0', '')}%`;
const usd = (c: number) => `$${(c / 100).toFixed(c >= 10000 ? 0 : 2).replace('.', ',')}`;
const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;

export function marketPost(w: MarketWeek, now: number): string {
  const moves = bigMoves(w);
  const lead = moves.length ? moves.map((c) => `${CAT_RU[c]!.toLowerCase()} ${sp(w.cats[c]!.d)}`).join(', ') : `весь рынок ${sp(w.cats.all?.d ?? 0)}`;
  const fall = moves.length && moves.every((c) => w.cats[c]!.d < 0), rise = moves.length && moves.every((c) => w.cats[c]!.d > 0);
  const out = [`${fall ? '📉' : rise ? '📈' : '📊'} <b>Рынок CS2 за неделю: ${lead}</b> · ${ruDate(now)}`, '',
    `Середина цен (медиана) по тысячам предметов на ${Object.keys(w.cats.all?.by ?? {}).length || 5} площадках, ${dm(w.from)} → ${dm(w.to)}:`];
  for (const c of CATS) { const m = w.cats[c]; if (m) out.push(`• ${CAT_RU[c]}: <b>${sp(m.d)}</b>`); }
  const kc = w.cats.knives_cheap, ke = w.cats.knives_exp;
  if (kc && ke && Math.abs(kc.d - ke.d) >= 2) out.push('', `Ножи до $300: ${sp(kc.d)}, ножи дороже $1000: ${sp(ke.d)} — ${Math.abs(kc.d) > Math.abs(ke.d) ? 'дешёвые двигаются сильнее' : 'дорогие двигаются сильнее'}.`);
  if (w.cheap.length) {
    out.push('', '<b>Самые дешёвые ножи сейчас</b>');
    for (const k of w.cheap) out.push(`• ${esc(k.name.replace(/^★ /, ''))} — <b>${usd(k.now)}</b> (неделю назад ${usd(k.was)}, ${MKT_RU[k.market]})`);
  }
  const all = w.cats.all;
  if (all) out.push('', `По площадкам: ${Object.entries(all.by).map(([m, p]) => `${MKT_RU[m]} ${sp(p)}`).join(', ')}.`);
  out.push('', '<i>Цены объявлений на площадках, а не сделки. Это не совет покупать или продавать.</i>');
  return out.join('\n');
}

/** Пост дня (11:00): свежие данные (не старше 2 суток), заметное движение или воскресенье; не чаще раза в 2 дня (кроме воскресенья). */
export function marketDue(w: MarketWeek | null, todayUtc: string, sunday: boolean, lastPostAt: number, now: number): boolean {
  if (!w) return false;
  const age = (Date.parse(todayUtc) - Date.parse(w.to)) / 86400000;
  if (age > 2) return false;
  if (sunday) return true;
  return bigMoves(w).length > 0 && now - lastPostAt >= MARKET_COOLDOWN_SEC;
}

// ---------- Срочно: сильное движение за сутки ----------
// Сборщик раз в час сравнивает текущие цены площадок со вчерашним снимком архива. Категория сдвинулась на DAY_PCT% и больше
// (площадки согласны) — пост сразу, днём по Варшаве; по одной категории в одну сторону — не чаще раза в сутки.
export const DAY_PCT = 3;
export const DAY_ALERT_REPEAT_SEC = 22 * 3600;

/** Какие категории пора объявить: сильное движение и по этой категории в эту сторону не писали почти сутки. */
export function dayAlertCats(w: MarketWeek | null, sent: Record<string, number>, now: number, at: number): string[] {
  if (!w || now - at > 2 * 3600) return []; // данные не старше двух часов
  return bigMoves(w, DAY_PCT).filter((c) => { const k = `${c}:${w.cats[c]!.d < 0 ? 'down' : 'up'}`; return !(sent[k] && now - sent[k]! < DAY_ALERT_REPEAT_SEC); });
}
export const dayAlertKeys = (w: MarketWeek, cats: string[]): string[] => cats.map((c) => `${c}:${w.cats[c]!.d < 0 ? 'down' : 'up'}`);

export function marketDayPost(w: MarketWeek, cats: string[], now: number): string {
  const fall = cats.every((c) => w.cats[c]!.d < 0);
  const head = cats.map((c) => `${CAT_RU[c]!.toLowerCase()} ${sp(w.cats[c]!.d)}`).join(', ');
  const out = [`🚨 <b>${fall ? 'Сегодня дешевеют' : 'Сегодня дорожают'} ${head} за сутки</b> · ${ruDate(now)}`, '',
    `Середина цен (медиана) по тысячам предметов на площадках, вчерашний снимок ${dm(w.from)} → сейчас:`];
  for (const c of CATS) { const m = w.cats[c]; if (m) out.push(`• ${CAT_RU[c]}: <b>${sp(m.d)}</b>`); }
  for (const c of cats) { const m = w.cats[c]!; out.push('', `${CAT_RU[c]} по площадкам: ${Object.entries(m.by).map(([k, p]) => `${MKT_RU[k]} ${sp(p)}`).join(', ')}.`); }
  if (cats.includes('knives') && w.cheap.length) {
    out.push('', '<b>Самые дешёвые ножи сейчас</b>');
    for (const k of w.cheap) out.push(`• ${esc(k.name.replace(/^★ /, ''))} — <b>${usd(k.now)}</b> (вчера ${usd(k.was)}, ${MKT_RU[k.market]})`);
  }
  out.push('', '<i>Цены объявлений на площадках, а не сделки. Это не совет покупать или продавать.</i>');
  return out.join('\n');
}
