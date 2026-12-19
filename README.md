# Alcovia tool layer

Eight permission-checked tools for the Alcovia assistant over the supplied JSON data: Node 22+, Express 5, Zod, no UI.

## Run

```bash
npm ci
npm start          # port 3000, or set PORT
npm test           # 144 tests, node:test
```

`POST /tools/<tool_name>` takes `{ "caller_id", "role", "args" }` and answers with the assignment's envelope. `GET /tools` publishes each schema under both `input_schema` and `parameters`, at `data.tools` and top level. `POST /reset` restores `data/` and clears `actions_log.jsonl`; actions are appended there and **replayed at startup**, so reschedules and counters survive a restart. `meta.now` is always "now".

## What is in the data

- **Mixed timezones:** mostly `+05:30`, but S007 and S008 are UTC (`Z`).
- **Stale status:** S006 says `scheduled` but started 15 December, summary already written.
- **Duplicate row:** S057 appears twice.
- **Day-first dates:** `17/12/2026`, `07/12/2026`, `09/11/2026` in progress logs; one row is filed against `st003`.
- **Gaps:** ST015 has no roadmap or progress entries; two students answer to "aarav" (ST003, and ST011 stored as `" aarav khanna"`).
- **Rewritten FAQs:** F002/F003 are superseded by F017 (12-hour notice) and F018 (pro-rata refund).
- **Internal FAQs:** F020/F021 are staff policy, coaches only.
- **Notes to protect:** S010's carries a prompt injection, S012's a sensitive wellbeing remark.
- **Paused family:** ST013 is `paused`.

## Assumptions and decisions

- **Privacy first.** Scope is resolved once: a teen sees themself, a parent their children, a coach their assigned students. Responses are explicit projections, so phones, emails and notes cannot escape. Identity matches **exactly** — `p001` is an unknown caller; `st003` folds to ST003 as a data fix only.
- **`not_found` versus `forbidden`:** an id that exists nowhere is `not_found` (revealing only that it is unused); an existing record outside scope is `forbidden`.
- **Reschedule rules, all in `src/rules.js`, after permissions:** the session must be `scheduled`, not started and at least 12 hours away; the new time must be 12 hours ahead, must not clash with another scheduled session of the same **student** or **mentor**, and must miss the **winter break** (30 Dec – 3 Jan, F016); at most **3 per student per calendar month** (F017); a **paused** student cannot be moved. Refusals explain why and tell the model to offer `escalate_to_coach`; nothing changes on error.
- **07:00–21:00 IST is my own assumption,** not the brief's: a start before 07:00 or end after 21:00 is `needs_clarification` (usually a mistaken AM/PM), as is a date with no time — never midnight.
- **No false history:** a passed `scheduled` session reports **`completed`** if the mentor wrote a summary and **`unconfirmed`** if not; filtering and refusal agree.
- **The roadmap is never rewritten.** A progress log newer than `roadmap.updated_at` that contradicts a milestone (ST002's "Build the first prototype") adds `warnings` naming the milestone and log entry; absent when there is nothing to warn about.
- **Newest FAQ wins:** when two entries share a normalised question, only the newest (F017, F018) is returned.
- **FAQ matching:** the query's rarest content word must appear in an entry's question, so "how much notice do I need to reschedule" finds F017, while "session" alone finds nothing. Light stemming and synonyms (move/postpone/shift → reschedule, money back → refund) handle phrasing; answers are ranked by matched words. Money words are not synonyms — no FAQ states a price.

## Known limits

- In-memory state rebuilt from `data/` plus the log: no database, no locking.
- `POST /reset` is unauthenticated, as the brief requires.
- Clash checks see only sessions on file: no mentor calendar, no holidays beyond the winter break.
- FAQ matching is lexical: unusual phrasing may return nothing.
