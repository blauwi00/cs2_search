// Самопроверка бота: раз в час смотрим, работает ли то, что видят люди, и пишем владельцу о проблеме (по каждой — не чаще раза в сутки).
// Дополняет jobHealth (там — сборщик и источники цен): здесь канал, ошибки, «Рынок за неделю», табло мейджора.
import { MAJOR_FINAL, MAJOR_FRESH_SEC } from './major.ts';

export const SELFCHECK_REPEAT_SEC = 24 * 3600;
export const CHANNEL_SILENT_SEC = 36 * 3600;
export const ERRORS_WINDOW_SEC = 6 * 3600;
export const ERRORS_MIN = 5;
export const MAJOR_CHECK_FROM = '2026-11-30';

export interface SelfCheckInput {
  now: number; today: string;
  channel: boolean; lastPostAt: number | null;
  errors: { n: number; last: string | null };
  marketTo: string | null;
  majorFresh: number;
}
export interface Issue { key: string; text: string }

const hours = (s: number) => Math.floor(s / 3600);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function selfCheckIssues(x: SelfCheckInput): Issue[] {
  const out: Issue[] = [];
  if (x.channel && (x.lastPostAt === null || x.now - x.lastPostAt > CHANNEL_SILENT_SEC))
    out.push({ key: 'channel', text: `📣 В канал ничего не выходило ${x.lastPostAt ? `${hours(x.now - x.lastPostAt)} ч` : 'ни разу'}. Проверь посты: <code>/post rubric</code>, <code>/post market</code>, <code>/post ideas</code>.` });
  if (x.errors.n >= ERRORS_MIN)
    out.push({ key: 'errors', text: `❗ Ошибок за последние ${hours(ERRORS_WINDOW_SEC)} ч: ${x.errors.n}.${x.errors.last ? ` Последняя: ${x.errors.last.slice(0, 160)}` : ''}` });
  if (!x.marketTo || daysBetween(x.marketTo, x.today) > 2)
    out.push({ key: 'market', text: `📉 «Рынок за неделю» не обновлялся${x.marketTo ? ` с ${x.marketTo}` : ''}: сборщик не посчитал архив цен. Пост о движении рынка не выйдет.` });
  if (x.today >= MAJOR_CHECK_FROM && x.today <= MAJOR_FINAL && x.majorFresh < 3)
    out.push({ key: 'major', text: `🏆 Для «Табло мейджора» мало цен (${x.majorFresh}). В 13:00 вместо табло выйдет обычная рубрика.` });
  return out;
}

/** Какие проблемы пора отправить (не отправляли за последние сутки). */
export function dueIssues(issues: Issue[], sent: Record<string, number>, now: number): Issue[] {
  return issues.filter((i) => !(sent[i.key] && now - sent[i.key]! < SELFCHECK_REPEAT_SEC));
}

export async function selfCheckInput(d: D1Database, now: number): Promise<SelfCheckInput> {
  const [channel, post, err, mw, po] = await Promise.all([
    d.prepare("SELECT value FROM meta WHERE key = 'channel_id'").first<{ value: string }>(),
    d.prepare('SELECT MAX(at) AS at FROM channel_posts').first<{ at: number | null }>(),
    d.prepare("SELECT COUNT(*) AS n, (SELECT message FROM system_logs WHERE level = 'error' AND at >= ?1 ORDER BY at DESC LIMIT 1) AS last FROM system_logs WHERE level = 'error' AND at >= ?1").bind(now - ERRORS_WINDOW_SEC).first<{ n: number; last: string | null }>(),
    d.prepare("SELECT value FROM meta WHERE key = 'market_week'").first<{ value: string }>(),
    d.prepare("SELECT value FROM meta WHERE key = 'major_po'").first<{ value: string }>(),
  ]);
  let marketTo: string | null = null, majorFresh = 0;
  try { marketTo = JSON.parse(mw?.value ?? '{}').to ?? null; } catch { marketTo = null; }
  try { majorFresh = Object.values(JSON.parse(po?.value ?? '{}') as Record<string, [number, number | null, number]>).filter((x) => now - x[2] <= MAJOR_FRESH_SEC).length; } catch { majorFresh = 0; }
  return { now, today: new Date(now * 1000).toISOString().slice(0, 10), channel: !!channel?.value, lastPostAt: post?.at ?? null, errors: { n: err?.n ?? 0, last: err?.last ?? null }, marketTo, majorFresh };
}
