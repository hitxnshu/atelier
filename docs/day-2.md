# Day 2: Real-time core

**Live:** https://atelier-sigma-five.vercel.app · collaboration server:
`wss://atelier-api-hitxnshu.onrender.com/collab`

## 1. Summary

Documents now have a real editor, and several people can write in the same document at the same time.
Every edit reaches the others within about a second, and all windows end up identical. Edits are
saved to MongoDB 2 seconds after the last keystroke (at most every 10 seconds while typing), and
saved immediately when the server shuts down. Going offline keeps your edits; they merge when you
reconnect. Viewers and Commenters get a read-only editor, and the server refuses their edits too.

## 2. What was built

| Feature                                                        | Key files                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------- |
| Hocuspocus collaboration server with JWT and role check        | `server/src/collab/collab.ts`                                  |
| WebSocket wiring on `/collab` (origin check, keep-alive pings) | `server/src/collab/socket.ts`                                  |
| Debounced saving to MongoDB, flush on shutdown                 | `server/src/collab/collab.ts`, `server/src/index.ts`           |
| Collaboration tests (5)                                        | `server/test/collab.test.ts`                                   |
| Shared document connection in the browser                      | `client/src/editor/useCollab.ts`                               |
| TipTap editor bound to Yjs                                     | `client/src/editor/Editor.tsx`, `client/src/editor/editor.css` |
| Formatting toolbar                                             | `client/src/editor/Toolbar.tsx`                                |
| Connection status pill                                         | `client/src/editor/StatusPill.tsx`                             |
| Focus mode                                                     | `client/src/lib/focus.ts`, `client/src/app/Shell.tsx`          |
| Fresh tokens for every reconnect                               | `freshToken()` in `client/src/api/client.ts`                   |
| Auto-retry while the server wakes up                           | `client/src/app/Session.tsx`                                   |
| Production collab address                                      | `client/.env.production`                                       |
| Recovery when a deploy happens under an open tab               | `client/src/main.tsx`                                          |
| Deploys only where the change is                               | `render.yaml` (`buildFilter`), `vercel.json` (`ignoreCommand`) |

## 3. How it works

**Opening a document**

1. The page asks `freshToken()` for an access token. If it has less than a minute left, the page
   refreshes it first.
2. The browser opens a WebSocket straight to Render at `/collab`. Vercel can't forward WebSockets,
   so this one connection skips it.
3. The server checks the `Origin` header, then Hocuspocus calls `onAuthenticate`:
   - It verifies the token.
   - It loads the document and its workspace, and finds the user's role.
   - It refuses non-members.
   - It marks Viewers and Commenters as read-only.
4. Hocuspocus loads the saved Yjs state from MongoDB (`ydocState`) and sends it to the browser.

**Typing**

1. The keystroke changes the local Yjs document first, so typing never waits for the network.
2. The provider sends that small change (a Yjs "update") to the server.
3. The server applies it to its copy and forwards it to everyone else in the document.
4. Each browser merges it. Yjs gives every character a unique id and records what it was typed
   next to, not a position number, so edits made at the same moment always merge the same way
   everywhere.
5. 2 seconds after the last change (or 10 seconds into continuous typing), the server saves the
   merged state to MongoDB.

**Going offline**

1. Edits keep applying to the local document, and the pill says "Offline · edits will sync".
2. On reconnect, the browser and the server exchange summaries of what each has. Each sends only
   what the other is missing, and Yjs merges the two.

## 4. Design decisions

- **The editor is the page.** Serif body text (19px, generous line height) on the same 720px
  measure as the title. No visible editor box, just paper.
- **Floating glass toolbar.** It sticks to the top while you scroll, with a blurred background
  because it floats. Active buttons switch to ink on paper, so state is clear without colour.
- **Drawn icons.** The list icons are SVG lines, not typed characters, so screen readers announce
  only the button name.
- **Status pill.** A coloured dot and a short label: "Saved", "Saving…", "Reconnecting…", "Offline ·
  edits will sync". Labels slide in and out instead of fading, so they're always fully readable.
  Screen readers hear changes politely (`aria-live`).
- **Focus mode.** Typing fades the sidebar, header and toolbar to nothing over 500ms. Moving the
  mouse brings them back; small jitters don't count. Keyboard focus inside the chrome also brings it
  back, so keyboard users are never stranded.
- **Calm waiting.** If the server is asleep, the "waking up" screen now retries by itself every 5
  seconds.

## 5. Engineering decisions & tradeoffs

| Chose                                                      | Instead of                     | Why                                                                                                                                       |
| ---------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Hocuspocus inside the existing server, on `/collab`        | A separate collab service      | One Render service, one port, one deploy. The cost: the API and collaboration scale together until Day 5.                                 |
| Our own `ws` wiring, using Hocuspocus's `handleConnection` | Hocuspocus's built-in `Server` | It shares the Express HTTP server and lets us check `Origin` before upgrading. The cost is about 40 lines of glue.                        |
| Read-only enforced on the server today                     | Waiting for Day 3              | Hocuspocus refuses updates from read-only connections. Without it, a Viewer could write by skipping the UI.                               |
| Debounce 2s, max 10s, plus a flush on shutdown             | Saving on every change         | Far fewer database writes. Losses are limited to a hard crash within those 10 seconds. A normal restart (SIGTERM) saves everything first. |
| Whole-document snapshot in `ydocState`                     | An append-only update log      | Simple and fast to load. Version history (Day 4) adds snapshots on top.                                                                   |
| The token is a function                                    | A fixed token                  | Every reconnect, even hours later, sends a token that is still valid.                                                                     |
| Title stays a REST field                                   | Putting the title in Yjs       | It's already built and tested. The cost is that two people renaming at the same moment means last save wins.                              |
| Each host redeploys only for its own code                  | Redeploying both on every push | A Render redeploy restarts the API and drops every open editor connection. Client-only commits no longer cause one.                       |

## 6. How to test manually (5 minutes)

1. Open the live site, log in, and open a document. The pill should say **Saved**.
2. Open the same document in a second browser window (or a private window as a second member).
   Type in both at once: both windows show the same text within a second.
3. Use the toolbar: make a heading, a list and a checklist. The other window updates.
4. Keep typing in one window: the sidebar and header fade. Move the mouse: they come back.
5. In one window, open DevTools → Network → choose **Offline**. The pill says "Offline · edits will
   sync". Type in both windows, switch back to **No throttling**: both windows merge.
6. Reload both windows. Everything is still there, because it was saved on the server.
7. Add a member as **Viewer** and open the document as them. There's no toolbar, and typing does
   nothing.
8. **Restart test:** in Render, click **Manual Deploy → Deploy latest commit** while a document is
   open. Type a sentence just before the switch-over. The pill shows "Reconnecting…", then "Saved",
   and the sentence is still there after a reload.

## 7. Known issues & shortcuts

- **Not yet tested by me on Render:** a redeploy in the middle of a session. The flush on shutdown
  is proven by a Jest test, and a local restart kept everything. Step 8 above checks it live.
- **Shortcut:** offline edits live only in the open tab. Closing or reloading the tab while offline
  loses them. Saving them in the browser (y-indexeddb) comes on Day 4.
- **Shortcut:** if two people start typing in a brand-new, empty document at the same moment, each
  may get their own first paragraph. Nothing is lost, but the order of those two paragraphs is
  arbitrary.
- After a long outage, a tab can take up to about 30 seconds to reconnect, because the provider
  waits longer between each retry. The pill says "Reconnecting…" meanwhile.
- An open connection stays authorized after the access token expires, or after a member is
  removed, until it reconnects. Day 3 adds instant disconnection on removal.
- No live cursors or presence avatars yet (Day 3). Commenters can read but can't comment yet
  (Day 4).
- Hocuspocus prints refused connections with `console.error` (only the reason, never the token),
  outside our pino logger.
- The editor code adds 179 KB (gzipped) but only loads on document pages. The landing page bundle
  is unchanged.
- A tab that was open during a Vercel deploy used to go blank when it opened a new page (its old code
  chunks were gone). It now reloads once and continues. Found by the live test, fixed, and checked
  with a simulated deploy.
- `buildFilter` in `render.yaml` only takes effect once Render syncs the Blueprint. If a client-only
  commit still redeploys the API, open the Blueprint in Render and click **Sync**.
- Locally, MongoDB and Redis still run from `D:\dev-tools\atelier-services` (C: has about 4 GB
  free).

## 8. Interview prep

**Q: Two people type at the same spot at the same moment. What happens?**
Each edit becomes a Yjs update with a unique id (client id plus counter), recording which items it
sits between, not a position number. When both arrive, every replica orders the two inserts the
same way, using the client ids as the tie-breaker. So every browser and the server end with
identical text, without a central lock. The server is just another replica (see the comment at the
top of `server/src/collab/collab.ts`). Our Jest test inserts at position 0 in two clients in the
same tick and checks that both converge.

**Q: How do you stop a Viewer from editing through a hand-made WebSocket client?**
The UI hiding the toolbar is only for convenience. In `onAuthenticate` the server finds the role
from the workspace and sets `connectionConfig.readOnly` for roles that can't `document:update`.
Hocuspocus then refuses that connection's sync updates before they reach the document. A Jest test
has a Viewer insert text and checks that it never reaches the owner or MongoDB.

**Q: Why debounce saves, and what happens on a restart?**
Saving on every keystroke would mean many database writes per second while typing. The server saves
2 seconds after the last change, and at least every 10 seconds during continuous typing. On SIGTERM
(how Render stops a server), `flushCollab` runs every pending save immediately and waits for the
documents to unload before MongoDB disconnects. A test uses a 60-second debounce and checks that the
edit is in MongoDB right after shutdown.

**Q: How does the WebSocket know who you are, given that it doesn't send cookies to Render?**
The browser sends the same 15-minute access token the REST API uses, inside Hocuspocus's
authentication message. The token is a function (`freshToken`), so every reconnect gets a valid
one, refreshing it first if needed. The server also checks `Origin`, so other websites can't open a
socket from a visitor's browser.

## 9. Commits made today

```
8648af9 feat(server): hocuspocus collab server with JWT and role auth, debounced mongo persistence
ae4d6bb fix(client): keep retrying while the server is waking up
ebdcf2d feat(client): tiptap editor with yjs collaboration, toolbar, status pill and focus mode
99d5000 fix(client): commit the production collab URL
2108d8e fix(client): slide status pill labels instead of fading them
c56dea3 fix(client): reload once when a deploy removes the code chunks an open tab needs
8cfa06e chore: only redeploy the API for server changes, and the client for client changes
```

The plan listed 4 feature commits. Auth and persistence turned out to be one unit of code, and so
did the editor and its toolbar, pill and focus mode, so they became 2 feature commits. The other 5 (four fixes and
a deploy change) came out of testing locally and on the live site.

## 10. Tomorrow's prerequisites

- Do step 8 of the manual test (a Render redeploy mid-session) and confirm nothing is lost.
- The live site is healthy: `/api/health` shows `{"mongo":true,"redis":true}`, and a document shows
  **Saved**.
- Locally: MongoDB and Memurai running from `D:\dev-tools\atelier-services`; `TEMP`/`TMP` and
  `npm_config_cache` pointed at D:. Free up C: if possible (about 4 GB left).
- Day 3 builds on `collab.ts`: awareness (live cursors and avatars), instant disconnection when a
  member is removed (`closeConnections` for that user), share links, and the raw-WebSocket Viewer
  test.
