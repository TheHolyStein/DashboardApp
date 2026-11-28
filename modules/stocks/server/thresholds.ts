import type { HostServices } from '@dash/contract';
import type { Direction, ThresholdRow } from '../manifest.js';

export const THRESHOLDS_SQL = `CREATE TABLE m_stocks_thresholds (
  user_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('above', 'below')),
  price REAL NOT NULL,
  armed INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, symbol, direction)
) WITHOUT ROWID;
CREATE INDEX m_stocks_thresholds_symbol ON m_stocks_thresholds (symbol);`;

interface Row {
  user_id: string;
  symbol: string;
  direction: Direction;
  price: number;
  armed: number;
}

/** Whether the price is on or beyond the line in the alert direction. */
const crossed = (direction: Direction, line: number, price: number): boolean => (direction === 'above' ? price >= line : price <= line);

/** `fire` when armed and the line is crossed; `rearm` when disarmed and the price is back on the other side. */
export function decide(row: Pick<Row, 'direction' | 'price' | 'armed'>, price: number): 'fire' | 'rearm' | null {
  const beyond = crossed(row.direction, row.price, price);
  if (row.armed === 1 && beyond) return 'fire';
  if (row.armed === 0 && !beyond) return 'rearm';
  return null;
}

export const symbolsWithThresholds = (host: HostServices): string[] =>
  host.store.db.all<{ symbol: string }>('SELECT DISTINCT symbol FROM m_stocks_thresholds ORDER BY symbol').map((r) => r.symbol);

export const thresholdsOf = (host: HostServices, userId: string): ThresholdRow[] =>
  host.store.db
    .all<Row>('SELECT user_id, symbol, direction, price, armed FROM m_stocks_thresholds WHERE user_id = ? ORDER BY symbol, direction', [userId])
    .map((r) => ({ symbol: r.symbol, direction: r.direction, price: r.price, armed: r.armed === 1 }));

/**
 * Applies fresh prices to every threshold: a crossing disarms the threshold first (so a crash loses an alert at worst, never
 * repeats one), then publishes `stock.threshold` and notifies only the threshold's owner.
 */
export function applyPrices(host: HostServices, prices: ReadonlyMap<string, number>): void {
  const db = host.store.db;
  const rows = db.all<Row>('SELECT user_id, symbol, direction, price, armed FROM m_stocks_thresholds');
  for (const row of rows) {
    const price = prices.get(row.symbol);
    if (price === undefined) continue;
    const action = decide(row, price);
    if (action === null) continue;
    db.run('UPDATE m_stocks_thresholds SET armed = ? WHERE user_id = ? AND symbol = ? AND direction = ?', [
      action === 'fire' ? 0 : 1,
      row.user_id,
      row.symbol,
      row.direction,
    ]);
    if (action === 'rearm') continue;
    host.bus.publish('stock.threshold', { symbol: row.symbol, price, direction: row.direction });
    host.notify({
      level: 'info',
      title: `${row.symbol} is ${row.direction} ${row.price}`,
      body: `Price: ${price}`,
      titleKey: row.direction === 'above' ? 'm.stocks.notify.above' : 'm.stocks.notify.below',
      vars: { symbol: row.symbol, line: row.price, price },
      dedupeKey: `stocks:${row.user_id}:${row.symbol}:${row.direction}:${row.price}`,
      userIds: [row.user_id],
    });
  }
}
