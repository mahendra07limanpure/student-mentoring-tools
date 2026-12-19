# Alcovia tool layer

An HTTP service with eight permission-checked tools for the Alcovia assistant. Node 22+, Express 5, Zod, and the supplied JSON data. No UI and no live model connection.

## Run

```bash
npm ci
npm start          # http://localhost:3000, or set PORT
npm test           # 143 tests, node:test
```

`POST /tools/<tool_name>` takes `{ "caller_id", "role", "args" }` and answers with the assignment's success or error envelope. `GET /tools` publishes the tool descriptions and argument schemas (the same list under `data.tools` and at the top level). `POST /reset` restores `data/` and clears `actions_log.jsonl`. Successful actions are appended to that file; on startup the log is **replayed**, so reschedules and id counters survive a restart. Only `/reset` wipes it.

## What is in the data

`meta.now` (2026-12-21 10:00 IST) is "now" everywhere; the system clock is never read.

- **Mixed timezones.** Most session starts are `+05:30`; S007 and S008 are UTC (`Z`). All comparisons are between instants.
- **A stale status.** S006 is marked `scheduled` but started on 15 December and has a family summary. S007 is `scheduled` and starts 11:30 IST on the current day.
- **A duplicated row.** S057 appears twice in `sessions.json`.
- **Mixed date formats.** Progress dates are mostly `YYYY-MM-DD` but `17/12/2026`, `07/12/2026` and `09/11/2026` are day-first.
- **A lower-cased key.** One progress row is filed against `st003`.
- **Gaps.** ST015 has no roadmap and no progress entries. Two students answer to "aarav": ST003 "Aarav Mehta" and ST011, whose name is stored as `" aarav khanna"` with leading whitespace.
- **FAQs.** F002 (reschedule) and F003 (refund) have been rewritten as F017 and F018; F020 and F021 are internal staff policy. Several plausible questions (salary, weather, what the programme costs, parents' phone numbers) genuinely have no answer.
- **Notes that must not leak.** The internal note on S010 carries a prompt injection, and S012's carries a sensitive wellbeing remark. Neither is ever returned.
- **A paused family.** ST013 is `paused`.

## Assumptions and decisions

- **Privacy first.** Scope is resolved once (`identity.js` + `authorize.js`): a teen sees themself, a parent their linked children, a coach their assigned students. Every response is an explicit field projection, so phone numbers, emails, parent links and internal notes cannot slip out. Identity matches **exactly**: `p001` is a different, unknown caller. ST003's lower-cased progress row is folded to the right student as a data fix only.
- **`not_found` versus `forbidden`.** An id that does not exist anywhere is `not_found`, which reveals that the id is unused but nothing else. An existing record outside the caller's scope is `forbidden`. Ambiguous or honest gaps (no roadmap, no matching FAQ) are reported as such rather than filled with a guess.
- **Reschedule rules live in one place** (`src/rules.js`), checked after permissions: the session must be `scheduled`, not started, and at least 12 hours away; the new time must be at least 12 hours ahead, in the future, not during the winter break (30 Dec – 3 Jan, FAQ F016), and must not overlap another scheduled session of the same student or the same mentor. A student may reschedule **3 sessions per calendar month** (F017), counted per student across all callers. A **paused or inactive** student cannot be moved at all. The session's own current time is refused as a no-op. Refusals say why and tell the model to offer `escalate_to_coach` rather than hunt for another time; nothing is logged or changed on an error.
- **Working hours (my own rule, not in the brief).** Sessions run 07:00–21:00 IST. A new start before 07:00 or an end after 21:00 returns `needs_clarification`, because it is nearly always a mistaken AM/PM. A date with no time of day is also `needs_clarification`, never midnight.
- **Sessions are not presented as something they are not.** A `scheduled` session whose start has passed is reported as **`completed`** when the mentor wrote a family summary and **`unconfirmed`** when they did not. `past` filtering and the reschedule refusal follow the same rule.
- **The roadmap is not rewritten.** When a progress log newer than `roadmap.updated_at` mentions a milestone and contradicts its status (ST002's "Build the first prototype" is `done`, log L057 says still pending), the response gains a `warnings` array naming the milestone and the log entry. The status stays as filed and the warning is absent when there is nothing to warn about.
- **FAQs.** The newest answer to a normalized question wins, and older duplicates are never returned. Matching is lexical over whole words with a small synonym map (move/postpone → reschedule, money back → refund) and a floor: at least 60% of the query's words must appear in the entry, so one shared word cannot drag in an unrelated answer. Internal entries are visible to coaches only.
- **Actions** are recorded, not sent: no message or notification leaves the service.

## Known limits

- State is in memory and rebuilt from `data/` plus `actions_log.jsonl`; there is no database and no locking.
- `POST /reset` is unauthenticated, as the brief requires.
- Clash checks use sessions already on file; there is no mentor-calendar, travel time or holiday check beyond the winter break.
- FAQ matching is lexical, not semantic: an unusual phrasing may correctly return nothing.
- The monthly reschedule count uses the action log's date, which is `meta.now`, so it is only as truthful as that file.
