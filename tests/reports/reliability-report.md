# RELIABILITY, FAILOVER & RECOVERY REPORT

- **US-Region Orderbook Failover:** Verified `BybitProvider` automatically fails over to Coinbase Exchange L2 (`COINBASE_EXCHANGE_LIVE`) on HTTP 403 blocks.
- **Economic Calendar Mirror & Caching:** Verified `CalendarService` falls back to `cdn-nfs.faireconomy.media` and retains `CACHED_WEEKLY` events under HTTP 429 rate limits.
- **Staleness & Duplicate Storm Safeguards:** Verified `DataHealthTracker` penalizes stale (>75s) and synthetic (`0`) feeds, and `Sequencer` collapses 50x duplicate tick bursts to 1 acceptance.
- **Reconnection & Graceful Shutdown:** Verified WebSocket `?sinceSeq=0` frame recovery and clean server/socket shutdown without leaks.
