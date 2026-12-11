# CalDAV client checklist (manual)

To be done with the human on real devices against the Futro, using the tailnet URL and an app password. Nothing below has been verified yet: every result cell is empty on purpose. The request fixtures in `fixtures/` are hand-written from the documented behaviour of each client, not recordings.

Mark each cell with pass/fail and a date. Every deviation becomes a failing test built from the captured request, then a fix, then a re-run.

| Check | iOS Calendar | DAVx5 | Thunderbird |
|---|---|---|---|
| Account added; calendars discovered | | | |
| Personal and a shared calendar both listed | | | |
| Create a single event on the device, it appears on the web | | | |
| Create on the web, it appears on the device | | | |
| Edit on the device, web shows it | | | |
| Edit on the web, device shows it | | | |
| Move an event (change date and time) on the device | | | |
| Delete on the device, gone on the web | | | |
| Delete on the web, gone on the device | | | |
| Weekly event created on the device | | | |
| Edit one occurrence only | | | |
| Edit "this and future" | | | |
| Delete one occurrence | | | |
| All-day event, both directions | | | |
| Event in another time zone, both directions | | | |
| Title with `@handle`: todo request appears (check the todo list) | | | |
| Title with `!remind 30m`: reminder arrives | | | |
| Read-only share cannot be edited (client refuses or server answers 403) | | | |
| Subscription calendar cannot be edited | | | |
| Private event of another user does not appear | | | |
| Device offline for a day, then sync catches up | | | |
| Stale edit (change on web and device, device saves later): no data loss, client re-reads | | | |

Notes:

