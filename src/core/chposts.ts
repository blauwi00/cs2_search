// Посты канала на данных без Steam (декабрь 2026): «Пульс рынка» (индексы), «Рынок за сутки», «Радар», «Табло мейджора по площадкам»,
// «Одна вещь — разные цены», «Коллекция дня», «Справочник», «Итоги недели». Плюс проверка любого поста перед отправкой (lintPost).
// Все функции чистые: данные приходят готовыми (из D1 и «пакета канала» от сборщика), здесь только отбор и текст.
// Стиль: первая строка — жирный крючок с главной цифрой, до 6 строк данных, вывод одной строкой, сноска курсивом. Без эмодзи.
// Суммы — в долларах (так их публикуют площадки), цены — объявления, а не сделки.
import { esc } from '../telegram/api.ts';
import { steamSellerProceeds, steamBuyerPriceForReceived } from './fees.ts';
import { MARKETS, SITE_WITHDRAW_BP, type Market } from './recs.ts';
import { CAT_RU } from './v2data.ts';

export type Kind = 'pulse' | 'marketday' | 'marketweek' | 'ideas' | 'spread' | 'major' | 'majorsites' | 'tracked' | 'collection'
  | 'radar' | 'trends' | 'knives' | 'story' | 'guide' | 'weekly';
export const KIND_RU: Record<Kind, string> = {
  pulse: 'Пульс рынка (индексы)', marketday: 'Рынок за сутки', marketweek: 'Рынок за неделю', ideas: 'Рекомендации дня', spread: 'Одна вещь — разные цены',
  major: 'Табло мейджора (Steam)', majorsites: 'Табло мейджора (площадки)', tracked: 'Что отслеживают', collection: 'Коллекция дня', radar: 'Радар: резко сдвинулись',
  trends: 'Растут в цене', knives: 'Самые дешёвые ножи', story: 'История CS2', guide: 'Справочник', weekly: 'Итоги недели',
};

export const FOOT = '<i>Цены объявлений на площадках, а не сделки. Не совет покупать или продавать.</i>';
const MKT: Record<string, string> = { skinport: 'Skinport', csgomarket: 'Market.CSGO', waxpeer: 'Waxpeer', lisskins: 'LIS-SKINS', csfloat: 'CSFloat', buff163: 'Buff163', youpin898: 'YouPin', c5game: 'C5' };

/** $12,34; от $100 — без центов; тысячи через пробел. */
export function usd(c: number): string {
  const v = c / 100, s = v >= 100 ? String(Math.round(v)) : v.toFixed(2);
  const [i, f] = s.split('.');
  return `$${i!.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}${f ? ',' + f : ''}`;
}
/** Проценты с одним знаком после запятой: +1,2%, −0,4%, 0%. */
export function sp(p: number): string {
  const r = Math.round(p * 10) / 10;
  if (r === 0) return '0%';
  return `${r > 0 ? '+' : '−'}${Math.abs(r).toFixed(1).replace('.', ',').replace(/,0$/, '')}%`;
}
export const dm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const shortMajor = (n: string) => n.replace(/^Sticker \| /, '').replace(/ \| Singapore 2026$/, '').replace(/^Singapore 2026 /, '');
const dayBefore = (d: string, k: number) => new Date(Date.parse(d) - k * 86400000).toISOString().slice(0, 10);

/** Данные свежие: день данных не раньше вчерашнего (UTC). */
export const freshDay = (d: string | null | undefined, todayUtc: string): boolean => !!d && d >= dayBefore(todayUtc, 1) && d <= todayUtc;

export interface Draft { kind: Kind; text: string; lead: string | null; card: CardFields | null; meta?: [string, string][] }
export interface CardItem { name: string; img?: string | null; sub?: string; pill?: string; upward?: boolean }
export interface CardFields { title: string; subtitle?: string; note?: string; big?: string; bigLabel?: string; layout?: 'board' | 'quote'; items?: CardItem[]; lines?: { k: string; v: string }[]; quote?: string; img?: string | null }

// ---------- Пульс рынка: индексы категорий ----------
export interface IdxRow { cat: string; day: string; value_milli: number; incomplete: number }

export function pulsePost(rows: IdxRow[], todayUtc: string): Draft | null {
  const ok = rows.filter((r) => !r.incomplete && CAT_RU[r.cat]);
  const last = ok.reduce((m, r) => (r.day > m ? r.day : m), '');
  if (!freshDay(last, todayUtc)) return null;
  const at = (cat: string, d: string) => ok.find((r) => r.cat === cat && r.day === d)?.value_milli ?? null;
  const cats = ['knives', 'gloves', 'cases', 'stickers', 'agents'].flatMap((cat) => {
    const v = at(cat, last), v1 = at(cat, dayBefore(last, 1)), v7 = at(cat, dayBefore(last, 7));
    if (!v || !v1) return [];
    return [{ cat, v, d1: (v / v1 - 1) * 100, d7: v7 ? (v / v7 - 1) * 100 : null }];
  });
  if (cats.length < 3) return null;
  const byWeek = cats.every((c) => c.d7 !== null);
  const key = (c: (typeof cats)[number]) => Math.abs(byWeek ? c.d7! : c.d1);
  const lead = [...cats].sort((a, b) => key(b) - key(a));
  const per = byWeek ? 'за неделю' : 'за сутки';
  const head = lead.slice(0, 2).map((c) => `${CAT_RU[c.cat]!.toLowerCase()} ${sp(byWeek ? c.d7! : c.d1)}`).join(', ');
  const calm = cats.every((c) => Math.abs(c.d1) < 1);
  const top1 = [...cats].sort((a, b) => Math.abs(b.d1) - Math.abs(a.d1))[0]!;
  const text = [
    `<b>Пульс рынка: ${head} ${per}</b>`, '',
    ...cats.map((c) => `${CAT_RU[c.cat]}: <b>${(c.v / 1000).toFixed(1).replace('.', ',')}</b> · сутки ${sp(c.d1)}${c.d7 !== null ? ` · неделя ${sp(c.d7)}` : ''}`), '',
    calm ? 'Спокойные сутки: ни одна категория не сдвинулась больше чем на 1%.' : `Сильнее всех за сутки: ${CAT_RU[top1.cat]!.toLowerCase()} ${sp(top1.d1)}.`,
    `<i>Индекс: 100 = цены 13.11, один и тот же набор предметов, цены CSFloat. Данные на ${dm(last)}. Не совет покупать или продавать.</i>`,
  ].join('\n');
  const big = lead[0]!;
  return { kind: 'pulse', text, lead: null, card: { title: 'Пульс рынка', subtitle: `индексы категорий · 100 = 13.11 · данные на ${dm(last)}`, layout: 'board',
    big: sp(byWeek ? big.d7! : big.d1), bigLabel: `${CAT_RU[big.cat]!.toLowerCase()} ${per}`,
    items: cats.map((c) => ({ name: CAT_RU[c.cat]!, sub: `индекс ${(c.v / 1000).toFixed(1).replace('.', ',')}`, pill: sp(byWeek ? c.d7! : c.d1), upward: (byWeek ? c.d7! : c.d1) >= 0 })),
    note: 'CSFloat, фиксированный набор предметов' } };
}

// ---------- Рынок за сутки (спокойный вариант; сильное движение — срочный пост) ----------
export interface DayMove { from: string; to: string; cats: Record<string, { d: number; by: Record<string, number> }> }
const DAY_CATS: [string, string][] = [['knives', 'Ножи'], ['gloves', 'Перчатки'], ['cases', 'Кейсы'], ['stickers', 'Наклейки'], ['weapons', 'Скины оружия']];

export function marketDayDraft(w: DayMove | null, at: number, now: number): Draft | null {
  if (!w || now - at > 6 * 3600) return null;
  const cats = DAY_CATS.filter(([c]) => w.cats[c]).map(([c, ru]) => ({ c, ru, d: w.cats[c]!.d }));
  if (cats.length < 3) return null;
  const all = w.cats.all?.d ?? null;
  const top = [...cats].sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0]!;
  const calm = cats.every((c) => Math.abs(c.d) < 1);
  const text = [
    `<b>Рынок за сутки: ${all !== null ? `в целом ${sp(all)}` : `${top.ru.toLowerCase()} ${sp(top.d)}`}${calm ? ', спокойно' : `, сильнее всех ${top.ru.toLowerCase()} ${sp(top.d)}`}</b>`, '',
    `Середина цен тысяч предметов на площадках, ${dm(w.from)} → сейчас:`,
    ...cats.map((c) => `${c.ru}: <b>${sp(c.d)}</b>`), '',
    calm ? 'Резких движений нет: ни одна категория не сдвинулась больше чем на 1%.' : `Заметнее всего двигаются ${top.ru.toLowerCase()}.`,
    FOOT,
  ].join('\n');
  return { kind: 'marketday', text, lead: null, card: { title: 'Рынок за сутки', subtitle: `середина цен площадок · ${dm(w.from)} → сейчас`, layout: 'board',
    big: sp(all ?? top.d), bigLabel: all !== null ? 'весь рынок' : top.ru.toLowerCase(),
    items: cats.map((c) => ({ name: c.ru, pill: sp(c.d), upward: c.d >= 0 })), note: 'Waxpeer, CSFloat, Skinport, Buff163, LIS-SKINS' } };
}

// ---------- Радар: резко сдвинулись (подтверждено 2+ площадками) ----------
export const RADAR_MIN_CENTS = 500;
export interface AnomRow { day: string; item: string; change_bp: number; confirmed: number; markets: number; price_cents: number | null; med_cents: number | null }

export function radarPost(rows: AnomRow[], todayUtc: string, recent: string[], imgs: Map<string, string>): Draft | null {
  // Копеечные предметы, граффити и брелки скачут от одного объявления — в канал только то, что стоит от $5.
  const ok = rows.filter((r) => r.confirmed && freshDay(r.day, todayUtc) && r.price_cents && r.med_cents && r.med_cents >= RADAR_MIN_CENTS
    && !/^(Sealed Graffiti|Graffiti|Charm|Souvenir Charm|Patch) \|/.test(r.item) && !recent.includes(r.item));
  const seen = new Set<string>(); const top: AnomRow[] = [];
  for (const r of [...ok].sort((a, b) => Math.abs(b.change_bp) - Math.abs(a.change_bp))) {
    if (seen.has(r.item)) continue; seen.add(r.item); top.push(r); if (top.length >= 5) break;
  }
  if (top.length < 3) return null;
  const pc = (r: AnomRow) => r.change_bp / 100;
  const up = top.filter((r) => r.change_bp > 0).length, down = top.length - up;
  const text = [
    `<b>Радар: ${esc(top[0]!.item)} ${sp(pc(top[0]!))} к обычной цене</b>`, '',
    ...top.map((r) => `${r.change_bp > 0 ? '▲' : '▼'} ${esc(r.item)} — <b>${sp(pc(r))}</b> · ${usd(r.price_cents!)} (обычно ${usd(r.med_cents!)})`), '',
    up && down ? `Вверх ${up}, вниз ${down}.` : up ? 'Все резко подорожали.' : 'Все резко подешевели.',
    `<i>Середина цен 3+ площадок против обычной цены прошлой недели; направление подтвердили минимум 2 площадки. Данные на ${dm(top[0]!.day)}. Это необычное движение, а не прогноз и не совет.</i>`,
  ].join('\n');
  return { kind: 'radar', text, lead: top[0]!.item, card: { title: 'Радар', subtitle: `резко сдвинулись · данные на ${dm(top[0]!.day)}`, layout: 'board',
    items: top.map((r) => ({ name: r.item, img: imgs.get(r.item) ?? null, sub: `${usd(r.price_cents!)} · обычно ${usd(r.med_cents!)}`, pill: sp(pc(r)), upward: r.change_bp > 0 })),
    note: 'подтверждено 2+ площадками' }, meta: [['channel_recent_items', JSON.stringify([...top.map((r) => r.item), ...recent].slice(0, 50))]] };
}

// ---------- «Пакет канала» от сборщика ----------
export interface PackMajor { name: string; c: number; n: number; y: number | null; b: number | null }
export interface PackSpread { name: string; by: Record<string, number>; sp: number }
export interface PackColl { name: string; n: number; k: number; top: { name: string; c: number }[]; low: { name: string; c: number }; crate: { name: string; c: number } | null }
export interface ChPack { at: number; day: string; yday: string | null; baseDay: string | null; major: { total: number; items: PackMajor[] }; spread: PackSpread[]; colls: PackColl[] }

const cents = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= 1 && x <= 1e9 ? Math.round(x) : null);
const nm = (x: unknown): string | null => (typeof x === 'string' && x.length > 0 && x.length <= 160 && !/[<>\n\t]/.test(x) ? x : null);
const dd = (x: unknown): string | null => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);

/** Проверка пакета от сборщика: ничему не доверяем, лишнее отбрасываем. */
export function parsePack(b: Record<string, unknown>, at: number): ChPack | null {
  const day = dd(b.day); if (!day) return null;
  const mj = (b.major && typeof b.major === 'object' ? b.major : {}) as Record<string, unknown>;
  const major = (Array.isArray(mj.items) ? mj.items : []).slice(0, 40).flatMap((x: Record<string, unknown>) => {
    const name = nm(x?.name), c = cents(x?.c); return name && c ? [{ name, c, n: Math.min(10, Math.max(0, Math.round(Number(x.n) || 0))), y: cents(x.y), b: cents(x.b) }] : [];
  });
  const spread = (Array.isArray(b.spread) ? b.spread : []).slice(0, 20).flatMap((x: Record<string, unknown>) => {
    const name = nm(x?.name); const by: Record<string, number> = {};
    for (const [m, v] of Object.entries((x?.by ?? {}) as Record<string, unknown>)) { const c = cents(v); if (c && MKT[m]) by[m] = c; }
    return name && Object.keys(by).length >= 3 ? [{ name, by, sp: Number(x.sp) || 0 }] : [];
  });
  const colls = (Array.isArray(b.colls) ? b.colls : []).slice(0, 200).flatMap((x: Record<string, unknown>) => {
    const name = nm(x?.name); const top = (Array.isArray(x?.top) ? x.top : []).slice(0, 3).flatMap((t: Record<string, unknown>) => { const n = nm(t?.name), c = cents(t?.c); return n && c ? [{ name: n, c }] : []; });
    const lo = x?.low as Record<string, unknown> | undefined, low = lo && nm(lo.name) && cents(lo.c) ? { name: nm(lo.name)!, c: cents(lo.c)! } : null;
    const cr = x?.crate as Record<string, unknown> | undefined, crate = cr && nm(cr.name) && cents(cr.c) ? { name: nm(cr.name)!, c: cents(cr.c)! } : null;
    return name && top.length >= 3 && low ? [{ name, n: Math.round(Number(x.n) || 0), k: Math.round(Number(x.k) || 0), top, low, crate }] : [];
  });
  return { at, day, yday: dd(b.yday), baseDay: dd(b.baseDay), major: { total: Math.round(Number(mj.total) || 0), items: major }, spread, colls };
}
export const packFresh = (p: ChPack | null, now: number): boolean => !!p && now - p.at <= 36 * 3600;

// ---------- Табло мейджора по площадкам ----------
export function majorSitesPost(p: ChPack, imgs: Map<string, string>, todayLabel: string): Draft | null {
  const it = p.major.items.filter((x) => x.n >= 3);
  const stickers = it.filter((x) => x.name.startsWith('Sticker | ')).sort((a, b) => b.c - a.c).slice(0, 4);
  const passes = it.filter((x) => /Viewer Pass|Capsule|Souvenir Package/.test(x.name)).sort((a, b) => b.c - a.c).slice(0, 2);
  // Движение за сутки: от 5% до 60% и от $1 — больше почти всегда смена набора площадок, а не рынок.
  const movers = it.filter((x) => x.y && x.c >= 100 && Math.abs(x.c / x.y - 1) >= 0.05 && Math.abs(x.c / x.y - 1) <= 0.6 && !stickers.includes(x) && !passes.includes(x))
    .sort((a, b) => Math.abs(b.c / b.y! - 1) - Math.abs(a.c / a.y! - 1)).slice(0, 2);
  const all = [...stickers, ...passes, ...movers];
  if (stickers.length < 3) return null;
  const big = (r: number) => Math.abs(r - 1) >= 0.01 && Math.abs(r - 1) <= 0.6;
  const ch = (x: PackMajor) => (x.y && big(x.c / x.y) ? ` (за сутки ${sp((x.c / x.y - 1) * 100)})` : x.b && p.baseDay && big(x.c / x.b) ? ` (с ${dm(p.baseDay)} ${sp((x.c / x.b - 1) * 100)})` : '');
  const text = [
    `<b>Мейджор Singapore 2026: ${esc(shortMajor(stickers[0]!.name))} — ${usd(stickers[0]!.c)}</b>`, '',
    '<b>Самые дорогие наклейки</b>',
    ...stickers.map((x) => `${esc(shortMajor(x.name))} — <b>${usd(x.c)}</b>${ch(x)}`),
    ...(passes.length ? ['', ...passes.map((x) => `${esc(shortMajor(x.name))} — <b>${usd(x.c)}</b>${ch(x)}`)] : []),
    ...(movers.length ? ['', '<b>Сильнее всех за сутки</b>', ...movers.map((x) => `${x.c > x.y! ? '▲' : '▼'} ${esc(shortMajor(x.name))} — ${usd(x.c)}, ${sp((x.c / x.y! - 1) * 100)}`)] : []),
    '', `<i>Середина цен минимум 3 площадок (в том числе Buff163, YouPin, C5) на ${todayLabel}, без Steam. Наклеек мейджора с ценами: ${p.major.total}. Не совет покупать или продавать.</i>`,
  ].join('\n');
  return { kind: 'majorsites', text, lead: stickers[0]!.name, card: { title: 'Табло мейджора', subtitle: `Singapore 2026 · середина цен площадок · ${todayLabel}`, layout: 'board',
    items: all.slice(0, 5).map((x) => ({ name: shortMajor(x.name), img: imgs.get(x.name) ?? null, sub: x.y ? `вчера ${usd(x.y)}` : `цена с ${x.n} площадок`, pill: usd(x.c), upward: x.y && big(x.c / x.y) ? x.c > x.y : undefined })),
    note: 'без Steam: площадки, включая Buff163, YouPin, C5' } };
}

// ---------- Одна вещь — разные цены ----------
export function spreadPost(p: ChPack, recent: string[], imgs: Map<string, string>): Draft | null {
  const x = p.spread.find((s) => !recent.includes(s.name));
  if (!x) return null;
  const list = Object.entries(x.by).sort((a, b) => a[1] - b[1]);
  const lo = list[0]!, hi = list[list.length - 1]!;
  const diff = hi[1] - lo[1];
  if (diff < 100) return null;
  const fee = (m: string) => (m in MARKETS ? MARKETS[m as Market].sellFeeBp / 100 : null);
  const text = [
    `<b>${esc(x.name)}: на разных площадках от ${usd(lo[1])} до ${usd(hi[1])}</b>`, '',
    ...list.map(([m, c]) => `${MKT[m]} — <b>${usd(c)}</b>${m === lo[0] ? ' · дешевле всех' : ''}`), '',
    `Разница — ${usd(diff)} (${sp((hi[1] / lo[1] - 1) * 100).replace('+', '')}). Перед покупкой сравни площадки; при перепродаже вычти комиссию продавца${fee(hi[0]) !== null ? ` (на ${MKT[hi[0]]} — ${fee(hi[0])}%)` : ''} и вывод денег.`,
    `<i>Самые дешёвые объявления на ${dm(p.day)}, без комиссий. Не совет покупать или продавать.</i>`,
  ].join('\n');
  return { kind: 'spread', text, lead: x.name, card: { title: 'Одна вещь — разные цены', subtitle: x.name, layout: 'board', img: imgs.get(x.name) ?? null,
    big: usd(diff), bigLabel: 'разница между площадками',
    items: list.map(([m, c]) => ({ name: MKT[m]!, sub: m === lo[0] ? 'дешевле всех' : `+${usd(c - lo[1])}`, pill: usd(c), upward: m === lo[0] ? true : undefined })), note: 'самые дешёвые объявления, без комиссий' },
    meta: [['channel_recent_items', JSON.stringify([x.name, ...recent].slice(0, 50))]] };
}

// ---------- Коллекция дня ----------
export function collectionPost(p: ChPack, idx: number, imgs: Map<string, string>): Draft | null {
  if (!p.colls.length) return null;
  const c = p.colls[((idx % p.colls.length) + p.colls.length) % p.colls.length]!;
  const name = c.name.replace(/^The /, '');
  const text = [
    `<b>Коллекция дня: ${esc(name)}. Дороже всех — ${esc(c.top[0]!.name)}, ${usd(c.top[0]!.c)}</b>`, '',
    `Скинов оружия: ${c.n}${c.k < c.n ? ` (с ценой ${c.k})` : ''}`,
    ...c.top.map((t, i) => `${i + 1}. ${esc(t.name)} — <b>${usd(t.c)}</b>`),
    `Дешевле всех: ${esc(c.low.name)} — ${usd(c.low.c)}`,
    ...(c.crate ? [`Кейс коллекции: ${esc(c.crate.name)} — ${usd(c.crate.c)}`] : []), '',
    `<i>Середина цен минимум 3 площадок на ${dm(p.day)}, износ Field-Tested (или ближайший, если его нет). Не совет покупать или продавать.</i>`,
  ].join('\n');
  return { kind: 'collection', text, lead: c.top[0]!.name, card: { title: 'Коллекция дня', subtitle: name, layout: 'board',
    items: [...c.top, c.low].map((t, i) => ({ name: t.name, img: imgs.get(t.name) ?? null, sub: i < 3 ? `№${i + 1} по цене` : 'дешевле всех', pill: usd(t.c) })),
    note: `скинов: ${c.n} · середина цен площадок` }, meta: [['coll_idx', String(idx + 1)]] };
}

// ---------- Справочник: короткие памятки с цифрами из кода ----------
const PCT = (bp: number) => `${(bp / 100).toString().replace('.', ',')}%`;
export function guideTopics(): { title: string; text: string; quote: string }[] {
  const steam = steamSellerProceeds(10000)?.sellerReceives ?? null;
  const minList = steamBuyerPriceForReceived(1).buyerPays;
  const sites = (['skinport', 'csgomarket', 'waxpeer', 'lisskins'] as Market[]).map((m) => {
    const after = 10000 - MARKETS[m].sellFeeBp; const w = SITE_WITHDRAW_BP[m];
    return `${MARKETS[m].name}: ${usd(after)} на баланс площадки (комиссия ${PCT(MARKETS[m].sellFeeBp)})${w !== undefined ? `, после вывода ≈ ${usd(Math.round(after * (1 - w / 10000)))}` : ', комиссию вывода не знаем'}`;
  });
  return [
    { title: 'Сколько реально получишь, продав скин за $100', quote: `В Steam с продажи за $100 тебе придёт ${steam ? usd(steam) : '≈ $87'} — и только на баланс Steam.`,
      text: [`Steam: ${steam ? usd(steam) : '≈ $87'} на баланс Steam (5% Steam + 10% CS2). Вывести эти деньги из Steam нельзя.`, ...sites, '', 'Поэтому «на другой площадке дороже на 5%» почти никогда не прибыль: комиссия продавца и вывод съедают разницу.'].join('\n') },
    { title: 'Цена объявления — ещё не цена сделки', quote: 'Цена в списке — это то, сколько просит продавец. Купят ли по ней, неизвестно.',
      text: 'Цена в списке площадки — это то, сколько просит самый дешёвый продавец. Купят ли по ней, никто не знает: одно странное объявление может стоять неделями.\n\nПоэтому бот сравнивает цены нескольких площадок и берёт середину, а сделки считает по реальным объявлениям с комиссиями.' },
    { title: 'Баланс Steam нельзя вывести', quote: 'Деньги с продажи на Торговой площадке Steam остаются в кошельке Steam навсегда.',
      text: 'Деньги с продажи на Торговой площадке Steam приходят только в кошелёк Steam. Вывести их на карту нельзя: потратить можно на игры и предметы в Steam.\n\nЕсли нужны настоящие деньги — продают на сторонних площадках, но там своя комиссия и вывод.' },
    { title: '7 дней после покупки в Steam', quote: 'Купленный на Торговой площадке Steam предмет 7 дней нельзя передать или продать на другой площадке.',
      text: 'Предмет, купленный на Торговой площадке Steam, 7 дней нельзя передать другому игроку — значит, и продать на сторонней площадке тоже.\n\nЗа неделю цена может уйти в любую сторону. Поэтому бот проверяет свои рекомендации ровно через 7 дней — когда продажа действительно становится возможной.' },
    { title: `Самая низкая цена в Steam — ${usd(minList)}`, quote: `Дешевле ${usd(minList)} выставить предмет на Торговой площадке Steam нельзя.`,
      text: `Дешевле ${usd(minList)} выставить предмет в Steam нельзя: из этой суммы продавцу придёт $0,01, остальное — комиссии.\n\nПоэтому самые дешёвые наклейки и граффити почти всегда стоят ровно ${usd(minList)}, и «скидка» на них ничего не значит.` },
    { title: 'Как крадут скины через «API-ключ»', quote: 'Если сайт просит твой Steam Web API ключ — это почти всегда кража.',
      text: 'Частая схема: «войди через Steam на нашем сайте» — а на деле поддельная страница забирает доступ или просит Steam Web API ключ. С ключом мошенник подменяет твои обмены, и скины уходят ему.\n\nПроверяй адрес страницы входа (только steamcommunity.com), никому не давай API-ключ и пароль. Ценолов никогда не спрашивает пароль Steam.' },
    { title: '«Продам ключи дешевле Steam» — обман', quote: 'Ключи от кейсов, купленные в магазине CS, нельзя передать или продать.',
      text: 'С 2019 года ключи от кейсов, купленные в магазине CS, нельзя передать другому игроку или продать. Значит, «ключи дешевле, чем в Steam» продать тебе просто невозможно.\n\nТакие предложения — почти всегда способ получить деньги и исчезнуть.' },
    { title: 'Разница цен между площадками — ещё не прибыль', quote: 'Купить дешевле на одной площадке и продать дороже на другой мешают комиссии, вывод и время.',
      text: 'Купить на одной площадке дешевле и продать на другой дороже мешают три вещи: комиссия продавца (5–15%), комиссия вывода денег и время — пока предмет дойдёт и продастся, цена изменится.\n\nБот показывает сделку, только если после всех известных комиссий остаётся заметный плюс.' },
    { title: 'Как читать «Пульс рынка»', quote: 'Индекс 100 — это цены 13 ноября. 95 — подешевело на 5%, 105 — подорожало на 5%.',
      text: 'Индекс категории = 100 в день отсчёта (13.11.2026). Набор предметов не меняется, цены берутся с одной площадки (CSFloat), считается среднее изменение.\n\n95 — в среднем подешевело на 5%, 105 — подорожало на 5%. Это общая картина: отдельный скин может двигаться совсем иначе.' },
    { title: 'Как читать «Радар»', quote: 'Радар — это необычное движение цены, а не сигнал покупать.',
      text: 'Радар сравнивает середину цен нескольких площадок с обычной ценой прошлой недели. В пост попадает предмет, только если скачок большой и минимум 2 площадки показывают его в одну сторону.\n\nЭто необычное движение, а не прогноз: цена может так же быстро вернуться.' },
    { title: 'Как не пропустить, когда скин подешевеет', quote: 'Добавь скин в «Слежу» и задай цену — бот напишет, когда она дойдёт.',
      text: 'В боте можно добавить скин в «Слежу» и указать цену, по которой хочешь купить. Когда цена дойдёт до неё, бот пришлёт сообщение.\n\nБот ничего не покупает сам и не просит пароль Steam — только показывает цены и присылает уведомления.' },
  ];
}
export function guidePost(idx: number): Draft {
  const t = guideTopics(); const g = t[((idx % t.length) + t.length) % t.length]!;
  return { kind: 'guide', text: [`<b>${esc(g.title)}</b>`, '', esc(g.text)].join('\n'), lead: null,
    card: { title: 'Справочник', subtitle: g.title, layout: 'quote', quote: g.quote, note: 'Справочник Ценолова' }, meta: [['guide_idx', String(idx + 1)]] };
}

// ---------- Итоги недели (без удалённых средних Steam) ----------
export interface WeekIdea { outcome: string | null; profit_kop_24: number | null; name: string }
export function weeklyDraft(rows: IdxRow[], todayUtc: string, ideas: WeekIdea[], users: { total: number; week: number }, signedKop: (k: number) => string): Draft | null {
  const ok = rows.filter((r) => !r.incomplete && CAT_RU[r.cat]);
  const last = ok.reduce((m, r) => (r.day > m ? r.day : m), '');
  const cats = freshDay(last, todayUtc) ? ['knives', 'gloves', 'cases', 'stickers', 'agents'].flatMap((cat) => {
    const v = ok.find((r) => r.cat === cat && r.day === last)?.value_milli, v7 = ok.find((r) => r.cat === cat && r.day === dayBefore(last, 7))?.value_milli;
    return v && v7 ? [{ cat, d: (v / v7 - 1) * 100 }] : [];
  }) : [];
  const checked = ideas.filter((r) => r.outcome === 'plus' || r.outcome === 'minus');
  if (cats.length < 3 && !checked.length) return null;
  const plusN = checked.filter((r) => r.outcome === 'plus').length;
  const lead = [...cats].sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
  const lines = [`<b>Итоги недели: ${lead ? `${CAT_RU[lead.cat]!.toLowerCase()} ${sp(lead.d)}` : `рекомендации — ${plusN} из ${checked.length} в плюсе`}</b>`, ''];
  if (cats.length >= 3) lines.push('<b>Индексы за неделю</b>', ...cats.map((c) => `${CAT_RU[c.cat]}: <b>${sp(c.d)}</b>`), '');
  if (checked.length) {
    const avg = Math.round(checked.reduce((s, r) => s + (r.profit_kop_24 ?? 0), 0) / checked.length);
    lines.push(`<b>Рекомендации бота через 7 дней: ${plusN} из ${checked.length} в плюсе</b>`, `В среднем ${signedKop(avg)} на сделку`, '');
  }
  if (users.total >= 20) lines.push(`В боте ${users.total} человек${users.week ? ` (+${users.week} за неделю)` : ''}`, '');
  lines.push('<i>Это статистика прошлого, а не прогноз. Индексы: CSFloat, 100 = 13.11.</i>');
  return { kind: 'weekly', text: lines.join('\n'), lead: null, card: cats.length >= 3 ? { title: 'Итоги недели', subtitle: `индексы категорий за 7 дней · по ${dm(last)}`, layout: 'board',
    big: sp(lead!.d), bigLabel: `${CAT_RU[lead!.cat]!.toLowerCase()} за неделю`, items: cats.map((c) => ({ name: CAT_RU[c.cat]!, pill: sp(c.d), upward: c.d >= 0 })),
    note: checked.length ? `рекомендации: ${plusN} из ${checked.length} в плюсе через 7 дней` : 'CSFloat, фиксированный набор' } : null };
}

// ---------- Проверка поста перед отправкой ----------
const TAG_OK = /^<\/?(b|i|u|s|code|blockquote|a)(\s+href="https:\/\/[^"<>]+")?>$/;
/** Что видно в Telegram: без тегов, сущности раскрыты, метки сумм ⟦…⟧ ≈ 12 символов. */
export const visibleLen = (t: string): number => t.replace(/⟦[^⟧]*⟧/g, 'XXXXXXXXXXXX').replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot);/g, '_').length;

export function lintPost(text: string, hasPhoto: boolean): string[] {
  const bad: string[] = [];
  const len = visibleLen(text);
  if (!text.trim()) bad.push('пустой текст');
  if (hasPhoto ? len > 1024 : len > 4096) bad.push(`длина ${len}`);
  const plain = text.replace(/<[^>]+>/g, '');
  for (const w of ['NaN', 'undefined', 'null', 'Infinity', '[object', '$0,00', ' 0,00 ₴', '+0%', '−0%', '-0%']) if (plain.includes(w)) bad.push(`«${w}» в тексте`);
  const tags = text.match(/<[^>]*>/g) ?? [];
  const stack: string[] = [];
  for (const t of tags) {
    if (!TAG_OK.test(t)) { bad.push(`тег ${t.slice(0, 20)}`); continue; }
    const name = t.replace(/^<\/?/, '').split(/[\s>]/)[0]!;
    if (t.startsWith('</')) { if (stack.pop() !== name) bad.push(`тег </${name}> не закрывает открытый`); } else stack.push(name);
  }
  if (stack.length) bad.push(`не закрыт <${stack.join('>, <')}>`);
  if (/&(?!(amp|lt|gt|quot);)/.test(text)) bad.push('неэкранированный &');
  if (/<(?![/a-z])/.test(text)) bad.push('неэкранированный <');
  return bad;
}
