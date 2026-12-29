# Resume bullets

Pick 3–4. Each number was measured; the source is in brackets so you can answer "how do you know?".

**ATELIER: real-time collaborative editor** · React, TypeScript, Node, Express, Yjs, Hocuspocus,
MongoDB, Redis, Claude and Gemini APIs · [live](https://atelier-sigma-five.vercel.app) ·
[code](https://github.com/hitxnshu/atelier)

- Built a collaborative document editor (a mini Notion) on a Yjs CRDT with live cursors, version
  history with live restore, anchored comments with @mentions, and offline editing that merges
  on reconnect; deployed on Vercel, Render, MongoDB Atlas and Upstash Redis.
- Scaled the WebSocket server horizontally with Redis pub/sub and a store lock; a load test with
  60 concurrent editors on two instances delivered each keystroke to every other editor in 65 ms
  median and 269 ms p99 (80 ms median across instances), with all editors converging and saving
  correctly [docs/load-test.md].
- Enforced a four-role permission model from one shared `can()` function on every REST route and
  on the WebSocket; revoked access reaches the person's open editor in 338–463 ms in production,
  after tracing a 17-second delay to the hosting proxy holding closed sockets open [docs/day-3.md].
- Added streamed AI Summarize and Continue writing (Claude or Gemini behind one interface), limited
  to editors, with atomic token
  reservations against per-person and server-wide daily caps, so parallel requests can't
  overshoot the budget [docs/architecture.md, `server/test/ai.test.ts`].
- Wrote 112 automated tests (permissions on every route and the socket, revocation, multi-instance
  sync, AI limits, log redaction), mutation-checking the security ones; ran a security review that found
  and fixed 3 medium-severity issues (AI cost accounting, the budget race, unbounded storage)
  [docs/day-6.md].

Shorter variant for a one-line project entry:

- Real-time collaborative editor (Yjs, Hocuspocus, React, Node, MongoDB, Redis) with server-side
  permissions, version history, comments, offline sync and streamed AI (Claude or Gemini); 60 concurrent
  editors at 65 ms median latency across two instances.
