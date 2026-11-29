// Ценолов 2.0, этап C: проверка данных индексов и радара от сборщика (ничему не доверяем).
const CATS = new Set(['cases', 'knives', 'gloves', 'stickers', 'agents']);
const num = (x: unknown, lo: number, hi: number): number | null => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);
const day = (x: unknown): string | null => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null);

export interface IndexPointIn { cat: string; day: string; valueMilli: number; n: number; basket: number; coverageBp: number; incomplete: boolean }
export function parseIndexPoints(raw: unknown): IndexPointIn[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 2000).flatMap((x: Record<string, unknown>) => {
    const cat = typeof x?.cat === 'string' && CATS.has(x.cat) ? x.cat : null, d = day(x?.day);
    const v = num(x?.value, 1, 100000), n = num(x?.n, 1, 1e6), b = num(x?.basket, 1, 1e6), c = num(x?.coverage, 0, 1);
    return cat && d && v != null && n != null && b != null && c != null ? [{ cat, day: d, valueMilli: Math.round(v * 1000), n: Math.round(n), basket: Math.round(b), coverageBp: Math.round(c * 10000), incomplete: x.incomplete === true }] : [];
  });
}
export interface AnomalyIn { key: string; day: string; item: string; changeBp: number; zMilli: number | null; confirmed: boolean; markets: number; priceCents: number | null; medCents: number | null; obs: number | null }
export function parseAnomalies(raw: unknown): AnomalyIn[] {
  return (Array.isArray(raw) ? raw : []).slice(0, 100).flatMap((x: Record<string, unknown>) => {
    const d = day(x?.day), item = typeof x?.item === 'string' && x.item.length <= 200 ? x.item : null;
    const ch = num(x?.changeBp, -10000, 100000);
    if (!d || !item || ch == null) return [];
    const z = num(x?.z, 0, 1e7);
    return [{ key: `${d}|${item}`, day: d, item, changeBp: Math.round(ch), zMilli: z == null ? null : Math.round(z * 1000), confirmed: x.confirmed === true, markets: Math.round(num(x?.markets, 0, 10) ?? 0), priceCents: num(x?.priceCents, 1, 1e9), medCents: num(x?.medCents, 1, 1e9), obs: num(x?.obs, 0, 1000) }];
  });
}
export const CAT_RU: Record<string, string> = { cases: 'Кейсы', knives: 'Ножи', gloves: 'Перчатки', stickers: 'Наклейки', agents: 'Агенты' };
