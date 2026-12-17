# Bills (`bills`)

Shared household bills and subscriptions. Each bill has a name, an amount (integer cents), a currency (ISO code, default from the admin config), a cadence (weekly, monthly, quarterly, yearly), the next due date, a category, an autopay flag and notes.

- Mark paid records who paid, when and how much, then moves the due date forward by one period. A bill due on the 31st keeps that day as its anchor: Jan 31, Feb 28 (29), Mar 31.
- Totals: monthly-normalized (weekly x 52/12, quarterly / 3, yearly / 12), integer-rounded, per currency and per category.
- A daily-ish job (hourly, acts from 08:00 in the household zone) notifies N days before the due date and on the due day for active, non-autopay bills, once per bill and due date.
- Provides `dated.items` (every due date in the asked range, all-day) and publishes `query.changed` after changes.
- Money is formatted with `Intl.NumberFormat` using the user's locale and the bill's currency.

Admin config: `defaultCurrency` (default `EUR`), `remindDays` (default 3, 0 = only on the due day). Tile setting: `count` (bills listed, default 3).

The household zone (used for "today" and the 08:00 reminder hour) is the first admin user's time zone, then the first user's, then UTC.
