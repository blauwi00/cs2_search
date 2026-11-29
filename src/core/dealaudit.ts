// «Аудит сделки» (Ценолов 2.0, функция 10): чистый результат покупки и продажи по реальным ценам и подтверждённым комиссиям.
// Только расчёт, без запросов к базе. Деньги — целые копейки гривны; неизвестное — null, не 0. Gross spread прибылью не считаем.
import { MARKETS, SITE_WITHDRAW_BP, type Market } from './recs.ts';
import { steamNetKop } from './fees.ts';

export const AUDIT_STALE_SEC = 24 * 3600;
export const SCENARIOS = [-10, -5, 0, 5, 10];

export interface PricePoint { kop: number; at: number }
export interface AuditMarketData {
  steamListing: PricePoint | null;
  steamMedian: (PricePoint & { volume: number | null }) | null;
  /** Цены объявлений других площадок (самое дешёвое объявление), уже в копейках. */
  sites: Partial<Record<string, PricePoint>>;
  uniquePriced: boolean;
}
export interface AuditInput {
  name: string;
  buyKop: number;
  buyAt: string;          // площадка покупки (для сравнения с её ценой)
  sellAt: Market;         // где планирует продать
  sellKop: number | null; // своя цена продажи; null — текущая цена площадки
  cashOut: boolean;       // выводить деньги с площадки на карту
  wallet: { per: number };
}
export interface AuditResult {
  quality: 'full' | 'partial' | 'none';
  sellKop: number | null; sellSource: 'user' | 'market' | null; sellAt: Market; sellAtName: string;
  feeKop: number | null; feeBp: number | null;
  withdrawKop: number | null; withdrawBp: number | null;
  netKop: number | null; resultKop: number | null; roiBp: number | null;
  scenarios: { pct: number; sellKop: number; resultKop: number | null }[];
  market: { buyRefKop: number | null; buyVsMarketBp: number | null; medianKop: number | null; volume24h: number | null; liquidity: 'high' | 'mid' | 'low' | 'unknown' };
  fresh: { what: string; at: number }[];
  warnings: string[];
}

const priceOn = (m: string, d: AuditMarketData): PricePoint | null => (m === 'steam' ? d.steamListing : d.sites[m] ?? null);
export function liquidityOf(volume24h: number | null): AuditResult['market']['liquidity'] {
  if (volume24h == null) return 'unknown';
  return volume24h >= 50 ? 'high' : volume24h >= 5 ? 'mid' : 'low';
}

/** Чистая сумма после продажи: Steam — его алгоритм с округлением и минимальными комиссиями; площадки — их комиссия продавца и (если выводит) вывода. */
export function netAfterSale(sellKop: number, sellAt: Market, cashOut: boolean, wallet: { per: number }): { feeKop: number | null; withdrawKop: number | null; netKop: number | null; withdrawBp: number | null } {
  if (!(sellKop > 0)) return { feeKop: null, withdrawKop: null, netKop: null, withdrawBp: null };
  if (sellAt === 'steam') {
    const net = steamNetKop(sellKop, wallet);
    return { feeKop: net == null ? null : sellKop - net, withdrawKop: null, netKop: net, withdrawBp: null };
  }
  const fee = Math.round((sellKop * MARKETS[sellAt].sellFeeBp) / 10000);
  const afterFee = sellKop - fee;
  if (!cashOut) return { feeKop: fee, withdrawKop: null, netKop: afterFee, withdrawBp: null };
  const bp = SITE_WITHDRAW_BP[sellAt];
  if (bp === undefined) return { feeKop: fee, withdrawKop: null, netKop: null, withdrawBp: null }; // комиссия вывода неизвестна — итога нет
  const w = Math.round((afterFee * bp) / 10000);
  return { feeKop: fee, withdrawKop: w, netKop: afterFee - w, withdrawBp: bp };
}

export function auditDeal(i: AuditInput, m: AuditMarketData, now: number): AuditResult {
  const warnings: string[] = [];
  const fresh: AuditResult['fresh'] = [];
  const mk = priceOn(i.sellAt, m);
  if (m.steamListing) fresh.push({ what: 'Steam, объявление', at: m.steamListing.at });
  for (const [k, v] of Object.entries(m.sites)) if (v && (k === i.sellAt || k === i.buyAt)) fresh.push({ what: MARKETS[k as Market]?.name ?? k, at: v.at });
  const sellKop = i.sellKop != null && i.sellKop > 0 ? i.sellKop : mk?.kop ?? null;
  const sellSource: AuditResult['sellSource'] = i.sellKop != null && i.sellKop > 0 ? 'user' : mk ? 'market' : null;
  if (mk && now - mk.at > AUDIT_STALE_SEC) warnings.push(`Цена ${MARKETS[i.sellAt].name} устарела (больше суток) — проверь на сайте.`);
  if (!sellKop) warnings.push(`Нет цены продажи на ${MARKETS[i.sellAt].name}: впиши свою цену, чтобы посчитать итог.`);
  const n = sellKop ? netAfterSale(sellKop, i.sellAt, i.cashOut, i.wallet) : { feeKop: null, withdrawKop: null, netKop: null, withdrawBp: null };
  if (sellKop && i.sellAt !== 'steam' && i.cashOut && n.netKop == null) warnings.push(`Комиссия вывода с ${MARKETS[i.sellAt].name} неизвестна — итог «на карту» не считаем.`);
  if (i.sellAt === 'steam' && i.cashOut) warnings.push('Деньги из кошелька Steam вывести на карту нельзя: результат остаётся в Steam.');
  if (i.sellAt === 'steam') warnings.push('После покупки в Steam предмет какое-то время нельзя продать или передать (защита обмена) — срок смотри в Steam.');
  if (m.uniquePriced) warnings.push('Цена зависит от экземпляра (float, паттерн, фаза): общие цены ориентировочные, оценить точно нельзя.');
  const resultKop = n.netKop != null ? n.netKop - i.buyKop : null;
  const scenarios = sellKop ? SCENARIOS.map((pct) => {
    const s = Math.round(sellKop * (1 + pct / 100));
    const nn = netAfterSale(s, i.sellAt, i.cashOut, i.wallet).netKop;
    return { pct, sellKop: s, resultKop: nn == null ? null : nn - i.buyKop };
  }) : [];
  const ref = priceOn(i.buyAt, m);
  const volume = m.steamMedian?.volume ?? null;
  const liq = liquidityOf(volume);
  if (liq === 'low') warnings.push('Мало продаж в Steam за сутки: продать по этой цене может занять время.');
  const quality: AuditResult['quality'] = resultKop == null ? (sellKop ? 'partial' : 'none') : (ref || i.sellAt === 'steam' ? 'full' : 'partial');
  return {
    quality, sellKop, sellSource, sellAt: i.sellAt, sellAtName: MARKETS[i.sellAt].name,
    feeKop: n.feeKop, feeBp: i.sellAt === 'steam' ? null : MARKETS[i.sellAt].sellFeeBp,
    withdrawKop: n.withdrawKop, withdrawBp: n.withdrawBp,
    netKop: n.netKop, resultKop, roiBp: resultKop != null && i.buyKop > 0 ? Math.trunc((resultKop * 10000) / i.buyKop) : null,
    scenarios,
    market: { buyRefKop: ref?.kop ?? null, buyVsMarketBp: ref && ref.kop > 0 ? Math.trunc(((i.buyKop - ref.kop) * 10000) / ref.kop) : null, medianKop: m.steamMedian?.kop ?? null, volume24h: volume, liquidity: liq },
    fresh, warnings,
  };
}

/** Ссылка → точное название предмета. Только разбор строки (без запросов): поддерживается ссылка на лот Steam. */
export function nameFromUrl(raw: string): { name: string | null; error: string | null } {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return { name: null, error: null }; }
  if (u.protocol !== 'https:') return { name: null, error: 'Поддерживаются только ссылки https.' };
  if (u.hostname === 'steamcommunity.com') {
    const m = /^\/market\/listings\/730\/([^/?#]+)\/?$/.exec(u.pathname);
    if (m) { try { const n = decodeURIComponent(m[1]!).trim(); return n && n.length <= 200 ? { name: n, error: null } : { name: null, error: 'Не удалось прочитать название из ссылки.' }; } catch { return { name: null, error: 'Не удалось прочитать название из ссылки.' }; } }
  }
  return { name: null, error: 'Эту ссылку пока не умеем разбирать. Поддерживается ссылка на предмет на рынке Steam — или найди предмет поиском.' };
}
