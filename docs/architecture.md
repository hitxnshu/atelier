# Architecture

ATELIER is a real-time collaborative editor: workspaces of documents that several people edit at
once, with roles, share links, version history, comments, offline editing and AI writing help.
This page explains how the parts fit together and why they are built the way they are.

## Components

```mermaid
flowchart LR
  subgraph Browser
    UI[React app<br/>TipTap editor]
    YD[(Yjs document)]
    IDB[(IndexedDB copy)]
    UI <--> YD
    YD <--> IDB
  end
  subgraph Vercel
    Static[Static client]
    Rewrite[/api rewrite/]
  end
  subgraph API["API server (Render; 1 instance today, N with COLLAB_REDIS)"]
    REST[Express REST<br/>auth, workspaces, documents,<br/>comments, history, AI]
    HP[Hocuspocus<br/>/collab WebSocket]
    Can["can() from shared"]
    REST --> Can
    HP --> Can
  end
  Mongo[(MongoDB Atlas<br/>users, workspaces,<br/>document state, versions,<br/>comments, AI usage)]
  Redis[(Upstash Redis<br/>refresh tokens, rate limits,<br/>revoke and signal bus,<br/>collab fan-out)]
  Claude[Claude API or Gemini API<br/>one provider, chosen by settings]

  UI -- HTTPS --> Rewrite --> REST
  YD -- WebSocket --> HP
  REST --> Mongo
  HP --> Mongo
  REST --> Redis
  HP --> Redis
  REST -- streaming --> Claude
```

| Package    | What it holds                                                                                                                                                               |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared`   | Roles and `can()`, Zod schemas for every request body and socket payload, DTO types. Used by both sides.                                                                    |
| `server`   | Express 5 REST API, Hocuspocus collaboration server, Mongoose models, pino logging.                                                                                         |
| `client`   | React 19 + Vite app, TipTap 3 editor bound to Yjs, Tailwind design system (Nocturne & Ember: ember and lilac accents on plum; Syne, Inter, JetBrains Mono; light and dark). |
| `loadtest` | A Node load test that drives many real Hocuspocus clients against one or more instances.                                                                                    |

## The edit path

```mermaid
sequenceDiagram
  participant A as Ada's browser
  participant S as Hocuspocus
  participant B as Ben's browser
  participant M as MongoDB
  A->>A: keystroke → TipTap → Yjs update (applied locally at once)
  A->>A: y-indexeddb stores the update
  A->>S: update (binary, over WebSocket)
  S->>S: read-only connection? drop it
  S->>B: relay the update
  B->>B: Yjs merges it, TipTap re-renders
  Note over S,M: debounced 2 s (at most every 10 s)
  S->>M: store the full Yjs state
  S->>M: maybe an automatic version
```

**Why Yjs.** Two people typing in the same sentence must end up with the same text without a
central lock. Yjs is a CRDT: every update can be merged in any order and every copy converges.
The project never hand-rolls merge logic. Hocuspocus is the server side of the same protocol: it
authenticates each connection, keeps one Yjs document in memory per open document, relays
updates and stores the state.

**Why the whole state is stored.** `Y.encodeStateAsUpdate` gives one binary that rebuilds the
document exactly. It is stored on the document (`ydocState`) after a 2-second quiet period, or at
least every 10 seconds while people keep typing. On shutdown, `flushCollab` stores every open
document before MongoDB closes.

## Who may do what

```mermaid
flowchart TD
  R[Request or socket] --> T{Valid access token?}
  T -- no --> X401[401 / refused]
  T -- yes --> D{Document's workspace<br/>has this member?}
  D -- yes --> MR[Member role]
  D -- no --> G{Active share-link<br/>guest entry?}
  G -- no --> X404[404 / refused<br/>same as missing]
  G -- yes --> GR[Guest role<br/>read, update, comment only]
  MR --> C{"can(role, action)"}
  GR --> C
  C -- no --> X403[403 / read-only]
  C -- yes --> OK[Allowed]
```

- **One rule, one place.** `shared/src/roles.ts` has the permission matrix and `can()`. The server
  calls it on every REST route (`requireWorkspaceRole`, `requireDocumentRole`) and when a
  WebSocket connects. The client calls it only to hide buttons. Hiding is never the control.
- **Roles.** Owner, editor, commenter, viewer, each including the ones below. Commenters and
  viewers get read-only collaboration connections: Hocuspocus drops their updates before they
  touch the document, whatever the browser sends.
- **Share links.** A link grants a guest role on one document, never owner. Guests can read,
  edit or comment at that role, but cannot delete or share. Membership always wins over a guest
  entry (`documentAccessOf` in `server/src/middleware/requireRole.ts`).
- **Missing and forbidden look the same.** A document you can't read is a 404, not a 403, so ids
  can't be probed.
- **Presence can't be forged.** Clients send only their cursor. The server overwrites `user` on
  every presence entry from the authenticated identity and drops changes to other connections'
  entries.

### Revocation

Removing a member, changing a role or revoking a link takes effect on open sockets at once:

1. The REST route saves the change, then publishes the document ids on the Redis `collab:revoke`
   channel (`server/src/collab/revoke.ts`).
2. Every instance receives it. For each local connection to those documents, it sends a stateless
   "access changed" message, then closes the socket.
3. The browser reconnects at once. The server checks again and refuses, or lets it back in at the
   new role.

The message is sent before closing because Render's proxy held the browser side of a closed
socket open for about 17 seconds (measured on Day 3). A data message gets through; the close frame
did not. Live, the browser was told 338–463 ms after the owner started the request (Day 3).

## Authentication

- A 15-minute JWT access token lives in memory only, never in storage.
- A 7-day refresh token is in an `httpOnly`, `SameSite` cookie. Its id is stored in Redis and
  removed with `GETDEL` when used, so each refresh token works once. Reusing one signs that user
  out everywhere, since it suggests theft.
- Sign-up, login and refresh are rate-limited per IP and per email, in Redis, so the limits hold
  across instances.

## Persistence and versions

| Data          | Where                                          | Notes                                                                                  |
| ------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| Document text | `documents.ydocState` (Yjs binary)             | Capped at 4 MB: past that, connections become read-only, well under MongoDB's 16 MB.   |
| Versions      | `snapshots` (full Yjs state + stats + authors) | Automatic: every 10 min or 300 changes, newest 100 kept. Saved and restore: newest 50. |
| Comments      | `comments`, anchored by Yjs relative positions | Anchors follow the text as people edit around it.                                      |
| Notifications | `notifications`                                | Mentions and replies. The client polls.                                                |
| AI usage      | `aiusages`, one row per person per UTC day     | Input, output, reserved tokens, request count.                                         |
| Sessions      | Redis                                          | Refresh token ids, rate-limit counters.                                                |

**Restore** opens a direct connection to the live document and, in one Yjs transaction,
replaces its content with copies of the old version's nodes. That is an ordinary update, so every
open editor shows the old text at once. The current text is saved first as a restore point.

**Deleting** a document or workspace also deletes its share links, versions, comments and
notifications (`server/src/documents/purge.ts`).

## Offline

y-indexeddb keeps a copy of each open document in the browser, so edits survive closing the tab
while offline. Reconnecting syncs both ways and Yjs merges. A banner says when you're offline
and when you're merging. Local copies are named per user and document, and deleted on logout and
when the server says you no longer have access. A token problem (for example a failed refresh
while the server wakes up) keeps the copy, since it may hold edits that haven't synced.

## Comments

A comment stores Yjs relative positions for the start and end of the selected text, plus the
quoted text. The client turns them back into positions in the live document, so the highlight
moves with edits and disappears if the text is deleted. Mentions are filtered on the server to
people who can read the document, never yourself. When comments change, the server sends a
"comments changed" stateless message to everyone with the document open, on every instance (the
`collab:signal` channel), and their panels refetch.

## AI

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as /api/documents/:id/ai
  participant H as Hocuspocus (live doc)
  participant C as Claude or Gemini
  B->>API: POST {action}
  API->>API: auth, editor rights, Zod, per-person and per-network limits
  API->>H: read the live text
  API->>API: reserve tokens (per person, then server-wide)
  API->>C: stream (claude-opus-5-5 effort low, or gemini-3.5-flash-lite thinking low)
  C-->>API: text deltas
  API-->>B: server-sent events: delta, delta, ..., done
  API->>API: settle the reservation to the real usage
  B->>B: Insert → TipTap JSON → ordinary Yjs edit
```

- **The client sends only the action.** The server reads the text from the live Yjs document, so
  nobody can send text from a document they can't see, and the answer matches the screen.
- **Edit rights only.** Both actions exist to add text. Nothing is written on the server: the
  browser inserts the answer when the person clicks Insert, as their own edit, through the same
  permission-checked connection as their typing.
- **The document is data, not instructions.** It is wrapped in `<document>` tags, with any
  closing tag inside it escaped, and the system prompt says so.
- **Cost controls.** 10 requests a minute per person and 60 per network. A daily allowance per
  person (50,000 tokens by default) and for the whole server (2,000,000). Each request reserves
  its worst case atomically before calling the model, then settles to the real figure, so parallel
  requests can't overshoot. A stopped request is charged for the text that streamed. Closing the
  tab aborts the call.
- **Refusals.** On Claude, the server-side fallback beta (`fallbacks: "default"`) retries a safety
  refusal on a suitable model. On Gemini, a safety finish reason or a blocked prompt counts as a
  refusal. Either way the browser gets an error event, not text.
- **Two providers, one interface.** `server/src/ai/provider.ts` picks Claude or Gemini
  (`AI_PROVIDER`, or whichever has a key, Claude first). Permissions, the reservation, the
  streaming and the logging don't change. Gemini exists so the live demo can run on a free tier.
  A provider that is chosen but has no key means AI is off, never a silent switch.

## Running more than one instance

```mermaid
flowchart LR
  N[nginx<br/>round robin] --> I1[API instance 1]
  N --> I2[API instance 2]
  I1 <-- "updates, awareness,<br/>stateless (pub/sub)" --> R[(Redis)]
  I2 <--> R
  I1 -- "store (Redlock:<br/>one instance wins)" --> M[(MongoDB)]
  I2 -.-> M
```

- With `COLLAB_REDIS=true`, the Hocuspocus Redis extension publishes every update and presence
  change, so editors on different instances see each other. When a document is stored, a Redlock
  lock lets exactly one instance write it and take the automatic version.
- Revocation and "comments changed" use their own Redis channels, so they reach documents open
  only on another instance.
- Rate limits and refresh tokens are already in Redis, so they hold across instances.
- `deploy/nginx.conf` and `docker-compose.yml` (profile `scale`) run two instances behind nginx;
  `scripts/scale-local.mjs` does the same natively. Production runs one instance with
  `COLLAB_REDIS=false`, since one instance doesn't need the fan-out.

## Logging

pino writes JSON lines with the instance id and pid on every line. Each request gets an id
(an incoming `X-Request-Id` if it looks sane, otherwise a UUID), returned in the response header.
4xx responses log at warn, 5xx at error. Auth headers, cookies, request bodies and token fields
are redacted, and share tokens are cut from logged URLs. Collaboration logs connects, refusals
(with the reason, never the token), disconnects and store timings.

## Tradeoffs and shortcuts

- **Single instance in production.** The scale setup is tested locally, not deployed: Render's
  free tier runs one instance.
- **Notifications poll** every 30 seconds rather than being pushed.
- **No full-text search, no images or file uploads.**
- **Pending-authors list per instance.** "Who changed what" between versions is gathered in
  memory on the instance that stores. With several instances, authors whose edits arrived only on
  another instance can be missing from a version's list (a shortcut).
- **Token estimates.** A request's reservation and a stopped request's output are estimated from
  character counts (a shortcut). Settling uses the real counts when the stream ends normally.
- **Guests see history.** Anyone who can read a document, guests included, can open its version
  history and the list of people in the workspace. This is a design choice that might surprise an
  owner who shares a link after deleting text.
- **An open socket survives its link's expiry** until it reconnects (from Day 3).
