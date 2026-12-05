// Автопостинг в Telegram-канал или группу (бот должен быть там администратором с правом публиковать).
// Посты по Варшаве: 10:00 «Рекомендации дня», 13:00 рубрика (см. rubrics.ts), 15:00 «Растут в цене», 20:00 «Кейсы», вс 19:00 итог недели.
// Данные — то же сканирование рынка, что и во вкладке «Идеи». Нет содержательных данных — пост пропускается.
// В каждом посте кнопка на бота с меткой ?start=ch — так видно, сколько людей пришло из канала.

import { buildRecs, HELD_SEC, MARKETS, safeImg, type ScanEntry } from './recs.ts';
import { toKop, type FxRate } from '../currency/nbu.ts';
import { esc, type Keyboard, type TelegramClient } from '../telegram/api.ts';
import { warsawDate, warsawHour } from '../utils/time.ts';
import type { Currency } from '../types/market.ts';
import { loadScan } from '../storage/scan.ts';
import { loadLatestFx } from '../storage/db.ts';
import { CHECK_AFTER, ensureTodayIdeas, ideasPost, type CaseStat, type IdeaRow } from './insights.ts';
import { formatUah, formatSignedUah, renderMoney } from '../utils/money.ts';
import { loadRates, curFor } from '../currency/display.ts';
import { rubricFor, pickCaseEV, caseEvPost, caseEvCard, trackedPost, storyPost, storyAt, storyQuote, TRACKED_MIN_USERS, type RubricKind, type CaseEV } from './rubrics.ts';
import { parseMarketWeek, marketPost, type MarketWeek } from './marketweek.ts';
import { composeMajor, type BaseMap, type PoMap } from './major.ts';
import { hook, dealBlock, dealLines, moveLine, FOOT_DEALS, pct, plus, ruDate } from './postfmt.ts';
import { pulsePost, marketDayDraft, radarPost, majorSitesPost, spreadPost, collectionPost, guidePost, weeklyDraft, lintPost, packFresh, dm, type Kind, type Draft, type ChPack, type IdxRow, type AnomRow, type WeekIdea } from './chposts.ts';

/** Слоты канала (Варшава). Окно слота — до часа until; между плановыми постами — не меньше 45 минут (pipeline).
 *  10 «Пульс рынка», 12 «Рекомендации», 14 рубрика (мейджор / коллекция / что отслеживают), 16 «Радар», 18 вечернее чтение,
 *  вс 20 «Итоги недели», 21 страховка (если за день вышло меньше 5 постов). У каждого слота — цепочка запасных видов постов (KIND_CHAIN). */
export type Slot = 'pulse' | 'ideas' | 'rubric' | 'radar' | 'evening' | 'weekly' | 'backup';
/** weekday: 0 = воскресенье (по Варшаве); без него — каждый день. */
export const SLOTS: { slot: Slot; hour: number; until: number; weekday?: number }[] = [
  { slot: 'pulse', hour: 10, until: 12 }, { slot: 'ideas', hour: 12, until: 14 }, { slot: 'rubric', hour: 14, until: 16 }, { slot: 'radar', hour: 16, until: 18 },
  { slot: 'evening', hour: 18, until: 21 }, { slot: 'weekly', hour: 20, until: 21, weekday: 0 }, { slot: 'backup', hour: 21, until: 22 },
];
export const ALL_SLOTS: Slot[] = ['pulse', 'ideas', 'rubric', 'radar', 'evening', 'weekly', 'backup'];
/** Сколько постов в день — цель (страховка в 21:00 добирает до неё). */
export const DAY_TARGET = 5;
/** Табло мейджора — до 16.12 (финал 13.12, потом пока двигаются цены). */
export const MAJOR_BOARD_UNTIL = '2026-12-16';
export function kindChain(slot: Slot, now: number): Kind[] {
  const wd = warsawWeekday(now), today = warsawDate(now), odd = Number(today.slice(8, 10)) % 2 === 1;
  switch (slot) {
    case 'pulse': return ['pulse', 'marketday', 'marketweek', 'guide'];
    case 'ideas': return ['ideas', 'spread', 'guide'];
    case 'rubric': return today <= MAJOR_BOARD_UNTIL ? ['major', 'majorsites', 'collection', 'story'] : wd === 6 ? ['tracked', 'collection', 'story'] : ['collection', 'story'];
    case 'radar': return ['radar', 'trends', 'spread', 'collection', 'guide'];
    case 'evening': return odd ? ['story', 'guide', 'collection'] : ['guide', 'story', 'collection'];
    case 'weekly': return ['weekly'];
    case 'backup': return ['collection', 'guide', 'story', 'spread', 'marketday', 'pulse'];
  }
}

const fmt = (k: number | null) => formatUah(k);

/** Публичная ссылка на канал: t.me/имя или пригласительная ссылка (для закрытого канала, если бот — админ). */
export function channelUrlOf(chat: { username?: string; invite_link?: string }): string | null {
  if (chat.username && /^[A-Za-z0-9_]{4,32}$/.test(chat.username)) return `https://t.me/${chat.username}`;
  if (chat.invite_link && /^https:\/\/t\.me\/\S+$/.test(chat.invite_link)) return chat.invite_link;
  return null;
}

/** Кнопка «📣 Канал» — ссылка из meta (без запроса к Telegram). Нет канала или ссылки — пусто. */
export async function channelButton(d: D1Database): Promise<Keyboard> {
  const url = await getMeta(d, 'channel_url');
  return url ? [[{ text: '📣 Канал', url }]] : [];
}

/** Разовые объявления в канал (новые функции). Публикуются один раз, днём по Варшаве; id запоминается в meta announce_done. */
export const ANNOUNCEMENTS: { id: string; after: number; text: string; button: string; card?: { title: string; subtitle: string; bullets: string[]; note: string } }[] = [
  { id: '2026-11-chart', after: Date.parse('2026-11-11T00:00:00Z') / 1000, button: 'Открыть Ценолов',
    card: { title: 'Под каждым скином — график цены', subtitle: 'Новое в боте Ценолов', bullets: ['Масштаб щипком, листать пальцем, двойной тап — сброс', 'Цены по площадкам: Market.CSGO, Waxpeer, LIS-SKINS, CSFloat', '«За неделю» по инвентарю и «Куда потратить баланс Steam»'], note: 'Справочные цифры, не обещание прибыли' },
    text: [
    '<b>Под каждым скином теперь есть график цены</b>', '',
    'Открой любой скин в боте: график прямо под ценами по площадкам. Масштаб щипком, листать пальцем, двойной тап возвращает.', '',
    'С 11 ноября бот копит историю по дням: Market.CSGO, Waxpeer, LIS-SKINS, CSFloat и средняя продажа Steam. Чем дольше копится, тем длиннее график.', '',
    'Ещё нового:',
    '• «За неделю» по инвентарю: на сколько изменилась стоимость и какие скины двигались сильнее всех (первые данные через неделю)',
    '• «Куда потратить баланс Steam» (вкладка «Идеи»): ликвидные растущие скины под твою сумму и безубыточная цена',
    '• «Можно продавать»: видно, когда пройдёт защита обмена 7 дней',
    '• Детектор разгонов цены и новая тема «Золото»', '',
    '<i>Это справочные цифры, не обещание прибыли. Бот ничего не покупает сам.</i>',
  ].join('\n') },
  { id: '2026-11-correction', after: Date.parse('2026-11-14T00:00:00Z') / 1000, button: 'Открыть Ценолов',
    text: [
    '<b>Мы нашли ошибку в расчётах и исправили её</b>', '',
    'Привет! Рассказываем как есть.', '',
    'Часть цен Steam бот брал из открытой таблицы средних цен. Мы сверили её с живым Steam и увидели, что она завышает цены, у кейсов почти вдвое. Из-за этого в некоторых местах бот показывал цены и прибыль выше настоящих: в «Идеях», в оценке инвентаря и в части постов канала про кейсы.', '',
    '<b>Мы извиняемся.</b> Это наша ошибка. Если вы ориентировались на такие цифры при покупке или продаже, перепроверьте по живым ценам Steam.', '',
    '<b>Что исправлено</b>',
    '• Бот больше не использует эту таблицу как цену. Цена Steam теперь живая, а если её нет, показывается цена других площадок с пометкой «≈» или написано, что данных нет.',
    '• Уведомления «цена дошла до цели» срабатывают только по живой цене.',
    '• В «Идеях» учитывается комиссия вывода денег с площадки: прибыль в карточках стала ниже и честнее.',
    '• Рубрику «Окупается ли кейс» и недельный отчёт по инвентарю мы временно приостановили, пока не переведём на живые цены.', '',
    '<b>Как это работает теперь</b>',
    'Выгодных сделок стало меньше: бот показывает только подтверждённые живыми ценами. Если на главной «0», это значит, что подтверждённых вариантов сейчас нет, а не что бот сломан. Мы продолжаем улучшать источник живых цен, чтобы точных цифр и сделок становилось больше.', '',
    'Спасибо, что пользуетесь ботом и пишете, если что-то выглядит странно. Именно так такие ошибки и находятся.', '',
    '<i>Это справочные цифры, не обещание прибыли. Бот ничего не покупает сам.</i>',
  ].join('\n') },
];

export function botButton(botUsername: string | null, text = '🤖 Все рекомендации и уведомления — в боте'): Keyboard {
  return botUsername ? [[{ text, url: `https://t.me/${botUsername}?start=ch` }]] : [];
}

/** Текст поста для слота или null, если показать нечего. Чистая функция — проверяется тестами. */
export function buildPost(slot: 'ideas' | 'trends' | 'cases', entries: ScanEntry[], fx: Map<Currency, FxRate>, now: number): string | null {
  return buildPostLead(slot, entries, fx, now)?.text ?? null;
}

/** То же + lead: главный предмет поста (его картинка пойдёт превью над текстом). */
/** Строка карточки: название, изменение в б.п., цена в копейках (для картинки поста). */
export interface CardRow { name: string; bp: number; kop: number | null }
export function buildPostLead(slot: 'ideas' | 'trends' | 'cases', entries: ScanEntry[], fx: Map<Currency, FxRate>, now: number): { text: string; lead: string | null; up?: CardRow[]; down?: CardRow[] } | null {
  if (slot === 'ideas') {
    const { deals } = buildRecs(entries, fx, { minProfitKop: 2000, minRoiBp: 800, depositFeeBp: 0, withdrawFeeBp: 0, minHeldSec: HELD_SEC });
    const top = deals.slice(0, 3);
    if (!top.length) return null;
    const lines = [hook(`Идея дня: ${esc(top[0].name)}, чистыми ${plus(top[0].profitKop!)}`), ''];
    top.forEach((d, i) => lines.push(...dealLines(i + 1, { name: d.name, buyName: MARKETS[d.buyAt].name, sellName: MARKETS[d.sellAt].name, payKop: d.payKop, sellKop: d.sellKop, getKop: d.getKop!, profitKop: d.profitKop!, roiBp: d.roiBp ?? 0, cash: d.wallet === 'cash' }), ''));
    lines.push(FOOT_DEALS);
    return { text: lines.join('\n'), lead: top[0].name };
  }
  if (slot === 'trends') {
    const { trends } = buildRecs(entries, fx, { minProfitKop: 2000, minRoiBp: 800, depositFeeBp: 0, withdrawFeeBp: 0 });
    const top = trends.slice(0, 5);
    if (!top.length) return null;
    const lines = [hook(`За неделю сильнее всех выросли: ${esc(top[0].name)} ${pct(top[0].trendBp ?? 0)}`), ''];
    for (const t of top) {
      lines.push(`${moveLine(t.name, t.trendBp ?? 0, null)} · от ${fmt(t.payKop)} на ${MARKETS[t.buyAt].name}`);
    }
    lines.push('', '<i>Неделя к месяцу. Рост уже случился и может развернуться.</i>');
    return { text: lines.join('\n'), lead: top[0].name, up: top.map((t) => ({ name: t.name, bp: t.trendBp ?? 0, kop: t.payKop })) };
  }
  // cases: средние продажи Steam за сутки против месяца (прайс Steam), только кейсы с продажами.
  const usd = fx.get('USD') ?? null;
  const rows = entries
    .filter((e) => / Case$/.test(e.name) && e.sa?.d1 && e.sa.d30)
    .map((e) => ({ name: e.name, d: Math.trunc(((e.sa!.d1! - e.sa!.d30!) * 10000) / e.sa!.d30!), kop: null as number | null })); // сумму не показываем: средние прайса завышены, процент изменения — по одному источнику
  if (rows.length < 3) return null;
  const up = [...rows].sort((a, b) => b.d - a.d).filter((x) => x.d > 200).slice(0, 3);
  const down = [...rows].sort((a, b) => a.d - b.d).filter((x) => x.d < -200).slice(0, 3);
  if (!up.length && !down.length) return null;
  const lead0 = up[0] ?? down[0];
  const lines = [hook(`Кейсы за сутки: ${esc(lead0.name)} ${pct(lead0.d)}`), ''];
  if (up.length) lines.push('<b>Дорожают</b>', ...up.map((x) => moveLine(x.name, x.d, x.kop)), '');
  if (down.length) lines.push('<b>Дешевеют</b>', ...down.map((x) => moveLine(x.name, x.d, x.kop)), '');
  lines.push('<i>Цена продаж за сутки к средней за месяц. Дешевеющий кейс — не обязательно выгодная покупка.</i>');
  return { text: lines.join('\n'), lead: (up[0] ?? down[0]).name, up: up.map((x) => ({ name: x.name, bp: x.d, kop: x.kop })), down: down.map((x) => ({ name: x.name, bp: x.d, kop: x.kop })) };
}

export async function getMeta(d: D1Database, key: string): Promise<string | null> {
  return (await d.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
}
export function setMetaStmt(d: D1Database, key: string, value: string): D1PreparedStatement {
  return d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, value);
}

export async function botUsername(d: D1Database, tg: TelegramClient): Promise<string | null> {
  const cached = await getMeta(d, 'bot_username');
  if (cached) return cached;
  try {
    const me = await tg.call<{ username?: string }>('getMe', {});
    if (me.username) { await setMetaStmt(d, 'bot_username', me.username).run(); return me.username; }
  } catch { /* не критично */ }
  return null;
}

/** Какой слот пора публиковать (сейчас или пропущенный сегодня), если ещё не публиковали. */
export function warsawWeekday(t: number): number {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Warsaw', weekday: 'short' }).format(new Date(t * 1000)));
}

export function dueSlot(now: number, done: Partial<Record<Slot, string | null>>): Slot | null {
  const h = warsawHour(now), today = warsawDate(now), wd = warsawWeekday(now);
  for (const s of [...SLOTS].reverse()) {
    if (s.weekday !== undefined && s.weekday !== wd) continue;
    if (h >= s.hour && h < s.until && done[s.slot] !== today) return s.slot;
  }
  return null;
}

/** meta — что записать в базу после публикации (очередь рубрик). kind — вид поста (за день каждый вид — один раз). */
export interface ChannelPost { text: string; image: string | null; card: PostCard | null; meta?: [string, string][]; kind?: Kind }


/** Собирает текст поста для слота из базы (общий для расписания, предпросмотра и «Опубликовать сейчас»). */
export async function composePost(d: D1Database, slot: Slot, now: number): Promise<string | null> {
  return (await composeChannelPost(d, slot, now))?.text ?? null;
}

/** Какие виды постов уже выходили сегодня (по Варшаве). */
export async function kindsToday(d: D1Database, now: number): Promise<Kind[]> {
  try { const v = JSON.parse((await getMeta(d, 'channel_kinds')) ?? '{}') as { day?: string; kinds?: Kind[] }; return v.day === warsawDate(now) && Array.isArray(v.kinds) ? v.kinds : []; } catch { return []; }
}
export const kindsStmt = (d: D1Database, now: number, kinds: Kind[]) => setMetaStmt(d, 'channel_kinds', JSON.stringify({ day: warsawDate(now), kinds }));

/** Пост для слота: первый вид из цепочки, у которого есть свежие данные, прошедший проверку и не выходивший сегодня.
 *  reject — куда сообщить о забракованном посте (вид и причины). */
export async function composeChannelPost(d: D1Database, slot: Slot, now: number, opts: { reject?: (kind: Kind, why: string[]) => void; ignoreToday?: boolean } = {}): Promise<ChannelPost | null> {
  const used = opts.ignoreToday ? [] : await kindsToday(d, now);
  const heads = new Set((await d.prepare('SELECT head FROM channel_posts WHERE at >= ?').bind(now - 7 * 86400).all<{ head: string }>()).results.map((r) => r.head));
  const cache: ComposeCache = {};
  for (const kind of kindChain(slot, now)) {
    if (used.includes(kind)) continue;
    const p = await composeKind(d, kind, now, cache);
    if (!p) continue;
    const why = lintPost(p.text, !!(p.card || p.image));
    const head = p.text.replace(/<[^>]+>/g, '').split('\n')[0]!.slice(0, 120);
    if (heads.has(head) && kind !== 'guide' && kind !== 'story') why.push('такой заголовок уже был за 7 дней');
    if (why.length) { opts.reject?.(kind, why); continue; }
    return { ...p, kind };
  }
  return null;
}

/** Пост одного вида (или null, если для него нет свежих данных). */
/** Общий кэш на одну сборку поста: цепочка пробует несколько видов, данные читаются из D1 один раз. */
export interface ComposeCache { scan?: Promise<ScanEntry[] | null>; fx?: Promise<Map<Currency, FxRate>>; recent?: Promise<string[]>; pack?: Promise<ChPack | null>; idx?: Promise<IdxRow[]> }
export async function composeKind(d: D1Database, kind: Kind, now: number, cache: ComposeCache = {}): Promise<ChannelPost | null> {
  // Сканирование и курсы нужны только «Рекомендациям», «Растут в цене», мейджору (Steam) и рубрикам — остальным не читаем.
  const NEED_SCAN = kind === 'ideas' || kind === 'trends' || kind === 'major' || kind === 'story' || kind === 'tracked';
  cache.scan ??= NEED_SCAN ? loadScan(d).then((sc) => (sc && now - sc.fetchedAt < 6 * 3600 ? sc.entries : null)) : undefined;
  const fresh = cache.scan ? await cache.scan : null;
  const fxP = (): Promise<Map<Currency, FxRate>> => (cache.fx ??= loadLatestFx(d));
  const todayUtc = new Date(now * 1000).toISOString().slice(0, 10);
  // Картинка-карточка (рисует сборщик): суммы в долларах, картинки предметов — из каталога.
  const finish = async (text: string | null, lead: string | null, card: Omit<PostCard, 'id' | 'slot' | 'date'> | null, meta?: [string, string][]): Promise<ChannelPost | null> => {
    if (!text) return null;
    const image = lead ? await itemImage(d, lead, fresh) : null;
    let full: PostCard | null = null;
    if (card) {
      const names = [...(card.deals ?? []).map((x) => x.name), ...(card.up ?? []).map((x) => x.name), ...(card.down ?? []).map((x) => x.name)];
      const imgs = await imagesByName(d, names, fresh);
      const withImg = <T extends { name: string }>(xs?: T[]) => xs?.map((x) => ({ ...x, img: imgs.get(x.name) ?? null }));
      const usd = curFor('USD', await loadRates(d));
      full = JSON.parse(renderMoney(JSON.stringify({ ...card, id: `${kind}-${warsawDate(now)}`, slot: kind, date: ruDate(now), deals: withImg(card.deals), up: withImg(card.up), down: withImg(card.down) }), usd)) as PostCard;
    }
    return { text, image, card: full, meta };
  };
  const fromDraft = async (x: Draft | null): Promise<ChannelPost | null> => (x ? finish(x.text, x.lead, x.card as Omit<PostCard, 'id' | 'slot' | 'date'> | null, x.meta) : null);
  const recentP = (): Promise<string[]> => (cache.recent ??= getMeta(d, 'channel_recent_items').then(jsonList));
  const pack = (): Promise<ChPack | null> => (cache.pack ??= getMeta(d, 'channel_pack').then((v) => { try { const p = JSON.parse(v ?? 'null') as ChPack | null; return packFresh(p, now) ? p : null; } catch { return null; } }));
  const idx = (): Promise<IdxRow[]> => (cache.idx ??= d.prepare('SELECT cat, day, value_milli, incomplete FROM index_points WHERE day >= ?').bind(new Date((now - 12 * 86400) * 1000).toISOString().slice(0, 10)).all<IdxRow>().then((r) => r.results));
  switch (kind) {
    case 'pulse': return fromDraft(pulsePost(await idx(), todayUtc));
    case 'marketday': {
      let raw: (Record<string, unknown> & { at?: number }) | null = null;
      try { raw = JSON.parse((await getMeta(d, 'market_day')) ?? 'null'); } catch { raw = null; }
      const w = raw ? parseMarketWeek(raw) : null;
      return fromDraft(marketDayDraft(w, Number(raw?.at) || 0, now));
    }
    case 'marketweek': {
      // «Рынок за неделю» (медианы архива цен площадок от сборщика): данные не старше 2 суток; в пост — даже если рынок спокоен.
      let w: MarketWeek | null = null;
      try { w = parseMarketWeek(JSON.parse((await getMeta(d, 'market_week')) ?? 'null') ?? {}); } catch { w = null; }
      if (!w || (Date.parse(todayUtc) - Date.parse(w.to)) / 86400000 > 2) return null;
      return { text: marketPost(w, now), image: null, card: null, meta: [['market_last_post', String(now)]] };
    }
    case 'major': {
      const obj = <T>(raw: string | null): T => { try { const v = JSON.parse(raw ?? '{}'); return v && typeof v === 'object' ? v : ({} as T); } catch { return {} as T; } };
      const fx = await fxP();
      const m = await composeMajor(d, fx, now, warsawDate(now), obj<BaseMap>(await getMeta(d, 'major_base')), obj<Record<string, number>>(await getMeta(d, 'major_last')), obj<PoMap>(await getMeta(d, 'major_po')));
      return m ? { text: m.text, image: await itemImage(d, m.lead, fresh), card: null, meta: m.meta } : null;
    }
    case 'majorsites': {
      const p = await pack(); if (!p) return null;
      return fromDraft(majorSitesPost(p, await imagesByName(d, p.major.items.map((x) => x.name), fresh), dm(p.day)));
    }
    case 'spread': {
      const p = await pack(); if (!p) return null;
      return fromDraft(spreadPost(p, await recentP(), await imagesByName(d, p.spread.map((x) => x.name), fresh)));
    }
    case 'collection': {
      const p = await pack(); if (!p) return null;
      const i = Number(await getMeta(d, 'coll_idx')) || 0;
      const c = p.colls.length ? p.colls[i % p.colls.length]! : null;
      return fromDraft(collectionPost(p, i, await imagesByName(d, c ? [...c.top, c.low].map((t) => t.name) : [], fresh)));
    }
    case 'radar': {
      const rows = (await d.prepare('SELECT day, item, change_bp, confirmed, markets, price_cents, med_cents FROM anomaly_events WHERE day >= ? AND confirmed = 1 ORDER BY ABS(change_bp) DESC LIMIT 30')
        .bind(new Date((now - 86400) * 1000).toISOString().slice(0, 10)).all<AnomRow>()).results;
      return fromDraft(radarPost(rows, todayUtc, await recentP(), await imagesByName(d, rows.map((r) => r.item), fresh)));
    }
    case 'guide': return fromDraft(guidePost(Number(await getMeta(d, 'guide_idx')) || 0));
    case 'story': return composeRubric(d, 'story', fresh, await fxP(), now);
    case 'tracked': {
      const p = await composeRubric(d, 'tracked', fresh, await fxP(), now);
      return p && !p.card ? p : null; // нет данных — composeRubric вернул историю; историю выпускает свой вид
    }
    case 'weekly': {
      const week = (await d.prepare('SELECT name, outcome, profit_kop_24 FROM idea_log WHERE checked_at >= ? AND checked_at >= created_at + ?').bind(now - 7 * 86400, CHECK_AFTER - 4 * 3600).all<WeekIdea>()).results;
      const u = await d.prepare('SELECT COUNT(*) AS n, SUM(created_at >= ?) AS w FROM users').bind(now - 7 * 86400).first<{ n: number; w: number | null }>();
      return fromDraft(weeklyDraft(await idx(), todayUtc, week, { total: u?.n ?? 0, week: u?.w ?? 0 }, formatSignedUah));
    }
    case 'ideas': {
      const today = await ensureTodayIdeas(d, fresh, await fxP(), now);
      // Итог — по идеям недельной давности: раньше купленное не продать (блокировка 7 дней).
      // Старые итоги «через сутки» (до перехода на 7 дней) не показываем как недельные.
      const yesterday = (await d.prepare('SELECT * FROM idea_log WHERE day = ? AND (checked_at IS NULL OR checked_at >= created_at + ?)').bind(warsawDate(now - 7 * 86400), CHECK_AFTER - 4 * 3600).all<IdeaRow>()).results;
      const checked = yesterday.filter((r) => r.outcome === 'plus' || r.outcome === 'minus');
      const bestY = [...checked].sort((a, b) => (b.profit_kop_24 ?? 0) - (a.profit_kop_24 ?? 0))[0];
      const card = today.length ? {
        title: 'Рекомендации дня',
        deals: today.slice(0, 4).map((r) => ({ name: r.name, buy: MARKETS[r.buy_at].name, buyPrice: formatUah(r.pay_kop), sell: MARKETS[r.sell_at].name, sellPrice: formatUah(r.sell_kop), profit: formatSignedUah(r.profit_kop), roi: pct(r.roi_bp) })),
        note: checked.length ? `Неделю назад: ${checked.filter((r) => r.outcome === 'plus').length} из ${checked.length} рекомендаций в плюсе` : null,
      } : null;
      return finish(ideasPost(today, yesterday, now), today[0]?.name ?? bestY?.name ?? null, card);
    }
    case 'trends': {
      const row = (r: CardRow) => ({ name: r.name, pct: pct(r.bp), upward: r.bp >= 0, price: r.kop ? formatUah(r.kop) : null });
      const p = fresh ? buildPostLead('trends', fresh, await fxP(), now) : null;
      return finish(p?.text ?? null, p?.lead ?? null, p ? { title: 'Растут в цене', subtitle: 'неделя к месяцу', up: p.up?.map(row) } : null);
    }
    default: return null;
  }
}

export const CASES_PAUSED = true;

/** Данные для картинки поста (рисует сборщик). Все суммы уже строками в долларах. */
export interface PostCard {
  id: string; slot: string; date: string; layout?: 'board' | 'quote'; items?: { name: string; img?: string | null; sub?: string; pill?: string; upward?: boolean }[]; title: string; subtitle?: string; note?: string | null; big?: string; bigLabel?: string;
  img?: string | null; backPct?: number; lines?: { k: string; v: string }[]; bullets?: string[]; quote?: string;
  deals?: { name: string; img?: string | null; buy: string; buyPrice: string; sell: string; sellPrice: string; profit: string; roi: string }[];
  up?: { name: string; img?: string | null; pct: string; upward: boolean; price: string | null }[];
  down?: { name: string; img?: string | null; pct: string; upward: boolean; price: string | null }[];
}

async function imagesByName(d: D1Database, names: string[], entries: ScanEntry[] | null): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const n of names) { const u = safeImg(entries?.find((e) => e.name === n)?.img); if (u) out.set(n, u); }
  const rest = [...new Set(names.filter((n) => !out.has(n)))].slice(0, 40);
  if (rest.length) {
    for (const r of (await d.prepare(`SELECT name, url FROM item_images WHERE name IN (${rest.map(() => '?').join(',')})`).bind(...rest).all<{ name: string; url: string }>()).results) {
      const u = safeImg(r.url); if (u) out.set(r.name, u);
    }
  }
  return out;
}

/** Картинка предмета: из сканирования, иначе из каталога картинок. Только проверенные адреса Steam CDN. */
export async function itemImage(d: D1Database, name: string, entries: ScanEntry[] | null): Promise<string | null> {
  const fromScan = safeImg(entries?.find((e) => e.name === name)?.img);
  if (fromScan) return fromScan;
  const r = await d.prepare('SELECT url FROM item_images WHERE name = ?').bind(name).first<{ url: string }>();
  return safeImg(r?.url);
}

export async function caseStats(d: D1Database): Promise<CaseStat[]> {
  try { return JSON.parse((await getMeta(d, 'cases_stats')) ?? '[]') as CaseStat[]; } catch { return []; }
}

const jsonList = (v: string | null): string[] => { try { const x = JSON.parse(v ?? '[]'); return Array.isArray(x) ? x.filter((s) => typeof s === 'string') : []; } catch { return []; } };

/** Карточка для картинки (рисует сборщик): id по дню, суммы-метки переводятся в доллары. */
export async function buildCard(d: D1Database, now: number, slot: string, fields: Omit<PostCard, 'id' | 'slot' | 'date'>): Promise<PostCard> {
  const usd = curFor('USD', await loadRates(d));
  return JSON.parse(renderMoney(JSON.stringify({ ...fields, id: `${slot}-${warsawDate(now)}`, slot, date: ruDate(now) }), usd)) as PostCard;
}

/** Рубрика дня (13:00). Нет данных для рубрики — выходит история, чтобы день не пустовал. */
export async function composeRubric(d: D1Database, kind: RubricKind, fresh: ScanEntry[] | null, fx: Map<Currency, FxRate>, now: number): Promise<ChannelPost | null> {
  if (kind === 'caseev') {
    let ev: { at?: number; items?: CaseEV[] } = {};
    try { ev = JSON.parse((await getMeta(d, 'case_ev')) ?? '{}'); } catch { ev = {}; }
    const recent = jsonList(await getMeta(d, 'caseev_recent'));
    const c = ev.at && now - ev.at < 2 * 86400 && Array.isArray(ev.items) ? pickCaseEV(ev.items, recent) : null;
    if (c) {
      const img = safeImg(c.img) ?? await itemImage(d, c.name, fresh);
      const card = await buildCard(d, now, 'caseev', { ...caseEvCard(c, fx), img });
      return { text: caseEvPost(c, fx, now), image: img, card, meta: [['caseev_recent', JSON.stringify([c.name, ...recent].slice(0, 30))]] };
    }
  }
  if (kind === 'tracked') {
    const rows = (await d.prepare(`SELECT i.market_hash_name AS name, COUNT(DISTINCT w.telegram_id) AS n FROM watchlist w JOIN items i ON i.id = w.item_id
      WHERE w.active = 1 GROUP BY w.item_id HAVING n >= ? ORDER BY n DESC, i.market_hash_name LIMIT 7`).bind(TRACKED_MIN_USERS).all<{ name: string; n: number }>()).results;
    const total = (await d.prepare('SELECT COUNT(DISTINCT telegram_id) AS n FROM watchlist WHERE active = 1').first<{ n: number }>())?.n ?? 0;
    const text = trackedPost(rows, total, now);
    if (text) return { text, image: rows[0] ? await itemImage(d, rows[0].name, fresh) : null, card: null };
  }
  const idx = Number(await getMeta(d, 'story_idx')) || 0;
  const st = storyAt(idx);
  const simg = st.item ? await itemImage(d, st.item, fresh) : null;
  const scard = await buildCard(d, now, 'story', { title: st.title, subtitle: 'История CS2', quote: storyQuote(idx), img: simg, note: 'История CS2' });
  return { text: storyPost(idx, now), image: simg, card: scard, meta: [['story_idx', String(idx + 1)]] };
}
