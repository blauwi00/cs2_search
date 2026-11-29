// «Симулятор трейдинга» (Ценолов 2.0, функция 2): виртуальный счёт на реальных наблюдённых ценах. Отдельно от настоящего журнала.
// Исполнение условное: покупка — по самому дешёвому объявлению площадки на момент снимка; продажа — по объявлению той же
// площадки со скидкой PAPER_SELL_DISCOUNT_BP (чтобы продать быстрее, консервативно) и комиссией площадки (Steam — его алгоритм).
// Записи неизменяемые; сброс — новый сценарий, старые события остаются в истории.
import { steamNetKop } from './fees.ts';
import { MARKETS, type Market } from './recs.ts';

export const PAPER_SELL_DISCOUNT_BP = 100;   // −1% к цене объявления при продаже
export const PAPER_MAX_AGE_SEC = 24 * 3600;  // цена старше суток для сделки не годится
export const PAPER_START_MIN_KOP = 10_000, PAPER_START_MAX_KOP = 100_000_000;

export interface PaperEvent { kind: 'buy' | 'sell'; item: string; market: Market; qty: number; priceKop: number; feeKop: number; at: number }
export interface Position { item: string; qty: number; costKop: number; market: Market }

/** Чистая выручка при виртуальной продаже 1 шт.: −1% к объявлению, затем комиссия площадки. */
export function paperSellNet(listingKop: number, market: Market, wallet: { per: number } = { per: 1 }): { priceKop: number; feeKop: number; netKop: number } | null {
  const price = Math.floor((listingKop * (10000 - PAPER_SELL_DISCOUNT_BP)) / 10000);
  if (market === 'steam') { const n = steamNetKop(price, wallet); return n == null ? null : { priceKop: price, feeKop: price - n, netKop: n }; }
  const fee = Math.round((price * MARKETS[market].sellFeeBp) / 10000);
  return price - fee > 0 ? { priceKop: price, feeKop: fee, netKop: price - fee } : null;
}

/** Баланс и позиции по журналу (средняя цена покупки). Продажа больше, чем есть, — ошибка данных, не учитывается. */
export function replay(startKop: number, events: PaperEvent[]): { cashKop: number; positions: Position[]; realizedKop: number; trades: number } {
  let cash = startKop, realized = 0, trades = 0;
  const pos = new Map<string, Position>();
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    const key = e.item + '|' + e.market;
    if (e.kind === 'buy') {
      cash -= e.priceKop * e.qty + e.feeKop;
      const p = pos.get(key) ?? { item: e.item, qty: 0, costKop: 0, market: e.market };
      p.qty += e.qty; p.costKop += e.priceKop * e.qty + e.feeKop; pos.set(key, p);
      trades++;
    } else {
      const p = pos.get(key);
      if (!p || p.qty < e.qty) continue;
      const cost = Math.round((p.costKop * e.qty) / p.qty);
      const got = e.priceKop * e.qty - e.feeKop;
      cash += got; realized += got - cost;
      p.qty -= e.qty; p.costKop -= cost;
      if (p.qty === 0) pos.delete(key); else pos.set(key, p);
      trades++;
    }
  }
  return { cashKop: cash, positions: [...pos.values()], realizedKop: realized, trades };
}

/** Кривая капитала по событиям: деньги + позиции по цене покупки (без переоценки прошлого будущими ценами). */
export function equityCurve(startKop: number, events: PaperEvent[]): { at: number; kop: number }[] {
  const out: { at: number; kop: number }[] = [];
  const sorted = [...events].sort((a, b) => a.at - b.at);
  for (let i = 0; i < sorted.length; i++) {
    const r = replay(startKop, sorted.slice(0, i + 1));
    out.push({ at: sorted[i]!.at, kop: r.cashKop + r.positions.reduce((a, p) => a + p.costKop, 0) });
  }
  return out;
}
