// «Машина времени» (Ценолов 2.0, функция 5): проверка простого правила на истории индекса категории (архив с 13.11.2026).
// Point-in-time: сигнал дня t — только из значений ≤ t, исполнение — по значению дня t+1. Комиссия продажи вычитается при каждом выходе.
// Сравнение с удержанием (купил в первый день, продал в последний, та же комиссия). История не гарантирует будущий результат.
export interface IndexPt { day: string; value: number }
export interface TmParams { dropPct: number; takePct: number; holdDays: number; lookDays: number; sellFeeBp: number }
export interface TmTrade { buyDay: string; buyValue: number; sellDay: string; sellValue: number; resultBp: number }
export interface TmResult { trades: TmTrade[]; returnBp: number; holdBp: number; maxDrawdownBp: number; daysInMarket: number; firstDay: string; lastDay: string; points: number; equity: { day: string; v: number }[] }

export const TM_MIN_POINTS = 7;

export function runTimeMachine(series: IndexPt[], p: TmParams): TmResult | null {
  const s = [...series].sort((a, b) => (a.day < b.day ? -1 : 1));
  if (s.length < TM_MIN_POINTS) return null;
  const fee = 1 - p.sellFeeBp / 10000;
  let cash = 1, pos: { day: string; value: number; idx: number } | null = null, pending: 'buy' | 'sell' | null = null, inMkt = 0;
  const trades: TmTrade[] = [], equity: { day: string; v: number }[] = [];
  let peak = 1, maxDd = 0;
  for (let i = 0; i < s.length; i++) {
    const pt = s[i]!;
    // 1) исполняем решение, принятое вчера, по сегодняшнему значению
    if (pending === 'buy' && !pos) pos = { day: pt.day, value: pt.value, idx: i };
    else if (pending === 'sell' && pos) {
      const r = (pt.value / pos.value) * fee;
      trades.push({ buyDay: pos.day, buyValue: pos.value, sellDay: pt.day, sellValue: pt.value, resultBp: Math.round((r - 1) * 10000) });
      cash *= r; pos = null;
    }
    pending = null;
    if (pos) inMkt++;
    const eq = pos ? cash * (pt.value / pos.value) * fee : cash;
    equity.push({ day: pt.day, v: Math.round(eq * 10000) / 100 });
    peak = Math.max(peak, eq); maxDd = Math.max(maxDd, (peak - eq) / peak);
    // 2) решение на завтра — только по данным до сегодняшнего дня включительно
    if (!pos) {
      const look = s.slice(Math.max(0, i - p.lookDays + 1), i + 1);
      const hi = Math.max(...look.map((x) => x.value));
      if (look.length >= Math.min(p.lookDays, 3) && pt.value <= hi * (1 - p.dropPct / 100)) pending = 'buy';
    } else if (pt.value >= pos.value * (1 + p.takePct / 100) || i - pos.idx >= p.holdDays) pending = 'sell';
  }
  // Незакрытая позиция оценивается по последнему значению с комиссией продажи (как если бы продали).
  const last = s[s.length - 1]!;
  const final = pos ? cash * (last.value / pos.value) * fee : cash;
  const hold = (last.value / s[0]!.value) * fee;
  return { trades, returnBp: Math.round((final - 1) * 10000), holdBp: Math.round((hold - 1) * 10000), maxDrawdownBp: Math.round(maxDd * 10000), daysInMarket: inMkt, firstDay: s[0]!.day, lastDay: last.day, points: s.length, equity };
}
