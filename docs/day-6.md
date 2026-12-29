# Day 6: Tests, security pass, polish, docs

**Live:** https://atelier-sigma-five.vercel.app · deployed server commit shown at
https://atelier-api-hitxnshu.onrender.com/api/health

## 1. Summary

The project is finished, apart from one check that needs your sign-in (section 10). A fresh
security review of everything since Day 3 found no high-severity issue and no way for a role or a
guest to get more access than it should. It found three medium issues, all about cost or storage
abuse, and eight low ones. I fixed the three medium ones and seven of the low ones, each with
tests. The rest are design choices or small hardening points, listed in section 7.

The client now has unit tests too, so there are 103 automated tests in all. The new security tests
were each checked by breaking the code they protect. Every browser script passes locally through
two instances behind nginx, and live. A broken deploy check that silently skipped client builds
on Vercel was found and fixed.

The docs are complete: a README, an architecture overview with diagrams, the load-test results,
an interview guide and resume bullets.

## 2. What was built

| Work                                                   | Key files                                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Client unit tests (Vitest, jsdom)                      | `client/vitest.config.ts`, `client/src/**/*.test.ts`                                                          |
| Atomic AI token reservation, server-wide cap, IP limit | `server/src/ai/budget.ts`, `server/src/ai/routes.ts`, `server/src/auth/rateLimits.ts`                         |
| Document size cap, distinct token-refusal reason       | `server/src/collab/collab.ts`, `client/src/editor/useCollab.ts`                                               |
| Version pruning and limits, comment limits and rules   | `server/src/history/snapshots.ts`, `server/src/comments/routes.ts`, `server/src/app.ts`                       |
| Delete a document's data with it                       | `server/src/documents/purge.ts`                                                                               |
| Local-only guards                                      | `loadtest/localMongo.ts`, `docker-compose.yml`                                                                |
| Clean shutdown (Hocuspocus `destroy`)                  | `server/src/collab/collab.ts`                                                                                 |
| Polish: closed threads, AltGr, font preload            | `server/src/comments/routes.ts`, `client/src/pages/DocumentPage.tsx`, `client/vite.config.ts`                 |
| Vercel build check                                     | `scripts/vercel-ignore.sh`, `vercel.json`                                                                     |
| Docs                                                   | `README.md`, `docs/architecture.md`, `docs/load-test.md`, `docs/interview-guide.md`, `docs/resume-bullets.md` |

## 3. How it works

**AI allowance as a reservation**

1. Before calling Claude, the request reserves its worst case: an estimate of the input tokens
   plus `max_tokens` (4,096). It does this with one atomic `$inc` on the person's row for the day.
2. If the allowance was already used up before this reservation, the reservation is undone and
   the request gets 429.
3. It then does the same against a server-wide counter in Redis, shared by every instance.
4. When the stream ends, the reservation is swapped for the real usage. A stopped or failed
   stream is charged its input plus an estimate from the text it sent, because the final usage
   figure only arrives at the end of a full stream.

**Document size cap**

The server keeps a running byte count per open document: the stored size, plus every update since.
Past 4 MB, every connection to that document becomes read-only (Hocuspocus checks the flag on
each message), and new connections open read-only. A single message is at most 2 MB, so the
stored state stays well under MongoDB's 16 MB limit.

**Keeping offline copies on token problems**

The server now refuses a bad token with the reason `invalid-token` and anything else with
`permission-denied`. The browser deletes its offline copy only for the second.

**Vercel build check**

`scripts/vercel-ignore.sh` compares the commit being deployed with the last deployed one, and
builds if anything the client depends on changed. If that commit isn't in Vercel's shallow clone,
it builds.

## 4. Design decisions

- **A full document becomes read-only rather than refusing a save.** Refusing a save would lose
  text; read-only keeps everything that's there and says so in the logs.
- **A thread with other people's replies can only be deleted by the owner.** The author can
  resolve it instead. Deleting it would remove other people's words.
- **Replying to a resolved thread returns 409.** The UI already hid Reply there; now the server
  agrees.
- **Ctrl+Alt+M ignores AltGr**, so typing characters on AltGr+M layouts isn't hijacked by the
  comment shortcut.
- **Fonts are preloaded**, so headings don't first paint in a fallback face (the Day 1 shortcut).

## 5. Engineering decisions & tradeoffs

| Decision                            | Instead of                        | Why                                                                                                    |
| ----------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Reserve the worst case, then settle | Check, then add usage after       | Parallel requests can't overshoot. Cost: a long document near the limit is refused a little early.     |
| Character-based token estimate      | Calling the token-count endpoint  | No extra round trip per request. Settling replaces it with the real figure (a shortcut).               |
| Server-wide daily cap in Redis      | Per-person caps only              | New accounts are free, so per-person caps alone don't bound the bill.                                  |
| Byte count from updates             | Encoding the document each change | Encoding on every keystroke is expensive for large documents. The count over-estimates, which is safe. |
| Keep 50 saved versions per document | Keep all                          | Each one is a full copy, and anyone with edit rights can make them.                                    |
| Vitest for the client               | Jest, like the server             | It reads the Vite config and aliases directly; no separate transform setup.                            |
| Hocuspocus `destroy()` on shutdown  | Our own flush                     | It runs the extensions' cleanup, which closes the Redis extension's connections.                       |

## 6. How to test manually (5 minutes)

1. `npm test`: 103 tests, with MongoDB and Redis running.
2. **AI allowance:** with AI on locally, set `AI_DAILY_TOKENS=5000` in `server/.env`, restart, and
   click Summarize twice quickly in two tabs: one is refused with "You've used today's AI
   allowance".
3. **Closed threads:** resolve a thread, reopen it, reply, resolve again.
4. **Thread deletion:** as a commenter, start a thread; have someone else reply; Delete is refused
   with "Others have replied". As the owner, Delete works.
5. **Versions:** saving more than 30 versions in 15 minutes is refused with "Too many versions
   saved".
6. **AltGr:** on a layout where AltGr+M types a character, typing it in a document types the
   character.
7. In DevTools > Network, the page loads three `woff2` fonts as preloads, before the CSS.

## 7. Known issues & shortcuts

**Security review: what was not fixed, and why**

| Finding                                                                                     | Status                                                                                                                                 |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Guests, viewers included, can read the full version history and the workspace's people list | Design choice, kept. Documented in `docs/architecture.md`. A guest-only history (versions after they joined) is in "what I'd do next". |
| `NODE_ENV` defaults to `development`                                                        | Not changed. `render.yaml` and the Dockerfile set `production`. Requiring it explicitly would break `npm run dev` without a `.env`.    |
| Any client can set `X-Request-Id`                                                           | Kept. The pattern blocks log injection; a forged id only confuses correlation.                                                         |
| `maxRole` in `shared/src/roles.ts` is unused                                                | Left in place, with its test.                                                                                                          |
| The signal bus's document-id pattern has no test that can fail                              | Breaking the pattern changes nothing observable: a malformed id can't match an open document. It stays as an extra check.              |
| An open socket survives its link's expiry until it reconnects                               | From Day 3, unchanged.                                                                                                                 |

**Fixed from the review:**

- The AI budget race.
- Stopped and failed streams charged nothing.
- No server-wide cap and no per-network limit.
- Unbounded versions and document size.
- The log flood from document names.
- Comment deletion rules.
- No comment rate limit or list cap.
- Leftover data after deletes.
- The load test's local-database check.
- Compose ports on all interfaces.
- Offline copies deleted on token errors, and logout skipping cleanup on failure.
- The document-tag escape for other spellings.

**Other**

- **Real-Claude streaming has not been run.** Claude is billed per request, so the live demo uses
  Gemini's free tier instead (see "Added after the report"). The Claude path is covered by tests
  with a fake model only.
- **Shortcut: token estimates.** A reservation and a stopped stream's output are estimated from
  character counts.
- **Shortcut: the comment list returns the newest 1,000**, without paging.
- **Rate limits behind Vercel: rechecked.** Most requests through Vercel and direct requests from
  the same machine shared one counter, so Render sees the visitor's IP, not Vercel's. A few
  requests landed in separate small buckets, by both routes, which points at this machine
  alternating between IPv4 and IPv6. That last part is likely, not proven.
- **`npm audit`: 0 issues in production dependencies.** The 18 moderate dev-only ones are in Jest's
  `glob`/`minimatch` chain, and the only fix is Jest 30, a breaking change. Left as is.
- **Docker compose and the Dockerfile were never built** on this machine.
- The landing page and document page bundles were not re-measured today.
- Live tests leave `@example.com` accounts in Atlas, and local runs leave `@loadtest.invalid`
  accounts in the local database only.
- Day 2 step 8 (a Render redeploy mid-session) is still not done by you.
- From Day 1: the old Upstash password was printed in Render's build logs during early deploys.
  Reset it if you haven't.

## 8. Interview prep

**Q: What did the security review find, and how did you decide what to fix?**
No access-control hole: every route and the socket check the same `can()`. The real issues were
abuse: the AI allowance could be overshot by parallel requests, a stopped stream cost nothing,
anyone with edit rights could fill storage with versions or one huge document. I fixed anything
with a concrete exploit, each with a test that fails on the old code. I kept things that were
design choices (guests see history) and wrote them down instead.

**Q: How do you know your tests test anything?**
For each new security test I broke the code it protects (allowed readers into AI, removed the
reservation check, the server cap, the per-network limit, the size cap, the token reason, the
thread rule, the resolved-thread rule, the purge, two signal-bus checks, two redactions) and
checked the test failed. Two survived at first. Header redaction had no test that could fail,
because the serializer never logs headers. I added one that logs raw headers directly. The other
was the signal bus's document-id pattern, where a malformed id behaves the same either way, so I
kept the check and said so.

**Q: Tell me about a bug in your deploy pipeline.**
Vercel's skip-build check compared only the last commit with its parent. One push had client
changes in earlier commits and a docs-only last commit, so Vercel skipped the build and the live
site stayed old. I changed it to compare with the last deployed commit. That then failed the
deployment, because Vercel's clone is shallow and the old commit wasn't there: git exited 128,
and Vercel treats anything but 0 or 1 as an error. Now it's a script that builds in every uncertain
case. I reproduced both failures in a 10-commit shallow clone before pushing.

**Q: Why not make the AI allowance exact?**
Exact needs the token count before the call and the output count before it's generated. The
reservation takes the worst case up front, so the only error is in the safe direction, and
settling corrects it within a request.

## 9. Commits made today

```
9d8e8bc test(client): vitest for streaming, AI insert, anchors and local copies
867c96f chore: polish (closed threads refuse replies, AltGr typing, font preload)
ab57bd5 fix(server): reserve AI tokens up front, charge stopped calls, cap the whole server
b7fe37b fix: cap document size, keep offline copies on token errors, bound refusal logs
5e86d83 fix(server): limit versions and comments, protect replies, delete a document's data with it
492ad43 fix: stricter local-only checks for the load test database and compose ports
8a35af3 fix(server): shut collaboration down with Hocuspocus destroy, closing Redis sync
1905877 test(server): redaction also covers headers logged directly
c2df3e4 docs: load test results
6c9c550 docs: README, architecture, interview guide and resume bullets
461cc68 fix: build the client when any pushed commit touched it, not only the last
00fc8e7 fix: Vercel skip check builds whenever the last deployed commit is not in the clone
```

**Checks run:**

- Format, lint and typecheck pass in every package, and the full build passes.
- **103 automated tests pass:** 7 shared, 86 server, 9 client, 1 load test.
- **Mutation checks:** 13 deliberate breaks of security code. 11 were caught at first, one more
  after a new test, and one can't be observed (section 7). A 14th attempt broke the syntax rather
  than the logic, so I don't count it.
- **Load test:** 4 runs, all connected, converged and saved (`docs/load-test.md`).
- **Browser, locally, through nginx and two instances:**
  - day5: 4 checks (AI steps skipped);
  - e2e: 18/18;
  - day2: 14/14;
  - day3: 21/21;
  - day4: 36/36.
- **Live, on the deployed app:** day5 4/4 (no AI), day3 21/21, day4 36/36. No page errors
  anywhere.
- **CI** passed on `6c9c550`. Render serves `6c9c550` (later commits touched only Vercel files).
  Vercel serves the build with the font preloads, after `00fc8e7`.

## Added after the report: Gemini as a second AI provider

You wanted the AI working on the live site for free. Claude has no free tier, so Gemini was added
behind the same interface.

- **What changed.** `server/src/ai/provider.ts` chooses the model: `AI_PROVIDER` if set,
  otherwise Claude if it has credentials, then Gemini. `server/src/ai/gemini.ts` streams from
  `gemini-3.5-flash-lite` (`GEMINI_MODEL`) with low thinking. Thinking tokens count as output,
  and a safety finish or a blocked prompt is a refusal. Permissions, reservations, rate limits,
  streaming and logging are unchanged. `/api/health` and `/api/ai/usage` now report the provider.
- **Privacy note.** On Google's free tier, Google may use prompts to improve its products. The AI
  menu says so whenever Gemini is in use.
- **Shortcut: the model choice.** `gemini-3.8-flash` didn't answer within 90 seconds on this key
  on 2026-12-30, so the default is `gemini-3.5-flash-lite`, which answered in 1.4 seconds. The
  free tier's request limits weren't in the docs I read, so none are quoted here.
- **Bug found by the real run.** The inserted "Summary" heading was an h3 directly under the
  page's h1, which axe flagged. It is now an h2.
- **Tests.** 8 new (provider choice, reading Gemini's stream, refusals, aborts, errors), all with a
  fake SDK. Five deliberate breaks of the new code were each caught. 111 tests passed at that
  point: 7 shared, 94 server, 9 client, 1 load test.
- **Real run, locally against Gemini:** day5 17/17 with AI. Summarize finished in 1,086 ms and
  Continue writing in 3,993 ms on the second run (1,630 ms and 1,050 ms on the first). The
  logged usage per request was 127–218 input tokens and 48–93 output tokens. No page errors, and
  the key appears nowhere in the logs.
- **Bug you found: summaries in the wrong language.** "Write in the same language as the
  document" made Flash-Lite answer an English document in Portuguese, then Spanish, twice in a
  row (the name "Ana" was enough). Both actions now spell the rule out: the language most
  sentences are in, names don't count, English when unsure. Measured afterwards: 34 of 34
  answers in the document's language (English and French tested; 3 more requests got Google
  "busy" errors). A test checks both actions send the rule. **112 tests pass** now (95 server).
- **Live, on the deployed app (`abaf258`):** `/api/health` shows `"aiProvider":"gemini"`, and
  day5 passes 17/17 with AI. Summarize finished in 2,168 ms and Continue writing in 7,970 ms.
  No page errors.

## 10. What's left for you

1. **Reset the Upstash password** if you haven't since Day 1. The old one was printed in Render's
   build logs. Then update `REDIS_URL` in Render.
2. Day 2 step 8 (a Render redeploy mid-session), if you still want it checked.
3. Optional: to use Claude instead of Gemini, add `ANTHROPIC_API_KEY` in Render (it is billed per
   request). Claude wins automatically when both keys are set.
