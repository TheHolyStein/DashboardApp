# Calendar sync (CalDAV)

The calendar module speaks CalDAV, so phones and desktop clients can read and edit the dashboard's calendars. Clients tested against the protocol: Apple Calendar (iOS/macOS), DAVx5 (Android), Thunderbird. Only events are synced (no tasks, no invitations, no free/busy).

## What you need

1. The dashboard's tailnet address, for example `https://dashboard.<your-tailnet>.ts.net`. Phones and PCs must be on the tailnet.
2. An app password. Open the dashboard, Settings, Account, App passwords, create one with a label such as "phone" and copy it once (it is not shown again). Delete it there to cut a device off.
3. Your user name exactly as it appears in the dashboard (the display name, not the @handle). It is the HTTP Basic user name; the app password is the password. Your normal password never works here.

Server URL for every client: `https://<dashboard-address>/dav/` (the shorter `https://<dashboard-address>` also works for clients that look up `/.well-known/caldav`).

## URL layout

| URL | What |
|---|---|
| `/.well-known/caldav` | redirects (301) to `/dav/` |
| `/dav/principals/<handle>/` | your principal |
| `/dav/calendars/<handle>/` | your calendar home; shared calendars appear here too |
| `/dav/calendars/<handle>/<calendarId>/` | one calendar |
| `/dav/calendars/<handle>/<calendarId>/<uid>.ics` | one event |

You can only see your own principal and the calendars you own or that are shared with you. Anything else answers 404.

## Rules clients run into

- Read-only shares and subscription calendars (imported feeds) cannot be changed from a client; the server answers 403 and the client shows the calendar read-only.
- A view-level account cannot write anywhere.
- Private events (`#private` or `CLASS:PRIVATE`) are visible to their creator only; other users' clients never receive them, and an event that becomes private disappears from their devices on the next sync.
- An event may be at most 256 KB, must hold exactly one UID, and its UID must equal the file name (without `.ics`). Clients that name files differently cannot create events.
- Edits carry the event's ETag. If the event changed meanwhile (on the web or another device) the write is refused with 412 and the client re-reads it.
- Commands in titles (`@dani`, `#shopping milk`, `!remind 30m`) work for events created on a phone as well.
- Sync uses sync tokens. If a device was offline so long that more than 10 000 changes happened in a calendar, its token is too old; the server answers `valid-sync-token` and the client does a full resync by itself.
- Clients cannot create, rename, recolour or delete calendars. Do that on the web.

## Apple Calendar (iOS)

1. Settings, Calendar, Accounts, Add Account, Other, Add CalDAV Account.
2. Server: your dashboard address. User Name: your user name. Password: the app password. Description: anything.
3. Next. If iOS asks about SSL, the tailnet certificate is a real one, so this should not appear.
4. Switch on Calendars and save. Your calendars appear under the account.

macOS: System Settings, Internet Accounts, Add Other Account, CalDAV Account, Manual, same values.

## DAVx5 (Android)

1. Add account, "Login with URL and user name".
2. Base URL: `https://<dashboard-address>/dav/`. User name and password as above.
3. After login, give the account a name, then tick the calendars to sync (the "Calendars" tab). Read-only calendars are marked as such.
4. Open any calendar app (for example the system calendar) to see the events.

## Thunderbird

1. Calendar tab, New Calendar, On the Network.
2. Location: `https://<dashboard-address>/dav/calendars/<handle>/` (your handle is the part after the @ in the dashboard). User name: your user name.
3. Thunderbird asks for the password: the app password. Tick "Use Password Manager" if you want it remembered.
4. Choose the calendars to subscribe to.

## Troubleshooting

- "Authentication failed": check that the user name is the display name, the password is an app password, and the account is not disabled. Repeated wrong passwords are rate limited.
- A calendar is read-only: you have a view share, it is an imported feed, or your account has view access only.
- Changes do not show up: pull to refresh; the server only knows what was saved. Compare the calendar's `getctag` (`PROPFIND` on its URL) before and after.
- Duplicate or missing events after a long offline period: remove the account on the device and add it again; nothing is lost on the server.
