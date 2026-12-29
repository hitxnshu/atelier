# ATELIER

Real-time collaborative workspace (mini Notion), built in 6 days. Read every `docs/day-*.md` at the
start of a session, state which day we are on, and never start the next day until told "next day".

## Rules

- Strict TypeScript; no `any` without a justifying comment.
- Zod-validate every request body and socket payload. Never log secrets.
- ALL permissions are enforced on the server (REST and WebSocket), using `can()` from `shared`.
- Never hand-roll a CRDT. Short WHY comments near sync, permissions and snapshots.
- Tests for auth, permissions and anything security-related. Run them before saying "done".
- Never invent numbers. Label anything simulated, hardcoded or skipped as a "shortcut".
- Commit after each feature. Write `docs/day-N.md` at the end of each day, then stop.

## Decisions

Nocturne & Ember look (ember + lilac on plum, light and dark); Syne + Inter + JetBrains Mono. Server on Render, client on Vercel, MongoDB Atlas,
Upstash Redis. The user does the account logins.

## Commands

`npm run dev | build | lint | typecheck | test` from the root. Mongo and Redis: `docker compose up -d`.
