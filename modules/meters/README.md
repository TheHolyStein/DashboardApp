# Meters (`meters`)

Shared household utility meters (electricity, gas, water, heat, custom). Everyone with edit access adds readings; everyone sees the consumption.

- Per meter: name, kind, unit, optional price per unit (up to 4 decimals) and monthly base fee.
- Readings: value (up to 3 decimals), optional time (default now), who, "meter replaced" flag. A reading lower than the previous one is rejected (422) unless it is marked as a replacement; a replacement starts a new baseline and no consumption is counted across the swap.
- Consumption is interpolated linearly between readings and split at month boundaries in the household time zone. The detail shows a 12-month chart, month costs, average per day and the yearly projection (last 365 days or what is available, at least one day of data).
- Monthly reminder "Time to read the meters" (09:00 household time, on or after the reminder day, once per month, only while some meter has no reading this month).
- Tile: per meter latest value, age of the latest reading and this month's estimate.

Admin config: `currency` (default EUR), `reminderDay` (1-28, default 1), `timeZone` (empty = first admin's zone, then UTC; invalid falls back the same way).
Prices apply to all history (no price history); changing a price recomputes past costs.
