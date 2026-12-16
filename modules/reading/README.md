# Reading

Per-user book log: title, author, total pages, current page, status (want, reading, finished, abandoned), rating 1-5 and start/finish dates. Log reading sessions (pages, date); a session advances the current page, starts a book you wanted, and finishes it on the last page. Tile: books being read with progress bars and the yearly goal. Detail: pages per day (30 days), all books, add form.

- Setting: `goal` = books to finish this year (0 = no goal).
- Days are counted in your saved time zone. A session can be logged for today and up to a year back; pages past the end are clamped.
- ISBN lookup (edit level): validates the ISBN-10/13 checksum, then asks `openlibrary.org` for title, author and page count. It only suggests values (plain text, length-capped, no covers); nothing is saved until you add the book.
- Routes under `/api/m/reading/`: `GET overview`, `POST books`, `PATCH books/:id`, `DELETE books/:id`, `POST books/:id/sessions`, `GET lookup?isbn=`.
