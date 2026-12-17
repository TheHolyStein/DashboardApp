# Plants (`plants`)

Shared household plant care. Each plant has a name, location, a watering interval (days), an optional fertilizing interval (0 = never) and notes.
"Watered" / "Fertilized" record who did it and when; "Undo last" removes the most recent event. Status per plant: due in N days, due today,
overdue by N days (overdue first), counted in local days of the household time zone.

- Tile: plants needing water today (or overdue) with one-tap "Watered" buttons at edit level; otherwise "All plants are happy".
- Detail: all plants, add / edit / delete, history of the last 50 events.
- Daily reminder notification (once per local day, from 08:00) listing plants that need water.
- Provides `dated.items` (next watering day per plant; overdue plants show on today).

Admin config: `timeZone` (IANA name, default empty = the first admin user's time zone, else `UTC`; an invalid name falls back the same way). No per-tile settings.
