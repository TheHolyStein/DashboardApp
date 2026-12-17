# Trivia

A question of the day for the household. Each user answers once per day; the correct answer is revealed only after you answered. A household scoreboard shows correct answers over the last 30 days and the current streak per user (names only, never choices). The detail view lists the last 7 days' questions with their answers (past days only).

- Source: Open Trivia DB (`opentdb.com`, multiple choice). If it cannot be reached, a bundled set of 15 general questions is used, picked by date. A bundled day is replaced by the online question while nobody has answered yet.
- Admin config: `timeZone` (IANA; empty = the first admin's zone, then UTC) defines the day; `category` (Open Trivia DB id, 0 = any); `difficulty` (any/easy/medium/hard).
- Answering is allowed at `view` level (it only writes your own row); there are no edit controls.
- Text from the API is decoded to plain text and never rendered as HTML.
