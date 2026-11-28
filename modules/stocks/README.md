# Stocks (`stocks`)

Share prices with the day's change and a sparkline, plus alerts when a price crosses a line you set.

- Data: Finnhub (`finnhub.io`, free tier, 30 requests/minute). The API key is the module secret `apiKey`, set by an admin
  on the module settings screen; it is read with `host.secrets` and sent only as the `X-Finnhub-Token` header.
- Instance settings: `symbols` (1-15, `^[A-Z0-9.\-:]{1,15}$`), `showSparkline`. Scope is `user`: each instance belongs to its owner.
- Jobs: `quotes` (300 s, only while viewed) fetches the union of all instances' symbols once and pushes one snapshot per
  instance; `watch` (900 s, always) fetches symbols that have alerts so they fire without viewers.
- Alerts: `m_stocks_thresholds` (one per user, symbol and direction). A crossing publishes `stock.threshold`, notifies only
  its owner, and disarms; the alert re-arms when the price returns across the line.
- Routes: `GET /history?symbol&range` and `GET /search?q` (view); `GET/PUT/DELETE /thresholds` (edit).
- `changePct` in the snapshot is a fraction: `(price - prevClose) / prevClose`.
- Requests are queued: at least 500 ms apart and at most 30 per 60 s. Fixtures in `fixtures/` are used by all tests.
