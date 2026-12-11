# Fresh Steam and peer marketplace prices Implementation Plan

> For agentic workers: use superpowers:executing-plans for inline work.

Use the documented free OpenSkin read-only API. Don't transfer account data or pay. Keep direct/legacy collectors and keep reference values separate from offers. Phase one: current item prices, watched items and inventory via the existing data with a separate provider cache; use per-source observation time, never download time. Don't enable provider snapshots in automated recommendations/alerts unless proven separately.

- [ ] Add failing parser tests for exact-name matching, independent timestamps, USD scale, expired/null data and unavailable provider.
- [ ] Add one pure shared adapter, bounded bulk use in the existing GitHub collector (no user IDs), and isolated ingestion for timestamped provider listings, reusing the existing key-value cache. Prefer newer direct listings; never overwrite newer observations or write stale data.
- [ ] Add per-item/timestamped marketplace fallback in /prices, with Cloudflare caching, deadline, and clear source/currency labeling. Where direct and fallback differ, use the most recent validated offer and keep other sources.
- [ ] Verify with sample catalog, test suite, type check and dry-run build. Verify integration on actual Steam items before claiming production success.
