# ATELIER

A real-time collaborative workspace, a small Notion. Several people write in the same document at
once and see each other's cursors. Workspaces have roles, documents can be shared by link, every
document has a version history you can scrub through and restore, and you can comment, mention
people, keep writing offline, and ask an AI (Claude or Google Gemini) to summarize or continue
your text.

**Live:** https://atelier-sigma-five.vercel.app (the API sleeps when idle on Render's free tier, so
the first request can take up to a minute)

## Features

- **Live editing.** Rich text (headings, lists, quotes, code, links) with everyone's cursor and
  name. Concurrent edits merge without conflicts (Yjs CRDT).
- **Workspaces and roles.** Owner, editor, commenter and viewer, enforced on the server for both
  the REST API and the WebSocket. Removing someone or changing their role takes effect on their
  open editor at once.
- **Share links.** Give a guest editor, commenter or viewer access to one document, with an
  optional expiry. Revoke at any time.
- **Version history.** Automatic and named versions, a scrubber to preview them, and restore,
  which updates every open editor live and can itself be undone.
- **Comments.** Select text to comment, reply, @mention, resolve. The highlight follows the text
  as people edit. A bell shows mentions and replies.
- **Offline.** Keep typing without a connection; edits survive closing the tab and merge when
  you're back.
- **AI.** Summarize a document into bullet points, or continue writing in the same voice,
  streamed from Claude or Gemini, then insert it with one click. Editors only, with daily
  allowances.
- **Scales out.** Run several API instances behind nginx; documents stay in sync through Redis.

## Stack

| Part    | Tech                                                                                                                                 |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Client  | React 19, Vite, TipTap 3, Yjs, y-indexeddb, Tailwind CSS, Zustand                                                                    |
| Server  | Node, Express 5, Hocuspocus 4 (Yjs WebSocket server), Mongoose, Zod, pino                                                            |
| Data    | MongoDB (documents, versions, comments), Redis (sessions, rate limits, cross-instance)                                               |
| AI      | Claude (`claude-opus-5-5`, `@anthropic-ai/sdk`) or Gemini (`gemini-3.5-flash-lite`, `@google/genai`), streamed as server-sent events |
| Shared  | `shared/`: roles and `can()`, Zod schemas, types used by both sides                                                                  |
| Hosting | Vercel (client), Render (API), MongoDB Atlas, Upstash Redis                                                                          |

## Quick start

Needs Node 20.11+ and Docker (for MongoDB and Redis).

```bash
git clone https://github.com/hitxnshu/atelier.git && cd atelier
npm install
docker compose up -d                  # MongoDB on 27017, Redis on 6379 (this machine only)
cp server/.env.example server/.env    # then fill in the two JWT secrets (command in the file)
npm run dev                           # client on http://localhost:5173, API on :4000
```

Open http://localhost:5173, create an account, then a workspace and a document. Open the same
document in a second browser (or a private window) signed in as someone else to see live editing.

**AI (optional).** Set `GEMINI_API_KEY` in `server/.env` (Google AI Studio has a free tier), or
use Claude: sign in with `ant auth login` (the Claude CLI) and set `AI_LOCAL_SIGNIN=true`, or set
`ANTHROPIC_API_KEY`. Without any of these, the AI menu is hidden. The live site runs on Gemini's
free tier, where Google may use the text sent to improve its products; the AI menu says so.

## Scripts

Run from the repository root.

| Command                | Does                                                                    |
| ---------------------- | ----------------------------------------------------------------------- |
| `npm run dev`          | Shared package in watch mode, API with reload, client with hot reload   |
| `npm run build`        | Builds shared, server and client                                        |
| `npm test`             | All tests: shared (node:test), server (Jest), client (Vitest), loadtest |
| `npm run lint`         | ESLint, including accessibility rules                                   |
| `npm run typecheck`    | Strict TypeScript in every package                                      |
| `npm run format:check` | Prettier                                                                |

Server tests need MongoDB and Redis running (`docker compose up -d`).

## Environment

`server/.env` (see `server/.env.example`):

| Variable                                    | Purpose                                                                |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `MONGO_URI`, `REDIS_URL`                    | Databases                                                              |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`   | Token signing, at least 32 characters each                             |
| `CLIENT_ORIGIN`                             | The client's origin, for CORS and the WebSocket origin check           |
| `COOKIE_SECURE`                             | `true` in production (HTTPS-only refresh cookie)                       |
| `TRUST_PROXY`                               | Number of proxies in front, so rate limits see the real client IP      |
| `LOG_LEVEL`, `INSTANCE_ID`                  | Logging                                                                |
| `COLLAB_REDIS`                              | `true` to sync documents across several instances                      |
| `ANTHROPIC_API_KEY`                         | Turns AI on with Claude                                                |
| `GEMINI_API_KEY`, `GEMINI_MODEL`            | Turns AI on with Gemini (model default `gemini-3.5-flash-lite`)        |
| `AI_PROVIDER`                               | `claude` or `gemini`. Unset: Claude if it has a key, otherwise Gemini  |
| `AI_LOCAL_SIGNIN`                           | Development only: use this machine's `ant auth login` instead of a key |
| `AI_DAILY_TOKENS`, `AI_GLOBAL_DAILY_TOKENS` | Daily AI allowance per person, and for everyone together               |

The client calls the API on its own origin (`/api`): Vite proxies it in development and Vercel
rewrites it in production. The WebSocket goes to `/collab` on the same origin in development, and
in production straight to Render through `VITE_COLLAB_URL` (`client/.env.production`), since
Vercel rewrites don't carry WebSockets.

## Several instances and the load test

```bash
npm run build -w shared && npm run build -w server
node scripts/scale-local.mjs --instances 2     # two API instances on :4001 and :4002, nginx on :8080
npm run run -w loadtest -- --editors 60 --seconds 60
```

`scale-local.mjs` needs nginx (`--nginx <dir>`) and takes `--nginx-port` if 8080 is taken. With
Docker, `docker compose --profile scale up --build` runs the same setup in containers (not tested
on the development machine). Results: [docs/load-test.md](docs/load-test.md). With 60 editors on
two instances, an edit reached the other editors in 65 ms at the median and 269 ms at p99, on one
laptop.

## Testing

- **103 automated tests:** 7 shared (roles), 86 server (auth, permissions on every route and the
  WebSocket, share links, revocation, collaboration, scaling, history, comments, AI, logging), 9
  client (streaming parser, AI insert, comment anchors, local copies), 1 load-test guard.
- **Browser checks** (Playwright scripts run locally against the app, not in CI): sign-up to
  editing, roles, share links, revocation, offline, history, comments, AI, with axe accessibility
  checks.
- CI (GitHub Actions) runs format, typecheck, lint, all tests (with MongoDB and Redis services),
  and the build on every push.

## Deployment

Client on Vercel (rewrites `/api` to the API; the WebSocket connects to Render directly), API on Render from `render.yaml`,
MongoDB Atlas and Upstash Redis. Steps: [docs/deploy.md](docs/deploy.md). `/api/health` reports
the database, Redis, whether AI is on, and the deployed commit.

## Docs

- [Architecture](docs/architecture.md): how it works, with diagrams
- [Load test](docs/load-test.md)
- [Interview guide](docs/interview-guide.md) and [resume bullets](docs/resume-bullets.md)
- Daily reports: [1](docs/day-1.md), [2](docs/day-2.md), [3](docs/day-3.md), [4](docs/day-4.md),
  [5](docs/day-5.md), [6](docs/day-6.md)
