// «Цепочки перепродаж» (Ценолов 2.0, функция 1): ограниченный поиск маршрутов из проверенных идей «купить → продать».
// Шаг = одна идея из сканирования (цены объявлений, комиссии уже учтены в payKop/getKop). Деньги шага нельзя использовать,
// пока предмет не продан; Steam Wallet нельзя вывести: с баланса Steam покупаем только в Steam, на площадках — только внешними деньгами.
// Наличные можно завести в Steam (пополнение), обратно — только продав предмет на площадке. Первый шаг — по текущим ценам,
// следующие — условные (к моменту продажи цены изменятся). Ничего не обещаем.
export type Funds = 'steam' | 'cash';
export interface ChainDeal { name: string; buyAt: string; sellAt: string; payKop: number; getKop: number | null; profitKop: number | null; wallet: 'steam_wallet' | 'cash' | null }
export interface ChainStep { deal: ChainDeal; fundsBefore: number; fundsAfter: number; walletIn: Funds; walletOut: Funds; conditional: boolean }
export interface Chain { steps: ChainStep[]; startKop: number; endKop: number; profitKop: number; endWallet: Funds; days: number }

export const HOLD_DAYS = 7;   // защита обмена после покупки — ориентир; точный срок показывает Steam/площадка
export const BEAM = 6;

export function canBuy(funds: Funds, buyAt: string): boolean {
  return buyAt === 'steam' ? true : funds === 'cash'; // наличные можно завести в Steam; баланс Steam на площадки не выводится
}
const outWallet = (d: ChainDeal): Funds => (d.wallet === 'steam_wallet' || d.sellAt === 'steam' ? 'steam' : 'cash');

/** Поиск по графу состояний «деньги × кошелёк × шаг»: лучшие K маршрутов до maxSteps шагов (каждый предмет — один раз). */
export function findChains(deals: ChainDeal[], startKop: number, funds: Funds, maxSteps: number, horizonDays: number, limit = 5): Chain[] {
  const steps = Math.max(1, Math.min(3, maxSteps, Math.floor(horizonDays / HOLD_DAYS) || 1));
  const ok = deals.filter((d) => d.getKop != null && d.getKop > 0 && d.payKop > 0 && d.profitKop != null && d.profitKop > 0);
  type St = { funds: number; wallet: Funds; path: ChainStep[]; used: Set<string> };
  let beam: St[] = [{ funds: startKop, wallet: funds, path: [], used: new Set() }];
  const done: St[] = [];
  for (let k = 0; k < steps; k++) {
    const next: St[] = [];
    for (const s of beam) {
      const cands = ok.filter((d) => !s.used.has(d.name) && d.payKop <= s.funds && canBuy(s.wallet, d.buyAt))
        .sort((a, b) => (b.profitKop! - a.profitKop!)).slice(0, BEAM);
      for (const d of cands) {
        const after = s.funds - d.payKop + d.getKop!;
        // Остаток денег, не потраченный на шаг, остаётся в исходном кошельке; итог шага — в кошельке продажи.
        // Для простоты маршрута оставшиеся деньги считаем в кошельке продажи только если кошельки совпадают; иначе — отдельной суммой.
        const sameWallet = outWallet(d) === s.wallet;
        const step: ChainStep = { deal: d, fundsBefore: s.funds, fundsAfter: after, walletIn: s.wallet, walletOut: outWallet(d), conditional: k > 0 };
        const st: St = { funds: sameWallet ? after : d.getKop!, wallet: outWallet(d), path: [...s.path, step], used: new Set([...s.used, d.name]) };
        next.push(st);
      }
    }
    if (!next.length) break;
    next.sort((a, b) => profitOf(b) - profitOf(a));
    beam = next.slice(0, BEAM);
    done.push(...beam);
  }
  const best = new Map<string, Chain>();
  for (const s of done.sort((a, b) => profitOf(b) - profitOf(a))) {
    const key = s.path[0]!.deal.name;
    if (best.has(key)) continue;
    best.set(key, { steps: s.path, startKop: startKop, endKop: startKop + profitOf(s), profitKop: profitOf(s), endWallet: s.wallet, days: s.path.length * HOLD_DAYS });
    if (best.size >= limit) break;
  }
  return [...best.values()];
}
const profitOf = (s: { path: ChainStep[] }) => s.path.reduce((a, x) => a + (x.deal.getKop! - x.deal.payKop), 0);
