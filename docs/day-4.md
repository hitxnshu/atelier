# Day 4: History, offline editing, comments

**Live:** https://atelier-sigma-five.vercel.app · deployed server commit shown at
https://atelier-api-hitxnshu.onrender.com/api/health (`d810567` at the end of today)

## 1. Summary

Documents now have a version history. A version is saved automatically every 10 minutes or 300
changes while people write, and anyone who can edit can also save a named one. A slider and a list
let you step back through versions and preview each one. Restoring changes every open editor at
once, and the current text is saved first so a restore can be undone.

You can keep writing offline. A calm banner says so. Your edits are stored in the browser, so they
survive closing the tab, and they merge with everyone else's when you're back.

Commenters and up can select text and comment, reply, and @mention people. A mentioned person sees
a count on the bell and can jump straight to the comment.

## 2. What was built

| Feature                                                 | Key files                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Snapshots (auto and manual), authors, change stats      | `server/src/history/snapshots.ts`, `server/src/models/Snapshot.ts`                                |
| Version routes, live restore                            | `server/src/history/routes.ts`, `server/src/history/restore.ts`, `server/src/collab/registry.ts`  |
| Comments, replies, mentions, resolve, delete            | `server/src/comments/routes.ts`, `server/src/models/Comment.ts`, `shared/src/schemas/comment.ts`  |
| Notifications (list, unread count, mark read)           | `server/src/notifications/routes.ts`, `server/src/models/Notification.ts`                         |
| Offline copy in IndexedDB, wiped on logout              | `client/src/editor/useCollab.ts`, `client/src/editor/localCopies.ts`, `client/src/api/client.ts`  |
| Offline banner                                          | `client/src/editor/OfflineBanner.tsx`                                                             |
| History panel, scrubber, preview, restore               | `client/src/history/*`, `client/src/editor/extensions.ts`, `client/src/pages/DocumentPage.tsx`    |
| Comment anchors and highlights                          | `client/src/comments/anchors.ts`, `client/src/comments/highlights.ts`                             |
| Comments panel, composer with @-mentions, live refresh  | `client/src/comments/CommentsPanel.tsx`, `Composer.tsx`, `useComments.ts`                         |
| Notification bell                                       | `client/src/notifications/NotificationBell.tsx`, `client/src/app/Shell.tsx`                       |
| Tests                                                   | `server/test/history.test.ts`, `server/test/comments.test.ts`, `server/test/collabHelpers.ts`     |

## 3. How it works

**Versions**

1. Each saved change goes through Hocuspocus's `onChange` hook, which notes who made it.
2. When the server stores the document, it checks whether the last version is older than 10 minutes
   or whether 300 changes have happened since. If so, it saves the full Yjs state as a new version,
   with the list of authors and the characters added and removed, compared with the previous
   version's text.
3. Only the newest 100 automatic versions are kept. Named versions and restore points are kept
   forever.
4. A preview loads that version's state into a throwaway Yjs document and shows it in a read-only
   editor. The live editor stays connected in the background.

**Restore**

1. The server opens a direct connection to the live document, so it works on exactly what everyone
   has open, even while people type.
2. It saves the current text as a restore point.
3. In one Yjs transaction it deletes the content and inserts copies of the old version's nodes.
4. That is an ordinary Yjs update, so every open editor receives it like any other edit. It does
   not "go back in time", which Yjs can't do. Merging the old state would only add it to the new one.

**Offline**

1. Every change goes into the local Yjs document first, and y-indexeddb also writes it to this
   browser's IndexedDB under `atelier:<userId>:<docId>`.
2. Offline, the banner says so, and edits keep landing locally.
3. Back online, the provider and the server swap "what I have" summaries, and each side sends only
   what the other is missing. Yjs merges them. The banner says "merging" until the server confirms,
   then fades away.
4. Logging out deletes this user's local copies. Losing access to a document deletes that copy.

**Comments and mentions**

1. Selecting text and choosing **Comment** (or Ctrl Alt M) turns the selection into two Yjs
   relative positions. Each points at a character by its Yjs id, not its offset, so it stays with
   the same words as people edit.
2. The comment is saved through REST with those positions and the quoted text. The document itself
   is not changed, which is why this works on a Commenter's read-only connection.
3. The server keeps only those mentioned people who can read the document, never the author, and
   creates their notifications (plus one for the parent comment's author on a reply).
4. It then sends "comments-changed" (no content) over the document's live connection. Open pages
   refetch through REST, where access is checked as usual.
5. Each browser turns the positions back into a range and draws a tint over it as a local
   decoration. If the text was deleted, the thread says "The text was deleted" and shows the quote.

## 4. Design decisions

- **One side panel at a time.** History and Comments share the right edge. On wide screens the page
  moves left to make room, so the preview bar and text are never hidden.
- **The preview replaces the editor in place.** It has the same typography and the same width, with
  a status bar naming the version, so it's clear which one you're looking at.
- **Highlights are a terracotta tint with an underline.** The selected thread gets a deeper tint and
  a terracotta border on its card. Resolved threads lose their highlight and fold away under
  "Resolved (n)".
- **The offline banner is calm, not an error.** It explains that nothing is lost, rather than
  warning. It is announced politely to screen readers and doesn't animate under reduced motion.
- **The bell sits by the wordmark**, where people look for an inbox. My first try put it in the
  footer, which squeezed the user's name out and wrapped "Log out" (seen in a screenshot).
- **The @ picker** is a textbox with a suggestion list (arrow keys, Enter or Tab, Escape) and a
  live region that says how many people match. axe rejected `role="combobox"` on a textarea, so I
  removed it.

## 5. Engineering decisions & tradeoffs

- **Restore as a new change**, never by reloading an old state. It costs a full document of updates
  per restore. In return, open editors and offline edits behave normally, and the restore point
  makes it undoable.
- **Full-state snapshots** rather than storing update logs. They are simple and fast to preview,
  and the 100-version cap bounds storage. Not measured: snapshot sizes at scale.
- **Comment anchors as Yjs relative positions, not ProseMirror marks.** A mark would be a document
  edit that Commenters may not make, and would enter everyone's undo history. The tradeoff is that
  when the anchored text is deleted the anchor collapses, so the comment shows "text removed"
  instead of following nearby words.
- **Signal, then refetch through REST**, rather than pushing comment data over the socket. One
  access-checked path for reading comments, and the socket message carries no content.
- **Mentions are filtered on the server** to people who can read the document. Otherwise a mention
  could reveal a document, or its quoted text, to an outsider.
- **The notification list re-checks access** on every read, so losing access hides old
  notifications too.
- **Polling for the unread count** (30 seconds, plus on window focus) instead of a push channel.
  It is simple and enough for now.

## 6. How to test manually (5 minutes)

1. Open a document as an Editor in two browsers. Type in both.
2. **Offline:** in DevTools, set one to Offline. The banner appears. Type, close the tab, set it
   back online and open the document again. Your text is there and merges with the other browser's.
3. **History:** click **History**, name a version, and save it. Type something more. Click the
   version: the preview shows the old text. **Restore this version**, then confirm. Both browsers
   change at once, and "Before a restore by …" appears in the list.
4. **Scrubber:** focus the slider and press the left arrow to step back through versions.
5. **Comments:** add a third person as Commenter. As them, select a word, click **Comment**, type
   `@` plus the first letters of a name, press Enter, then **Comment**. The word is tinted in every
   browser.
6. **Bell:** as the mentioned person, the bell shows 1 (focus the window or wait up to 30 seconds).
   Open it and click the notification. The document opens with that thread selected, and the count
   clears.
7. Reply, then **Resolve** as an Editor. The tint disappears for everyone, and the thread moves
   under "Resolved (1)".
8. As a Viewer: no comment box, no Save version, no Restore.

## 7. Known issues & shortcuts

- **Shortcut: the unread count is polled** (every 30 seconds and on window focus), not pushed.
- **Shortcut: who changed what is kept in memory** until the next version. A server restart forgets
  the authors since the last version (the text itself is safe).
- **Shortcut: above 200,000 characters**, "added" and "removed" are the net change in length, not a
  real diff, to keep saves fast.
- **No reload while offline.** Without a service worker the app itself can't load offline. Edits do
  survive closing the tab, and they return when the document is opened online.
- **A restore while someone is offline** is merged with their offline edits when they reconnect.
  That's correct CRDT behaviour, but they may see a mix of old and new text.
- **Anchors collapse** when their text is deleted. The comment stays, with its quote, but no longer
  points anywhere.
- **Editing a comment** exists in the API (author only) but has no button yet, and adding a mention
  by editing would not notify anyone.
- The server still allows replies to a resolved thread; the UI just hides **Reply** there.
- Ctrl Alt M is AltGr+M on some keyboard layouts, so typing that character would open a comment
  instead.
- The landing page JavaScript grew from 125.50 to 125.82 KB gzipped, because the bell sits in the
  app shell. The document page grew from 184.42 to 191.45 KB gzipped.
- The refresh limit (60 per 15 minutes per IP) stopped one local browser run today after five runs
  in a row. I cleared the limiter's keys in my local Redis only, not live.
- Day 2 step 8 (a Render redeploy mid-session) is still not done by you.
- Live tests leave `@example.com` accounts in Atlas.

## 8. Interview prep

**Q: How does restore work without breaking people who are typing?**
It never replaces the document wholesale. The server opens a direct connection to the live Yjs
document, saves the current state as a restore point, and in one transaction deletes the content
and inserts copies of the old version's nodes. That is a normal update, so it reaches every editor
like a keystroke would, and later edits (including offline ones) merge on top. `Y.applyUpdate` of
the old state would do nothing useful, because CRDT merges only ever add.

**Q: Two people edit offline. What happens when they reconnect?**
Each edit was applied to their local Yjs document and saved to IndexedDB. On reconnect, client and
server exchange state vectors, a summary of which updates each has, and send only what the other
lacks. Yjs merges these the same way on every side, so both end with identical text. The browser
test types different sentences offline in two browsers, closes one tab while offline, and checks
that both end up with the same text, containing all three sentences.

**Q: Why aren't comments marks in the document?**
A Commenter's connection is read-only, so they can't change the document, and marks would also
enter everyone's undo history. Instead each comment stores two Yjs relative positions, which point
at characters by their Yjs id. Each browser maps them back to a range and draws a decoration. The
cost is that deleting the text collapses the anchor, so the UI shows "the text was deleted" with the
original quote.

**Q: Could a mention leak a private document?**
No. The client sends user ids, but the server keeps only those that can read the document, drops
the author, and caps the list at 20. The notifications list is filtered again on every read to
documents you can still read, and the comment routes return 404 without read access. Tests cover an
outsider being mentioned, and a notification disappearing after access is removed.

## 9. Commits made today

```
2d57514 feat(server): snapshots, version history and live restore
a855978 feat(server): threaded comments, mentions and notifications
636d09d feat(client): offline editing with y-indexeddb and the offline banner
7b3c461 feat(client): history scrubber, preview, restore and timeline
d810567 feat(client): comments, mentions and notification bell
```

**Checks run:**

- 68 automated tests pass: 7 shared and 61 server, of which 13 are new today (4 history,
  9 comments).
- Each new permission test was also checked to fail on deliberately broken code: the history role
  checks, the mention reader filter, and the notification access re-check.
- The Day 4 browser script (36 checks) passed locally and live. It covers:
  - the offline merge and the banner;
  - the history preview, live restore and the restore point;
  - the scrubber;
  - Commenter comments with a mention, and the highlight shows live;
  - the bell count, the link opening the thread, and the count clearing;
  - a live reply, and a resolve that removes the highlight;
  - what Viewers and Commenters may not do;
  - axe on the banner, history, comments panel and notifications popover.
- The Day 3 script passed 21/21 locally and live. Day 2 passed 14/14 and Day 1 18/18 locally.
- Day 1 found that the new Comments button made the header scroll sideways at 360px. I fixed it
  before committing.
- Lint, typecheck, Prettier and build pass.

## 10. Tomorrow's prerequisites

- `/api/health` shows `{"mongo":true,"redis":true,"commit":"d810567"}` (or later).
- Day 5 needs Upstash Redis for the Hocuspocus Redis extension, and two server instances behind a
  proxy locally with docker compose. Docker 29.6.2 is installed here; Docker Desktop must be running.
  Until now, MongoDB and Memurai ran as plain processes from `D:\dev-tools\atelier-services`.
- The AI features need an API key, which you add to Render's dashboard yourself. Never paste it in
  chat.
- Day 2 step 8 (a Render redeploy mid-session) still needs doing by you.
