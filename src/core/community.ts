// «Сообщество» (Ценолов 2.0, функция 9): публичные профили только по согласию. Публикуется только виртуальный счёт симулятора:
// его сделки записаны ботом и проверяемы. Ручной журнал не публикуем (его нельзя проверить). Никаких ID Telegram/Steam и балансов.
// Доходность — по закрытым виртуальным сделкам к стартовому балансу (пополнений в симуляторе нет, поэтому сравнима между людьми).
import { replay, equityCurve, type PaperEvent } from './paper.ts';

export const RANK_MIN_DAYS = 7, RANK_MIN_TRADES = 5;
export const ALIAS_RE = /^[A-Za-zА-Яа-яЁё0-9_]{3,20}$/;
export interface PublicStats { returnBp: number; maxDrawdownBp: number; trades: number; days: number; ranked: boolean; reason: string | null }

export function publicStats(startKop: number, createdAt: number, events: PaperEvent[], now: number): PublicStats {
  const r = replay(startKop, events);
  const curve = equityCurve(startKop, events);
  let peak = startKop, dd = 0;
  for (const p of curve) { peak = Math.max(peak, p.kop); dd = Math.max(dd, (peak - p.kop) / peak); }
  const days = Math.floor((now - createdAt) / 86400);
  const ranked = days >= RANK_MIN_DAYS && r.trades >= RANK_MIN_TRADES;
  return {
    returnBp: Math.round((r.realizedKop * 10000) / startKop), maxDrawdownBp: Math.round(dd * 10000), trades: r.trades, days, ranked,
    reason: ranked ? null : days < RANK_MIN_DAYS ? `в рейтинге — после ${RANK_MIN_DAYS} дней` : `в рейтинге — от ${RANK_MIN_TRADES} сделок`,
  };
}
