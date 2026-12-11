import { openFresh, parseOpenItem, type OpenPrices, type OpenQuote } from '../api/steam.ts';
import { toKop, type FxRate } from '../currency/nbu.ts';
import type { QuoteRow } from '../storage/db.ts';

type Stored = { item_id?: number; value: string };
// Small cache in the existing key-value store. Direct quotes and their alerts remain independent.
export const OPEN_CACHE_PREFIX = 'open_quote:';
export function readOpenCache(value: string | null | undefined, now: number): OpenPrices {
  const out: OpenPrices = {};
  try {
    for (const [market, x] of Object.entries(JSON.parse(value ?? '{}') as OpenPrices)) {
      if (x && openFresh(market, x.at, now) && Number.isSafeInteger(x.cents) && x.cents > 0) out[market] = { cents: x.cents, at: x.at, listings: x.listings ?? null };
    }
  } catch { /* malformed cache entry is a miss */ }
  return out;
}

export async function storedOpenPrices(db: D1Database, name: string, now: number): Promise<OpenPrices> {
  const r = await db.prepare('SELECT value FROM meta WHERE key = ?').bind(OPEN_CACHE_PREFIX + name).first<Stored>();
  return readOpenCache(r?.value, now);
}

export async function storedOpenSteam(db: D1Database, ids: number[], now: number): Promise<Map<number, OpenQuote>> {
  if (!ids.length) return new Map();
  const data = await db.prepare(`SELECT i.id AS item_id, p.value FROM items i
    JOIN meta p ON p.key = ? || i.market_hash_name
    WHERE i.id IN (${ids.map(() => '?').join(',')}) AND json_extract(p.value, '$.steam.at') >= ?`)
    .bind(OPEN_CACHE_PREFIX, ...ids, now - 21600).all<Stored>();
  const out = new Map<number, OpenQuote>();
  for (const r of data.results) {
    const x = readOpenCache(r.value, now).steam;
    if (r.item_id && x) out.set(r.item_id, x);
  }
  return out;
}

export function withOpenSteam(rows: QuoteRow[], id: number, x: OpenQuote | undefined, usd: FxRate | null): QuoteRow[] {
  const direct = rows.find(q => q.source === 'steam' && q.price_type === 'lowest_listing');
  if (!x || (direct?.price_kop && direct.fetched_at >= x.at)) return rows;
  const kop = toKop(x.cents, 'USD', usd);
  if (!kop) return rows;
  return [{ source: 'steam', item_id: id, price_type: 'lowest_listing', price_minor: x.cents, currency: 'USD', price_kop: kop,
    fx_rate_id: usd?.id ?? null, quantity: x.listings, volume: null, volume_period: null, listing_id: null, url: null,
    fetched_at: x.at, quality: 'openskin', snap_at: null }, ...rows.filter(r => r !== direct)];
}

/** One documented public quote lookup only on a card cache miss. Never sends user/account identifiers. */
export async function fetchOpenItem(name: string, now: number): Promise<OpenPrices> {
  if (typeof caches === 'undefined' || name.trim().length < 3) return {};
  const url = new URL('https://api.openskin.dev/v1/prices');
  url.searchParams.set('item', name);
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2100), redirect: 'error',
      cf: { cacheEverything: true, cacheTtlByStatus: { '200': 180, '404': 120, '429': 0, '500-599': 0 } } } as RequestInit & { cf: object });
    if (!response.ok) return {};
    const text = await response.text();
    return text.length <= 64000 ? parseOpenItem(JSON.parse(text), name, now) : {};
  } catch { return {}; }
}
