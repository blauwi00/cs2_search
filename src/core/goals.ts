// «Накопление на скин» (Ценолов 2.0, функция 4). Только расчёт: прогресс = подходящие деньги / текущая цена цели.
// Steam-цель: только баланс Steam (то, что человек вписал в боте, с учётом записанных продаж и покупок). Внешняя цель: ручные накопления.
// Оценка инвентаря и нереализованная прибыль наличными не считаются. Движение цены цели показываем отдельно от пополнений.
export type GoalWallet = 'steam' | 'cash';
export interface GoalQuote { kop: number; at: number; source: string }
export interface GoalProgress {
  eligibleKop: number | null; quoteKop: number | null;
  pctBp: number | null; leftKop: number | null; done: boolean;
  priceMoveKop: number | null; priceMoveBp: number | null;
}

export function goalProgress(eligibleKop: number | null, quote: GoalQuote | null, baseQuoteKop: number | null): GoalProgress {
  const q = quote?.kop ?? null;
  const pctBp = eligibleKop != null && q ? Math.min(10000, Math.max(0, Math.trunc((eligibleKop * 10000) / q))) : null;
  return {
    eligibleKop, quoteKop: q, pctBp,
    leftKop: eligibleKop != null && q ? Math.max(0, q - eligibleKop) : null,
    done: eligibleKop != null && q != null && eligibleKop >= q,
    priceMoveKop: q != null && baseQuoteKop ? q - baseQuoteKop : null,
    priceMoveBp: q != null && baseQuoteKop ? Math.trunc(((q - baseQuoteKop) * 10000) / baseQuoteKop) : null,
  };
}

/** Цена цели: для Steam — самое дешёвое объявление Steam; для внешних денег — самое дешёвое объявление среди площадок (с названием площадки). */
export function goalQuote(wallet: GoalWallet, steamListing: { kop: number; at: number } | null, sites: { source: string; kop: number; at: number }[]): GoalQuote | null {
  if (wallet === 'steam') return steamListing ? { ...steamListing, source: 'steam' } : null;
  const best = [...sites].filter((s) => s.kop > 0).sort((a, b) => a.kop - b.kop)[0];
  return best ? { kop: best.kop, at: best.at, source: best.source } : null;
}

export const GOALS_LIMIT = 5;
export const DEPOSIT_MAX_KOP = 100_000_000; // 1 000 000 ₴ за раз — защита от опечатки
