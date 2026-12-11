# Card and Target Consistency Implementation Plan

> For agentic workers: use superpowers:executing-plans for inline work.

- Lock item loading, chart, price comparison and sell advice callbacks to the active card. Reject older search responses including errors; restore the watch list on selection.
- Send only buy-target alerts from the same timestamped Steam ask as the watchlist. Keep fallback quotes separate from direct Steam history, arbitrage and pumps. Label currency conversion and observation time and use existing audience preferences/deduplication.
- Test out-of-order results, initial and late threshold conditions, stale/newer-direct behavior and regular-user display. Build, stage and verify.
