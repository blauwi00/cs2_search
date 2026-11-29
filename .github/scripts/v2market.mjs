// Ценолов 2.0, этап C: индексы рынка и радар аномалий по суточному архиву цен площадок (приватный репозиторий данных).
// Индекс: фиксированная корзина на базовую дату (предметы категории с ценой CSFloat ≥ $1 в базовый день), один источник на серию (CSFloat),
// значение = 100 × геометрическое среднее отношений цены к базовой. Состав задним числом не меняется. Покрытие < 70% — «неполный».
// Радар: медиана цены по площадкам за день против медианы прошлых 7 дней и MAD; «необычное изменение», а не «манипуляция».
export const INDEX_SOURCE = 'csfloat';
export const INDEX_MIN_CENTS = 100;
export const INDEX_MIN_COVERAGE = 0.7;
export const RADAR_MARKETS = ['waxpeer', 'csfloat', 'skinport', 'buff163', 'lisskins'];
const AGENT = / \| (SWAT|FBI[\w ]*|NSWC SEAL|SEAL Frogman|KSK|SAS|NZSAS|USAF TACP[\w ]*|TACP Cavalry|Brazilian 1st Battalion|Gendarmerie Nationale|The Professionals|Sabre[\w ]*|Elite Crew|Phoenix|Guerrilla Warfare|Ground Rebel)$/;

export function indexCategory(n) {
  if (/ Case$|Weapon Case$/.test(n)) return 'cases';
  if (n.startsWith('★') && /Gloves|Wraps/.test(n)) return 'gloves';
  if (n.startsWith('★') && !/StatTrak/.test(n)) return 'knives';
  if (n.startsWith('Sticker |')) return 'stickers';
  if (AGENT.test(n)) return 'agents';
  return null;
}

/** Корзины на базовую дату: { cat: [names] }. */
export function baskets(base) {
  const out = { cases: [], knives: [], gloves: [], stickers: [], agents: [] };
  for (const [n, r] of base) { const c = indexCategory(n); if (c && r[INDEX_SOURCE] >= INDEX_MIN_CENTS) out[c].push(n); }
  return out;
}

/** Точка индекса за день по фиксированной корзине. */
export function indexPoint(base, day, basket) {
  let sum = 0, k = 0;
  for (const n of basket) {
    const p0 = base.get(n)?.[INDEX_SOURCE], p = day.get(n)?.[INDEX_SOURCE];
    if (!(p0 > 0 && p > 0)) continue;
    const r = p / p0;
    if (r < 0.2 || r > 5) continue; // явная ошибка объявления
    sum += Math.log(r); k++;
  }
  if (!basket.length || !k) return null;
  const coverage = k / basket.length;
  return { value: Math.round(100000 * Math.exp(sum / k)) / 1000, n: k, basket: basket.length, coverage: Math.round(coverage * 1000) / 1000, incomplete: coverage < INDEX_MIN_COVERAGE };
}

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mid = (r) => { const v = RADAR_MARKETS.map((m) => r?.[m]).filter((x) => x > 0); return v.length >= 3 ? median(v) : null; };

/** Радар: days — массив Map по дням (старые → новые), последний — «сегодня». */
export function radar(days, dayLabel, opts = {}) {
  const minCents = opts.minCents ?? 200, minPct = opts.minPct ?? 15, limit = opts.limit ?? 40;
  const today = days[days.length - 1], prev = days.slice(0, -1);
  if (!today || prev.length < 5) return [];
  const out = [];
  for (const [n, r] of today) {
    const x = mid(r); if (!x || x < minCents) continue;
    const hist = prev.map((d) => mid(d.get(n))).filter((v) => v != null);
    if (hist.length < 5) continue; // мало наблюдений
    const med = median(hist), mad = median(hist.map((v) => Math.abs(v - med)));
    const chg = (x - med) / med * 100;
    if (Math.abs(chg) < minPct || chg > 200 || chg < -80) continue; // больше — почти всегда ошибка объявления, а не рынок
    const z = mad > 0 ? Math.abs(x - med) / (1.4826 * mad) : Infinity;
    if (z < 4) continue;
    const y = prev[prev.length - 1].get(n) || {};
    const agree = RADAR_MARKETS.filter((m) => r[m] > 0 && y[m] > 0 && Math.sign(r[m] - y[m]) === Math.sign(chg) && Math.abs(r[m] - y[m]) / y[m] >= 0.1).length;
    out.push({ key: `${dayLabel}|${n}`, day: dayLabel, item: n, kind: 'price', changeBp: Math.round(chg * 100), z: Number.isFinite(z) ? Math.round(z * 10) / 10 : null, confirmed: agree >= 2, markets: agree, priceCents: Math.round(x), medCents: Math.round(med), obs: hist.length });
  }
  return out.sort((a, b) => Math.abs(b.changeBp) - Math.abs(a.changeBp)).slice(0, limit);
}
