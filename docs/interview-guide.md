# Interview guide

How to talk about ATELIER: a pitch, the design questions you're likely to get with answers, the
hardest bugs, and what you'd do next. Every number here was measured; where it came from is in
brackets.

## The 2-minute pitch

> ATELIER is a collaborative document editor, a small Notion. Several people type in the same
> document at once and see each other's cursors. It has workspaces with four roles, share links
> for guests, version history with live restore, comments with mentions, offline editing, and AI
> Summarize and Continue writing that streams from Claude or Gemini.
>
> The editor is TipTap on Yjs, a CRDT, so concurrent edits merge without locks. The server is
> Express plus Hocuspocus for the WebSocket side, with MongoDB for documents and Redis for
> sessions, rate limits and cross-server messaging.
>
> The part I'm proudest of is that every permission is enforced on the server, on both REST and
> the WebSocket, from one shared `can()` function, and that revoking access takes effect on open
> sockets in under half a second live. Getting there meant finding that Render's proxy held closed
> sockets open for about 17 seconds.
>
> I scaled it to two instances behind nginx with the Hocuspocus Redis extension and load-tested it
> with simulated editors, measuring how long an edit takes to reach editors on the other
> instance. It's deployed on Vercel and Render with MongoDB Atlas and Upstash Redis.

Have the live app open: https://atelier-sigma-five.vercel.app. Show two browser windows typing,
then remove one person's access and watch their editor lock.

## Design questions

**Why a CRDT and not operational transform?**
OT needs a central server to order every operation and transform them against each other, and
the transform functions are notoriously hard to get right. A CRDT like Yjs makes every update
commutative, so copies converge whatever order updates arrive in. That also gives offline editing
for free: edits made offline are just updates that arrive late. The cost is metadata. A Yjs
document keeps tombstones for deleted content, so it only grows. I cap documents at 4 MB of state
for that reason.

**How do you stop a viewer from editing through a modified client?**
The browser's read-only editor is cosmetic. When a socket connects, the server checks the same
access rule as REST and marks the connection read-only for commenters and viewers. Hocuspocus
then drops every update from that connection before it touches the document. There is a test that
connects a hand-made WebSocket client with a viewer token and sends raw updates, and checks
nothing changes (`server/test/collab.test.ts`).

**What happens when you remove someone who has the document open?**
The route saves the change and publishes the document id on a Redis channel. Every server
instance gets it, sends a small "access changed" message on each affected socket, then closes it.
The browser reconnects at once and the server re-checks: refused, or let back in at the new role.

**Why send a message before closing? Isn't the close enough?**
That was the hard bug (below). Render's proxy kept the browser's side of a closed socket open for
about 17 seconds, so the browser didn't learn about the close. Data messages did get through.

**Where do permissions live?**
In `shared/src/roles.ts`: four ranked roles and the lowest role allowed for each action. The
server calls `can()` on every route and on socket connect; the client imports it only to hide
buttons. Share-link guests are capped to read, update and comment on that one document, and a
link can never grant owner. A document you can't see is a 404, the same as one that doesn't exist.

**How do refresh tokens work?**
The access token is a 15-minute JWT kept only in memory. The refresh token is in an `httpOnly`,
`SameSite=Lax` cookie, and its id is in Redis. A refresh removes the id with `GETDEL`, so each
token works once. If an already-used token shows up, someone has a copy, so all of that user's
sessions are ended.

**How does restore work if Yjs can't go back in time?**
It doesn't go back. The server opens a direct connection to the live document and, in one
transaction, deletes the content and inserts copies of the old version's nodes. That's an
ordinary edit, so every open editor shows it instantly, and the current text is saved first so the
restore can be undone. Applying the old state as an update would do nothing: Yjs would see it as
already included.

**How do comments stay attached to the right words while people edit?**
Each comment stores Yjs relative positions for its start and end: references to specific
characters, not offsets. They resolve to the right place however much text is added before them,
and to nothing if the text is deleted. A client unit test covers both (`anchors.test.ts`).

**How do you scale the WebSocket server horizontally?**
With `COLLAB_REDIS=true`, each instance publishes every Yjs update and presence change to Redis
and applies what the others publish, so editors on different instances converge. Storing uses a
Redlock lock so exactly one instance writes the document and takes the automatic version. Two more
channels carry revocation and "comments changed", because those must reach documents that are
only open on another instance. Rate limits and refresh tokens were already in Redis.

**How do you stop the AI feature from costing a fortune?**
Only editors can use it, 10 requests a minute per person and 60 per network, with a daily
allowance per person and for the whole server. The first version checked "used < limit" and
added the usage afterwards, so ten parallel requests all passed. Now each request reserves its
worst case atomically (estimated input plus `max_tokens`), is refused if the allowance was
already gone, and then settles to the real figure. A stopped stream is charged for what it
streamed, because the final usage only arrives at the end. Closing the tab aborts the call.

**How do you handle prompt injection in the document?**
The client sends only the action; the server reads the text itself from the live document, so
nobody can submit text from a document they can't read. The text goes inside `<document>` tags,
any closing tag inside it is escaped, and the system prompt says the content is data. The output
goes only to the person who asked, and enters the document only when they click Insert, as plain
text through their own permission-checked connection. The worst case is a bad suggestion that the
person can see and discard.

**What would break first under load?**
CPU on the collaboration server: every update is decoded, applied and relayed to everyone in the
document. See `docs/load-test.md` for the measured numbers. Past that, one very large document
is the risk, since one instance must hold it in memory; the size cap bounds it.

## The hard bugs

1. **The 17-second revocation.** A removed member could keep typing for about 17 seconds in
   production, though tests passed locally. I first guessed that a second server process missed
   the revoke, and built Redis pub/sub for it (kept, since scaling needed it later). The real
   cause: Render's proxy held the browser's side of a closed socket open. The fix was to send a
   data message first, which gets through, and have the browser reconnect on it. Live, the browser
   was told 338–463 ms after the owner clicked (Day 3).
2. **Comments that didn't refresh across instances.** "Comments changed" was announced through
   the documents loaded on the local instance, so on two instances it missed people connected to
   the other one. It now goes through its own Redis channel.
3. **The AI budget race and free stopped streams.** Found by the security review at the end:
   parallel requests could overshoot the daily allowance, and a stopped stream was charged zero
   output. Fixed with an atomic reservation (above).
4. **A document that could become unsaveable.** Nothing capped a document's size, and MongoDB
   refuses fields over 16 MB, so a big enough paste would make it unsaveable for everyone. Past
   4 MB, every connection now becomes read-only.
5. **Offline edits wiped by a token hiccup.** The browser deleted its offline copy whenever the
   server refused the socket, including when only the token refresh had failed. The server now
   says "invalid-token" or "permission-denied", and only the second deletes the copy.

## What I'd do next

- Push notifications over the existing socket instead of polling.
- Incremental storage: append Yjs updates and compact them now and then, instead of rewriting the
  whole state.
- Per-document history access for guests (only versions after they joined).
- Run two instances in production behind a load balancer, with the Redis extension on.
- End-to-end tests in CI with Playwright, which today run from a local script.
