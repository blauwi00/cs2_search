// «Рынок за неделю»: сравнение суточного архива цен (приватный репозиторий данных) сегодня и неделю назад.
// Только медианы по тысячам предметов на каждой площадке — отдельные выбросы (одно странное объявление) на итог не влияют.
import { gunzipSync } from 'node:zlib';

export const MARKETS = ['waxpeer', 'csfloat', 'skinport', 'buff163', 'lisskins'];
export const MIN_CENTS = 100;   // дешевле $1 — шум
export const MIN_N = 20;

export function parseTsv(text) {
  const rows = new Map(); let cols = null;
  for (const line of String(text).split('\n')) {
    if (!line) continue;
    if (line.startsWith('#cols')) { cols = line.split('\t').slice(2); continue; }
    if (line.startsWith('#') || !cols) continue;
    const p = line.split('\t'); const r = {};
    cols.forEach((c, i) => { const v = p[i + 1]; if (v) r[c] = Number(v); });
    rows.set(p[0], r);
  }
  return rows;
}

const isGlove = (n) => n.startsWith('★') && /Gloves|Wraps/.test(n);
export function category(n) {
  if (/ Case$|Weapon Case$/.test(n)) return 'cases';
  if (isGlove(n)) return 'gloves';
  if (n.startsWith('★')) return 'knives';
  if (n.startsWith('Sticker |')) return 'stickers';
  if (/ \| .+\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)$/.test(n)) return 'weapons';
  return null;
}
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (r) => Math.round((r - 1) * 1000) / 10;

/** A — неделю назад, B — сегодня (Map имя → {площадка: центы}). */
export function computeMarketWeek(A, B, from, to) {
  const ratios = {}; // cat|market → []
  const add = (k, v) => (ratios[k] ??= []).push(v);
  for (const [n, b] of B) {
    const a = A.get(n); if (!a) continue;
    const c = category(n);
    for (const m of MARKETS) {
      if (!(a[m] >= MIN_CENTS && b[m] > 0)) continue;
      const r = b[m] / a[m];
      if (r < 0.2 || r > 5) continue; // явная ошибка объявления
      add(`all|${m}`, r);
      if (c) add(`${c}|${m}`, r);
      if (c === 'knives') add(`${a[m] >= 100000 ? 'knives_exp' : a[m] < 30000 ? 'knives_cheap' : 'knives_mid'}|${m}`, r);
    }
  }
  const cats = {};
  for (const c of ['all', 'cases', 'knives', 'knives_cheap', 'knives_exp', 'gloves', 'stickers', 'weapons']) {
    const by = {}; let n = 0;
    for (const m of MARKETS) { const r = ratios[`${c}|${m}`] ?? []; if (r.length >= MIN_N) { by[m] = pct(median(r)); n += r.length; } }
    const vals = Object.values(by);
    if (vals.length >= 2) cats[c] = { d: Math.round(median(vals) * 10) / 10, by, n, down: vals.filter((v) => v < 0).length, up: vals.filter((v) => v > 0).length };
  }
  // Самые дешёвые ножи сейчас (по CSFloat, иначе Buff): разные модели ножей, цена неделю назад на той же площадке.
  const seen = new Set(), cheap = [];
  const knives = [...B].filter(([n]) => category(n) === 'knives' && !/StatTrak|Souvenir/.test(n))
    .map(([n, b]) => { const m = b.csfloat ? 'csfloat' : b.buff163 ? 'buff163' : null; return m ? { n, m, now: b[m], was: A.get(n)?.[m] ?? null, ok: MARKETS.filter((x) => b[x] > 0).length } : null; })
    .filter((x) => x && x.ok >= 3 && x.was).sort((x, y) => x.now - y.now);
  for (const k of knives) { const t = k.n.replace(/^★ /, '').split(' | ')[0]; if (seen.has(t)) continue; seen.add(t); cheap.push({ name: k.n, now: k.now, was: k.was, market: k.m }); if (cheap.length >= 3) break; }
  return { from, to, cats, cheap };
}

/** Файл архива за день из приватного репозитория (null — нет файла). */
export async function fetchDay({ repo, token, path, fetchImpl = fetch }) {
  const r = await fetchImpl(`https://api.github.com/repos/${repo}/contents/${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw', 'User-Agent': 'cenolov-archive', 'X-GitHub-Api-Version': '2022-11-28' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub GET ${r.status}`);
  return parseTsv(gunzipSync(Buffer.from(await r.arrayBuffer())).toString('utf8'));
}
