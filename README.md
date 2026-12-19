# Alcovia tool layer

An HTTP service with eight permission-checked tools for the Alcovia assistant. Built with Node 22+, Express, Zod and the supplied JSON data. No UI or live model connection is required.

## Run

```bash
npm ci
npm start       # http://localhost:3000 (or set PORT)
npm test
```

`POST /tools/<tool_name>` accepts `{ "caller_id": "P007", "role": "parent", "args": {} }` and returns the assignment's success or error envelope. `GET /tools` publishes the eight tool descriptions and argument schemas. `POST /reset` reloads `data/` and clears `actions_log.jsonl`. Successful actions are logged locally and changes are visible to later calls in the running process.

## Design and data findings

Each tool has one description, Zod schema and handler; the same registry publishes schemas and validates calls. Caller scope is centralised: teens can act for themselves, parents for linked children, and coaches for assigned students. Responses use explicit field projections. Private contact details and internal session notes are never returned.

The data mixes UTC and `+05:30` session times, so timestamps are compared as instants using `meta.json` as “now”. One session is marked scheduled although it has already started; upcoming therefore means scheduled and still in the future. Another session is duplicated. Some progress dates use `DD/MM/YYYY`, one progress entry uses a differently-cased student ID, one student has no roadmap or progress entries, and one student name has leading whitespace. The FAQs include conflicting rescheduling and refund answers, internal-only entries, and internal session notes contain text that must not be exposed.

## Assumptions and limits

- A missing student or session is `not_found`; an existing record outside the caller's scope is `forbidden`.
- Missing roadmap data and empty progress or FAQ results are reported as such, never filled with guesses.
- Dates without a timezone are interpreted as Asia/Kolkata. Progress date bounds are inclusive and returned as `YYYY-MM-DD`.
- Duplicate sessions are returned once. FAQs are ranked by whole-word token matches and update date; the newest conflicting answer appears first, and the tool description identifies older duplicates as outdated. Conflicting FAQ rules are not treated as rescheduling constraints because the brief does not define them as action rules.
- Action tools record changes or requests; they do not send messages or notifications. Data is held in memory and reloaded from JSON on reset or restart. The required reset endpoint is unauthenticated; FAQ matching is lexical, and simultaneous session-slot conflicts are not checked.

The tests cover sample calls, normal and refused actions, permissions, private-field protection, validation and date edge cases.
