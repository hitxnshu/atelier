# Day 5: Scaling, load test, AI, logging

**Live:** https://atelier-sigma-five.vercel.app · deployed server commit shown at
https://atelier-api-hitxnshu.onrender.com/api/health

Days 5 and 6 were built back to back, and all testing was done once at the end (your request).
So the results in this report come from that final testing pass, after Day 6's fixes. Day 6's
report covers the fixes.

## 1. Summary

ATELIER can now run as several API instances behind a load balancer, with documents kept in sync
through Redis. A load test with 60 simulated editors typing into one document across two instances
delivered each keystroke to every other editor in 65 ms at the median and 269 ms at p99, on one
laptop. Every run converged and saved exactly what the editors had.

Editors can ask Claude to **Summarize** a document into a few bullet points, or to **Continue
writing** in the same voice. The answer streams in as it is written and goes into the document
only when you click Insert. Each person has a daily allowance, shown in the menu.

The server now writes structured JSON logs with a request id on every line and redacts secrets.

## 2. What was built

| Feature                                          | Key files                                                                                                       |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Cross-instance sync (Hocuspocus Redis extension) | `server/src/collab/collab.ts`, `server/src/lib/instance.ts`                                                     |
| Cross-instance signals (comments changed)        | `server/src/collab/revoke.ts`, `server/src/comments/routes.ts`                                                  |
| Two instances behind nginx                       | `deploy/nginx.conf`, `docker-compose.yml` (profile `scale`), `server/Dockerfile`, `scripts/scale-local.mjs`     |
| Load test                                        | `loadtest/run.ts`, `loadtest/localMongo.ts`                                                                     |
| AI Summarize and Continue writing (server)       | `server/src/ai/claude.ts`, `server/src/ai/routes.ts`, `server/src/ai/budget.ts`, `server/src/models/AiUsage.ts` |
| AI menu, streaming preview, insert (client)      | `client/src/ai/AiAssist.tsx`, `client/src/ai/useAiStream.ts`, `client/src/api/client.ts`                        |
| Shared AI schemas                                | `shared/src/schemas/ai.ts`                                                                                      |
| Structured logging                               | `server/src/lib/logger.ts`, `server/src/app.ts`, `server/src/middleware/errorHandler.ts`                        |
| Tests                                            | `server/test/scale.test.ts`, `server/test/ai.test.ts`, `server/test/logging.test.ts`                            |

## 3. How it works

**Several instances**

1. Each instance runs Hocuspocus with the Redis extension when `COLLAB_REDIS=true`.
2. Every Yjs update and presence change on one instance is published to Redis. The other
   instances apply it to their copy and pass it to their own editors.
3. When a document is stored, each instance tries to take a Redlock lock. The one that gets it
   writes MongoDB and takes the automatic version; the others skip. So a version is never saved
   twice.
4. "Access changed" (from Day 3) and "comments changed" go through their own Redis channels.
   They have to reach documents that are open only on another instance, which the extension's
   per-document relay doesn't do.
5. nginx spreads connections round robin. WebSockets need no sticky sessions, since any instance
   can serve any document.

**AI**

1. The browser sends `POST /api/documents/:id/ai` with only `{ "action": "summarize" }` or
   `"continue"`.
2. The server checks sign-in, edit rights, the request shape, the per-minute limits and the daily
   allowance (Day 6 made the allowance an atomic reservation).
3. It reads the text from the live Yjs document, so unsaved edits are included, and wraps it in
   `<document>` tags.
4. It streams the request to Claude (`claude-opus-5-5`, low effort, the server-side refusal
   fallback), and forwards each piece of text as a server-sent event.
5. The browser shows the text as it arrives. Insert turns it into TipTap content (a "Summary"
   heading and bullets at the top, or paragraphs at the end), as an ordinary edit.
6. When the stream ends, the tokens used are added to the person's row for the day.

**Logging**

pino writes one JSON line per event, each with the instance id and pid. Every HTTP request gets an
id and is logged once, at warn for 4xx and error for 5xx. Collaboration logs connects, refusals,
disconnects and store timings.

## 4. Design decisions

- **The AI result is a preview, not an edit.** A summary appears as a card above the document,
  and continued text as a dashed "ghost" block after it. Nothing changes until you click Insert,
  so a bad answer costs nothing.
- **Insert at top for summaries, at the end for continuations.** That's where each belongs, and
  it means no one's cursor position is needed.
- **The allowance is visible.** The menu shows "N of M tokens today", so a refusal later isn't a
  surprise.
- **Stop is always there** while text streams, and closing the tab stops the call on the server.
- **Viewers and commenters see no AI menu.** It would only lead to a refusal.

## 5. Engineering decisions & tradeoffs

| Decision                                       | Instead of                            | Why                                                                                                                    |
| ---------------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Hocuspocus Redis extension                     | Sticky sessions per document          | Any instance serves any document, so instances can be added or lost without moving people.                             |
| Separate Redis channels for revoke and signals | Hocuspocus stateless broadcast only   | Broadcast reaches only documents loaded on an instance. Revocation must reach every socket.                            |
| Redis sync off in production                   | On everywhere                         | Production runs one instance on Render's free tier; the fan-out would only add Redis traffic. One env var turns it on. |
| Native run for the load test                   | Docker compose                        | Docker Desktop's data didn't fit on this machine's system drive. Same binaries and nginx config.                       |
| Server reads the document text                 | Client sends the text                 | Nobody can submit text from a document they can't read, and the answer matches the live document.                      |
| Server-sent events over `fetch`                | WebSocket or polling                  | One request, one stream, ordinary auth and rate limits. `fetch` because `EventSource` can't send a Bearer token.       |
| Low effort                                     | Default effort                        | Short writing tasks; lower effort keeps the wait and the cost down.                                                    |
| `AI_LOCAL_SIGNIN` for development              | An API key on every developer machine | The developer's `ant auth login` sign-in works with no key. The env schema refuses it in production.                   |
| pino with redaction                            | `console.log`                         | JSON lines that log tools can search, a request id to follow one request, and secrets removed by path.                 |

## 6. How to test manually (5 minutes)

1. **Two instances:** `npm run build -w shared && npm run build -w server`, then
   `node scripts/scale-local.mjs --instances 2 --nginx <nginx dir>` (add `--nginx-port 8088` if
   8080 is taken). Start the client with `VITE_API_TARGET=http://127.0.0.1:8080 npm run dev -w client`.
2. Open a document in two browsers as two editors. Type in both; each sees the other. Add a
   comment in one; it appears in the other without a reload.
3. **AI:** run `ant auth login` once and set `AI_LOCAL_SIGNIN=true` in `server/.env` (or set
   `ANTHROPIC_API_KEY`). As an editor, open **AI** in the toolbar, then **Summarize**. The card
   fills in as Claude writes. Click **Insert at top**: the summary appears for the other browser
   too.
4. **AI → Continue writing**, then **Insert**: new paragraphs appear at the end.
5. Click **Stop** while text is streaming: it stops, and the allowance line counts what was used.
6. As a viewer: no AI button.
7. **Load test:** `npm run run -w loadtest -- --editors 60 --seconds 60`. It prints a JSON summary
   and exits 0 only if all editors connected, converged and saved.
8. **Logs:** a request with `X-Request-Id: test-request-1` returns the same id in the response
   header, and the log line carries it.

## 7. Known issues & shortcuts

- **Not deployed with several instances.** Production runs one instance with `COLLAB_REDIS=false`.
- **The compose file and Dockerfile were not built or run** on this machine (Docker wasn't
  running). The native run uses the same nginx config and server build.
- **The load test's 100-editor runs are limited by the load generator**, one Node process that
  fell behind (143–152 keystrokes a second out of about 200 intended). Those latencies are upper
  bounds. See `docs/load-test.md`.
- **Shortcut: who changed what between versions is gathered per instance.** With several
  instances, authors whose edits arrived only on another instance may be missing from a
  version's author list.
- **On Windows, SIGINT ends the native instances without the graceful flush.** It doesn't affect
  saved data in the load test, which checks MongoDB before it ends.
- **AI is off in production** until you add `ANTHROPIC_API_KEY` in Render's dashboard.
- **Real-Claude streaming has not been run yet.** It needs your `ant auth login` on this machine
  (see Day 6, section 10). Every AI test so far uses a fake Claude.
- Notifications still poll every 30 seconds, and the app still can't reload while offline.

## 8. Interview prep

**Q: How do two server instances serve the same document?**
Each keeps its own in-memory Yjs copy. Every update is published to Redis and applied by the
others, and because Yjs updates merge in any order, all copies converge. Only storing needs
coordination: a Redlock lock means one instance writes MongoDB. The test runs two Hocuspocus
servers in one process with editors on each, and checks they converge and the stored state
matches (`server/test/scale.test.ts`).

**Q: What did the load test show, and what didn't it show?**
At 60 editors on two instances, median delivery was 65 ms and p99 269 ms, and crossing to the
other instance through Redis added about 29 ms at the median. At 100 editors the single generator
process couldn't keep up, so those numbers say more about the generator than the servers, which
used under half a core on average. Everything ran on one laptop with no real network in between.

**Q: Why does the server read the document instead of taking the text from the client?**
So the only input is the action. Someone who can edit document A can't ask for a summary of text
they paste from document B they can't see, and the answer always matches the live document,
including edits from the last few seconds that aren't saved yet.

**Q: How do you keep secrets out of logs?**
pino's redaction removes auth headers, cookies, request bodies and any `password`, `token` or
`apiKey` field at any depth. The request serializer logs only method, URL, IP and status, with
share tokens cut from URLs. Errors from the Claude SDK are logged by name and status only, since
the message could quote the request. A test logs real secrets through every path and checks none
appear.

## 9. Commits made today

```
6064d72 feat(server): sync documents across instances with the Hocuspocus Redis extension
9589584 chore: docker compose and nginx for two API instances
68048ee feat(loadtest): seeded multi-editor load test with latency and convergence checks
952bd6b feat(server): AI summarize and continue writing with streaming, limits and token tracking
3cf3454 feat(client): AI menu with streaming preview and insert
bea00d6 feat(server): structured logging with request ids and collab events
feb2b44 feat(server): use the developer's local Claude sign-in for AI in development
```

**Checks run** (in the final pass, after Day 6's fixes):

- The server suites added today pass: scale (2 tests), AI (12 after Day 6's additions), logging (4).
- The load test: four runs, all connected, converged and saved (`docs/load-test.md`).
- Browser, through nginx and two instances: edits both ways, a comment shown live in the other
  browser, and no AI menu for a viewer. Also live on the deployed app.
- The earlier browser scripts all pass through the two-instance setup: 18, 14, 21 and 36 checks.

## 10. Tomorrow's prerequisites

Day 6 followed straight on; see `docs/day-6.md`.
