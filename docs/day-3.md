# Day 3: Presence, roles, share links

**Live:** https://atelier-sigma-five.vercel.app · deployed server commit shown at
https://atelier-api-hitxnshu.onrender.com/api/health

## 1. Summary

You can now see who else is in a document: their avatars sit in the header, and their cursors show
in the text with a name label in their colour. Owners can share one document through a link (as
Editor, Commenter or Viewer, optionally expiring after 1, 7 or 30 days) and revoke it. People who
join through a link see only that document. When someone is removed, demoted, or loses a link, their
open editor reacts within about half a second: it turns read-only or shows "We can't open this".
A security review of all permission code found 4 medium and 3 low issues, all fixed with tests.

## 2. What was built

| Feature                                                   | Key files                                                                                     |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Guest access rules, `document:share`, presence colours    | `shared/src/roles.ts`, `shared/src/presence.ts`                                               |
| Share links (create, list, revoke, preview, accept)       | `server/src/share/routes.ts`, `server/src/models/ShareLink.ts`                                |
| Guest entries on documents, one access rule for REST + WS | `server/src/models/Document.ts`, `server/src/middleware/requireRole.ts`                       |
| Instant revocation (signal, close, drop, Redis fan-out)   | `server/src/collab/revoke.ts`, `shared/src/collab.ts`                                         |
| Server-stamped presence, bounded cursor data              | `server/src/collab/collab.ts` (`beforeHandleAwareness`)                                       |
| Old index cleanup at startup                              | `server/src/models/migrate.ts`                                                                |
| Token redaction in logs, deployed commit in health        | `server/src/lib/redact.ts`, `server/src/app.ts`                                               |
| Extra rate limits (per-IP login, adding members)          | `server/src/auth/rateLimits.ts`                                                               |
| Live cursors and labels                                   | `client/src/editor/Editor.tsx`, `client/src/editor/cursors.css`                               |
| Presence avatars                                          | `client/src/editor/Presence.tsx`, `client/src/design-system/Avatar.tsx`                       |
| Read-only switch, reconnect on access change              | `client/src/editor/useCollab.ts`, `client/src/pages/DocumentPage.tsx`                         |
| Share panel, join page, "Shared with you"                 | `client/src/app/SharePanel.tsx`, `client/src/pages/JoinPage.tsx`, `client/src/pages/Home.tsx` |
| Tests                                                     | `server/test/share.test.ts`, `server/test/collab.test.ts`, `server/test/closeEatingProxy.ts`  |

## 3. How it works

**Presence and cursors**

1. Each browser publishes its cursor position through Yjs "awareness" (a small, temporary
   who-is-here channel that is never saved).
2. The server's `beforeHandleAwareness` hook rewrites every entry before relaying it. It keeps only
   a size-limited `cursor`, and replaces `user` with the name and colour from the database. So
   nobody can appear under someone else's name.
3. Other browsers draw a caret plus a name flag at that position, and an avatar in the header.

**Sharing a document**

1. The owner picks a role and an expiry, then clicks **Create link**. The server makes a random
   256-bit token, stores only its SHA-256 hash, and returns the raw token once.
2. A visitor opens `/s/<token>`. If they're signed out, they log in or sign up first, then come back.
3. **Join document** adds a guest entry `{userId, role, linkId, expiresAt}` to that one document.
4. Every check (REST and WebSocket) goes through `documentAccessOf()`. Members get their workspace
   role; guests get their link role, limited to read, edit and comment on that document. An expired
   guest entry gives nothing.

**Losing access while the document is open**

1. The owner removes, demotes or revokes. The REST route calls `revokeCollab()`.
2. For each of that person's open connections, the server:
   - sends an "access-changed" message (a Hocuspocus stateless message),
   - closes the socket with code 4003,
   - drops the TCP connection 500ms later.
     The same request goes to other server processes over Redis pub/sub.
3. The browser receives the message and reconnects at once. The reconnect runs `onAuthenticate`
   again with fresh data, so the person is refused or comes back read-only.
4. The page reacts: read-only means no toolbar; refused means the "We can't open this" page.

## 4. Design decisions

- **Cursors:** a 1px caret in the person's colour with a small flag (rounded except the corner
  touching the caret). The flag uses a light mix of the colour, so dark text stays readable. Their
  selection is a 22% tint of the same colour.
- **Colours:** the 8 soft collaborator colours from Day 1. Each person always gets the same one,
  picked from their user id.
- **Avatars:** up to 4 in the header with a ring in their colour, then "+N". They slide in and out
  with Motion.
- **Share panel:** a popover with two selects and one terracotta button. The new link appears once,
  already copied, with a Copy button. Active links show their role, expiry and how many joined.
- **Join page:** one calm card ("Shared with you", the title in Fraunces, the role in plain words).
- **Losing access:** a quiet toast ("You no longer have access to this document") and the same
  empty state used everywhere else.

## 5. Engineering decisions & tradeoffs

| Chose                                              | Instead of                         | Why                                                                                                                                                 |
| -------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Close the socket and let the reconnect re-run auth | Updating access on the open socket | One code path decides access, whether connecting for the first time or after a change.                                                              |
| Send a message before closing                      | Relying on the close frame         | Measured live: Render's proxy held the browser's socket open for about 17 seconds after the server closed or dropped it. Data messages get through. |
| Guest entries on the document                      | A separate guest collection        | Access is read with the document anyway; no extra query per request.                                                                                |
| Membership or link, never both                     | The stronger of the two roles      | Mixing gave "editor, not a guest" for an editor-link viewer member, which could delete the document. The review found it.                           |
| Hash of the token stored                           | The raw token                      | A database leak doesn't leak working links. The cost: a link can't be shown again later.                                                            |
| Server writes `user` into presence                 | Trusting the client's name         | A modified client can't impersonate anyone.                                                                                                         |
| Redis pub/sub for revocation now                   | Waiting for Day 5                  | I built it while chasing the 17-second delay (wrong guess: Render runs one process). Kept, since Day 5 runs two servers.                            |

## 6. How to test manually (5 minutes)

1. Log in as A, open a document. In a private window, log in as B (a member) and open the same
   document. Each sees the other's avatar; click into the text in B and A sees B's labelled caret.
2. As A, click **Share** → Viewer → **Create link**. The link is copied.
3. In a third window (or after logging out B), open the link, sign up, click **Join document**.
   The editor is read-only and the home page lists it under "Shared with you".
4. Back as A, click **Revoke** on that link. The guest window shows "We can't open this" within a
   second.
5. In the workspace Members dialog, change B to Viewer while B has the document open. B's toolbar
   disappears without a reload. Remove B: B sees "We can't open this".
6. Open https://atelier-api-hitxnshu.onrender.com/api/health: `commit` is the deployed commit.

## 7. Known issues & shortcuts

- **Shortcut: cursors jump instead of gliding.** TipTap rebuilds the caret element on every move,
  so CSS can't animate it. Gliding needs a separate positioned layer. Labels do fade in.
- **Shortcut:** an expired link removes guests at their next request or reconnect. An editor that
  is already open stays connected until then.
- No way to remove one guest on their own. Revoking their link removes everyone who joined with it.
- Only owners can share. A share link is shown once.
- The second-check-then-undo in **accept** narrows the revoke race but is not one atomic database
  operation.
- The review noted (unverified) that a revoke landing between a connection's auth and its
  registration could miss it. Not reproduced; the next reconnect would catch it.
- The refresh limit (60 per 15 minutes per IP) and the new per-IP login limit (100 per 15 minutes)
  could affect a large office behind one IP. It already caused one false failure when I ran four
  browser scripts back to back.
- The auth test suite now takes about 72 seconds, because the per-IP test makes 100 login attempts
  and each runs bcrypt.
- Day 2 step 8 (a Render redeploy mid-session) is still not done by you.
- Live tests leave `@example.com` accounts in Atlas.

## 8. Interview prep

**Q: How does a Viewer get stopped if they skip the UI and write raw WebSocket messages?**
At connect, `onAuthenticate` loads the document and the caller's access, and sets
`connectionConfig.readOnly` unless `canOnDocument(access, 'document:update')`. Hocuspocus then
drops update and sync-step-2 messages from that connection. `collab.test.ts` builds the binary
protocol by hand with `lib0` and checks that neither a missing token nor a viewer token can write.

**Q: Someone is removed while they have the document open. What happens, step by step?**
The DELETE route updates MongoDB, then `revokeCollab()` finds their connections. It sends an
"access-changed" message, closes with 4003, and drops the TCP connection 500ms later. It also
publishes to Redis for other processes. The browser reconnects at once; `onAuthenticate` now finds
no access and refuses. Live, the message arrived 338–463ms after the owner started the request
(3 runs).

**Q: Why not just close the socket?**
That was the first version. It worked locally but not on Render: probes showed the browser only
noticed about 17 seconds later, with code 1006, because the proxy held the browser's side open.
I first suspected two server processes and added Redis fan-out; a test with 8 sockets showed they
shared one process. Then a test proxy that swallows close frames reproduced the problem, and the
fix was a message that travels like any other data.

**Q: How are share links kept safe?**
256 random bits, so they can't be guessed; only a SHA-256 hash is stored and looked up. Malformed,
unknown, revoked and deleted-document links all give the same 404. Links can't grant owner. Guests
are limited to that document, and access never mixes link and membership roles. Request logs
replace the token with `[token]`.

## 9. Commits made today

```
8586c5b feat(shared): share permission, guest access rules and presence colours
290808b feat(server): share links, guest access, instant revocation and server-stamped presence
56c93af fix(server): drop the stale unique token index from the placeholder ShareLink schema
97e58aa fix(shared): stamp presence with a hex colour the cursor plugin draws
90186f1 feat(client): live cursors, presence avatars, share links and instant access loss
cbbdea4 fix(server): fan out collab revocation over Redis pub/sub
37c33bc fix(server): drop revoked sockets after the close frame, so proxies cannot hold them open
8ae355e fix(server): close the guest-access gaps found in the Day 3 permission review
e31fc9d fix: tell the browser its access changed with a message, since Render's proxy delays closes
```

3 feature commits; the 6 fixes came from browser tests, live probes and the security review.

**Checks run:** 55 automated tests (7 shared, 48 server), each new security test also checked to
fail on the old code. Browser scripts: Day 3 21/21 locally and live; Day 2 14/14 and Day 1 18/18
locally. Lint, typecheck and build pass; the landing page bundle is unchanged at 125.5 KB gzipped.

## 10. Tomorrow's prerequisites

- Day 2 step 8 (a Render redeploy mid-session) still needs doing by you.
- `/api/health` shows `{"mongo":true,"redis":true,"commit":"<latest>"}`.
- Locally: MongoDB and Memurai running from `D:\dev-tools\atelier-services`; `TEMP`/`TMP` and
  `npm_config_cache` pointed at D:.
- Day 4 builds on the `Snapshot`, `Comment` and `Notification` models already in
  `server/src/models/later.ts`, and on `canOnDocument()` for Commenter+ checks.
