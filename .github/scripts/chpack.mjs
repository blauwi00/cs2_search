// «Пакет для канала»: сборщик считает по текущим ценам площадок (и вчерашнему/базовому архиву) то, что Worker сам посчитать не может
// (Worker архив не читает). Только цены объявлений площадок, центы USD; никаких средних Steam.
//   major  — предметы мейджора «Singapore 2026»: середина цен по площадкам, вчера и в первый день в архиве;
//   spread — один предмет, а цены на площадках заметно разные (для поста «одна вещь — пять цен»);
//   colls  — коллекции: сколько скинов, самые дорогие и самый дешёвый (середина цен площадок, износ Field-Tested или ближайший).
export const PACK_MARKETS = ['skinport', 'csgomarket', 'waxpeer', 'lisskins', 'csfloat'];
export const MAJOR_TAG = 'Singapore 2026';
// Наклейки нового мейджора на западных площадках почти не выставлены — для табло берём и китайские (Buff163, YouPin, C5).
export const MAJOR_MARKETS = [...PACK_MARKETS, 'buff163', 'youpin898', 'c5game'];
const WEARS = ['Field-Tested', 'Minimal Wear', 'Factory New', 'Well-Worn', 'Battle-Scarred'];
const WEAPON = /^rarity_(common|uncommon|rare|mythical|legendary|ancient)_weapon$/;

const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

/** Середина цен по площадкам (нужно минимум minN площадок; явные выбросы — дальше ×3 от медианы — отбрасываем). */
export function mid(r, minN = 3, markets = PACK_MARKETS) {
  if (!r) return null;
  const v = markets.map((m) => r[m]).filter((x) => x > 0);
  if (v.length < minN) return null;
  const m0 = median(v);
  const ok = v.filter((x) => x <= m0 * 2 && x >= m0 / 2);
  return ok.length >= minN ? { c: median(ok), n: ok.length } : null;
}

export function majorPart(now, y, base) {
  const out = [];
  for (const [name, r] of now) {
    if (!name.includes(MAJOR_TAG) || /^Sticker Slab/.test(name)) continue;
    const m = mid(r, 3, MAJOR_MARKETS); if (!m || m.c < 3) continue;
    const yy = mid(y?.get(name), 3, MAJOR_MARKETS), bb = mid(base?.get(name), 3, MAJOR_MARKETS);
    out.push({ name, c: m.c, n: m.n, y: yy?.c ?? null, b: bb?.c ?? null });
  }
  const top = [...out].sort((a, b) => b.c - a.c).slice(0, 10);
  const movers = out.filter((x) => x.y && x.c >= 25).sort((a, b) => Math.abs(b.c / b.y - 1) - Math.abs(a.c / a.y - 1)).slice(0, 8);
  const caps = out.filter((x) => /Capsule|Souvenir Package|Viewer Pass/.test(x.name)).sort((a, b) => b.n - a.n || b.c - a.c).slice(0, 4);
  const pick = new Map();
  for (const x of [...caps, ...top, ...movers]) pick.set(x.name, x);
  return { total: out.length, items: [...pick.values()] };
}

/** «Одна вещь — разные цены»: предмет дороже $20 на 4+ площадках, разница самой дешёвой и самой дорогой цены 10–40%. Разные скины. */
export function spreadPart(now, limit = 12) {
  const c = [];
  for (const [name, r] of now) {
    const by = {}; for (const m of PACK_MARKETS) if (r[m] > 0) by[m] = r[m];
    const v = Object.values(by); if (v.length < 4) continue;
    const md = median(v); if (md < 2000 || md > 150000) continue; // $20–$1500: то, что реально покупают
    if (v.some((x) => x > md * 1.6 || x < md / 1.6)) continue; // одно странное объявление — не «разница цен»
    const lo = Math.min(...v), hi = Math.max(...v), sp = hi / lo - 1;
    if (sp < 0.1 || sp > 0.4) continue;
    c.push({ name, by, sp: Math.round(sp * 1000) / 10 });
  }
  const seen = new Set(), out = [];
  // Сначала — где разница в долларах больше всего (дорогие ножи и перчатки интереснее копеечных наклеек).
  for (const x of c.sort((a, b) => (Math.max(...Object.values(b.by)) - Math.min(...Object.values(b.by))) - (Math.max(...Object.values(a.by)) - Math.min(...Object.values(a.by))))) {
    const base = x.name.replace(/ \([^)]*\)$/, '').replace(/^(StatTrak™ |Souvenir )/, '');
    if (seen.has(base)) continue; seen.add(base); out.push(x);
    if (out.length >= limit) break;
  }
  return out;
}

/** Цена скина коллекции: Field-Tested или ближайший износ, середина цен площадок. */
export function skinMid(now, skin) {
  for (const w of WEARS) { const m = mid(now.get(`${skin} (${w})`)); if (m) return { name: `${skin} (${w})`, c: m.c }; }
  return null;
}

export function collPart(now, collections) {
  const out = [];
  for (const c of Array.isArray(collections) ? collections : []) {
    if (!c || typeof c.name !== 'string' || !Array.isArray(c.contains)) continue;
    const skins = c.contains.filter((s) => s && typeof s.name === 'string' && WEAPON.test(s.rarity?.id ?? ''));
    const priced = skins.map((s) => skinMid(now, s.name)).filter(Boolean).sort((a, b) => b.c - a.c);
    if (priced.length < 5) continue;
    const crate = Array.isArray(c.crates) && c.crates[0] && typeof c.crates[0].name === 'string' ? c.crates[0].name : null;
    const cm = crate ? mid(now.get(crate)) : null;
    out.push({ name: c.name, n: skins.length, k: priced.length, top: priced.slice(0, 3), low: priced[priced.length - 1], crate: cm ? { name: crate, c: cm.c } : null });
  }
  return out;
}

export function buildChannelPack({ now, y, base, collections, day, yday, baseDay }) {
  return { day, yday: y ? yday : null, baseDay: base ? baseDay : null, major: majorPart(now, y, base), spread: spreadPart(now), colls: collPart(now, collections) };
}
