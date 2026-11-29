// «Оптимизатор инвентаря» (Ценолов 2.0, функция 7): чистая выручка по каждой позиции отдельно в Steam Wallet и внешними деньгами.
// Сценарии конкурируют (один предмет продаётся один раз), поэтому итоги «в Steam» и «деньгами» не складываются.
// Цена продажи — текущее самое дешёвое объявление площадки (продать дороже вряд ли выйдет); это оценка, а не гарантированные деньги.
import { steamNetKop } from './fees.ts';
import { MARKETS, SITE_WITHDRAW_BP, type Market } from './recs.ts';

export interface OptInput { name: string; qty: number; marketable: boolean; steamListing: number | null; steamVolume: number | null; sites: Partial<Record<string, number>>; uniquePriced: boolean }
export interface OptRow {
  name: string; qty: number; locked: boolean; uniquePriced: boolean;
  steamNet: number | null;                                   // за 1 шт. в Steam Wallet
  cash: { market: Market; net: number; withdrawKnown: boolean } | null; // лучший вариант за 1 шт. деньгами
  cashAll: { market: Market; net: number; withdrawKnown: boolean }[];
  volume24h: number | null; liquidity: 'high' | 'mid' | 'low' | 'unknown';
}
const SELL_SITES: Market[] = ['skinport', 'csgomarket', 'waxpeer', 'lisskins'];

export function optimizeRow(i: OptInput, wallet: { per: number } = { per: 1 }): OptRow {
  const steamNet = i.steamListing ? steamNetKop(i.steamListing, wallet) : null;
  const cashAll = SELL_SITES.flatMap((m) => {
    const p = i.sites[m]; if (!p) return [];
    const afterFee = p - Math.round((p * MARKETS[m].sellFeeBp) / 10000);
    const w = SITE_WITHDRAW_BP[m];
    return [{ market: m, net: w === undefined ? afterFee : afterFee - Math.round((afterFee * w) / 10000), withdrawKnown: w !== undefined }];
  }).sort((a, b) => b.net - a.net);
  const v = i.steamVolume;
  return {
    name: i.name, qty: i.qty, locked: !i.marketable, uniquePriced: i.uniquePriced, steamNet, cash: cashAll[0] ?? null, cashAll,
    volume24h: v, liquidity: v == null ? 'unknown' : v >= 50 ? 'high' : v >= 5 ? 'mid' : 'low',
  };
}

/** Итоги — отдельно: сколько придёт в Steam и сколько деньгами, если продавать всё одним способом. Заблокированное — отдельно. */
export function optimizeTotals(rows: OptRow[]): { steamKop: number; cashKop: number; noSteam: number; noCash: number; lockedQty: number } {
  let steamKop = 0, cashKop = 0, noSteam = 0, noCash = 0, lockedQty = 0;
  for (const r of rows) {
    if (r.locked) { lockedQty += r.qty; continue; }
    if (r.steamNet != null) steamKop += r.steamNet * r.qty; else noSteam += r.qty;
    if (r.cash) cashKop += r.cash.net * r.qty; else noCash += r.qty;
  }
  return { steamKop, cashKop, noSteam, noCash, lockedQty };
}
