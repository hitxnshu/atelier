# Day 1: Foundation, design system, early deploy

**Live:** https://atelier-sigma-five.vercel.app (client) · https://atelier-api-hitxnshu.onrender.com (API)

## 1. Summary

Atelier now exists end to end and is live. People can sign up, log in, stay logged in across reloads
and tabs, create workspaces, add members with roles, and create, rename and delete documents. The
server checks every permission: a non-member gets 403 on the live site. The client has a design
system, light and dark themes, a landing page with a scripted writing demo, and a command palette.
CI runs format, typecheck, lint, tests and build on every push, and it is green.

## 2. What was built

| Feature                                          | Key files                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------- |
| Monorepo, strict TypeScript, ESLint, Prettier    | `package.json`, `tsconfig.base.json`, `eslint.config.mjs`           |
| Shared roles, permission matrix, Zod schemas     | `shared/src/roles.ts`, `shared/src/schemas/*`                       |
| Environment checked at startup                   | `server/src/config/env.ts`                                          |
| Auth: signup, login, refresh, logout, me         | `server/src/auth/routes.ts`, `tokens.ts`, `requireAuth.ts`          |
| Login rate limits stored in Redis                | `server/src/auth/rateLimits.ts`                                     |
| Role middleware (403 for non-members)            | `server/src/middleware/requireRole.ts`                              |
| Workspaces, members, documents API               | `server/src/workspaces/routes.ts`, `server/src/documents/routes.ts` |
| All 8 data models                                | `server/src/models/*`                                               |
| WebSocket echo (proves Render accepts them)      | `server/src/ws/echo.ts`                                             |
| Server tests (19)                                | `server/test/auth.test.ts`, `server/test/permissions.test.ts`       |
| Design tokens and themes                         | `client/src/styles/tokens.css`, `client/src/lib/theme.ts`           |
| Design-system components                         | `client/src/design-system/*`                                        |
| API client with silent session refresh           | `client/src/api/client.ts`                                          |
| Landing page and live demo                       | `client/src/landing/*`                                              |
| Auth screens, app shell, lists, members, palette | `client/src/pages/*`, `client/src/app/*`                            |
| CI                                               | `.github/workflows/ci.yml`                                          |
| Deploy                                           | `render.yaml`, `vercel.json`, `docs/deploy.md`                      |

## 3. How it works

**Logging in**

1. The user submits the form. The client checks it with the same Zod schema the server uses.
2. The browser sends `POST /api/auth/login` to Vercel, which forwards it to Render. To the browser,
   the API is on the same site.
3. The server compares the password with the bcrypt hash (a slow, salted one-way scramble).
4. It replies with an **access token**, which lasts 15 minutes and is kept only in the page's
   memory. It also sets a **refresh token** in an `httpOnly` cookie, which page JavaScript can't
   read. The refresh token lasts 7 days, and its id is stored in Redis.

**Using the app**

1. Each API call sends `Authorization: Bearer <access token>`.
2. `requireRole` loads the workspace, finds the caller's role, and asks the shared `can(role,
action)`. If the caller isn't a member, it returns 403.
3. When the access token expires, the client calls `/refresh` once (shared across tabs with a
   browser lock). The server deletes the old refresh token's id and issues a new pair. Reusing an old
   refresh token signs the user out everywhere, because it suggests the token was stolen.
4. On reload, the access token is gone from memory, so the app calls `/refresh` on start and the
   cookie restores the session.

## 4. Design decisions

- **Tokens first.** Every colour, radius, shadow and easing lives in `tokens.css` as a CSS
  variable. Tailwind reads them, so a theme switch only changes the variables.
- **Palette.** Warm paper `#FAF8F4` and deep ink `#16151A`, with one terracotta accent: `#A4472A`
  in light mode and `#E08A6B` in dark. Each pair passes WCAG AA contrast, and the scan found 0
  issues.
- **Type.** Fraunces (serif) for headings and document titles, Geist for the interface, Geist Mono
  for small labels. All are self-hosted, so no requests go to font services.
- **Motion.** Short springs with no bounce (320 ms), lists that stagger in, popovers that scale from
  their trigger, and buttons that lift 1px. The theme switch uses the View Transitions API. All
  motion is turned off for people who ask their system to reduce motion.
- **Calm details.** Paper grain texture, a soft glow behind empty states, skeleton shimmer instead
  of spinners, and blurred glass only on the command palette.
- **Fewer downloads.** The app pages are lazy-loaded, so landing page visitors only download the
  landing page.

## 5. Engineering decisions & tradeoffs

| Chose                                                 | Instead of                               | Why                                                                                                                             |
| ----------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Access token in memory plus `httpOnly` refresh cookie | Token in `localStorage`                  | An XSS bug (injected script) can't read either one. The cost is a refresh call on every page load.                              |
| One-time refresh tokens tracked in Redis              | Plain long-lived JWTs                    | Logout and "sign out everywhere" really work. The cost is a Redis lookup per refresh.                                           |
| Vercel forwards `/api` to Render                      | Calling Render directly from the browser | The cookie is first-party and `SameSite=Lax`, which blocks cross-site request forgery. The cost is one extra hop.               |
| npm workspaces                                        | Turborepo or Nx                          | Nothing extra to learn or explain. The builds are small.                                                                        |
| Rate limits stored in Redis                           | In-memory counters                       | Limits still hold with 2 servers on Day 5.                                                                                      |
| Permission matrix in `shared`                         | Separate checks on client and server     | One source of truth. The client only uses it to hide buttons; the server enforces it.                                           |
| Optimistic concurrency on workspaces                  | No concurrency check                     | If two owners demote each other at the same moment, the second save fails (409) instead of leaving the workspace with no owner. |
| Database URLs validated at startup                    | Trusting the drivers                     | A bad `REDIS_URL` once made the Redis client print the password into the logs. Now only the variable's name is shown.           |

## 6. How to test manually (5 minutes)

1. Open https://atelier-sigma-five.vercel.app. If it says "waking up", wait up to a minute: Render's
   free server sleeps when idle.
2. Watch the demo, scroll down, and switch the theme with the half-moon button.
3. Click **Start writing**. Submit the empty form and check that 3 field errors appear. Then sign
   up.
4. Create a workspace, then a document. Rename the document and press Enter.
5. Reload the page. You are still logged in, and the title is saved.
6. Press **Ctrl+K**, type part of the workspace name, and press Enter.
7. In a private window, sign up as a second user. Paste the first user's document URL. It shows
   "We can't open this", because the server returned 403.
8. As the first user, open **Members** and add the second user as **Viewer**. In the private
   window, reload: the document opens, but the title can't be edited.
9. Log out, then reload. You stay logged out.

## 7. Known issues & shortcuts

- **Shortcut:** members are added by the email of an existing account. There are no email
  invitations; share links come on Day 3.
- **Shortcut:** the landing page's two-cursor demo is scripted, not a real Yjs session. It is
  labelled as a preview.
- **Shortcut:** the WebSocket endpoint is only an echo until Hocuspocus arrives on Day 2.
- **Shortcut:** no email verification and no password reset.
- **Shortcut:** workspaces can't be renamed or deleted in the UI yet. The API supports both.
- **Shortcut:** fonts aren't preloaded. They swap in, which can show a fallback font for a moment.
- **Shortcut:** locally, MongoDB and Redis (Memurai) run from `D:\dev-tools\atelier-services`
  instead of Docker, because drive C: was full. `docker-compose.yml` is unchanged and CI uses it.
- Render's free server sleeps after about 15 minutes idle. The first request then takes up to a
  minute.
- Production dependencies have 0 known vulnerabilities. The 18 moderate ones are in dev-only tools;
  that review is planned for Day 6.
- In the live rate-limit check, the spoofed `X-Forwarded-For` headers were ignored, so
  `TRUST_PROXY=1` is right. One request in an early run landed in an unexpected bucket, and I could
  not reproduce it over IPv4. Recheck it on Day 6.
- Earlier deploy attempts printed the old Upstash password in Render's logs. That password should
  be reset, and any old copies of it treated as exposed.
- The Lighthouse score (Performance 93, Accessibility 100, Best Practices 100, SEO 91) was measured
  on a local production build, not on the live URL.

## 8. Interview prep

**Q: Why not keep the JWT in `localStorage`?**
Any injected script can read `localStorage`. Here the access token lives only in memory and expires
after 15 minutes. The refresh token is in an `httpOnly` cookie that scripts can't touch, sent only to
`/api/auth`. See `client/src/api/client.ts` and `server/src/auth/routes.ts`.

**Q: How do you stop a stolen refresh token from being used forever?**
Each refresh token has an id (`jti`) stored in Redis. `/refresh` removes it with `GETDEL`, which is
atomic, so it works exactly once. If someone presents a token whose id is already gone, we assume
theft and delete all of that user's sessions (`consumeRefresh` in `server/src/auth/tokens.ts`). The
client uses a browser lock so two tabs never refresh with the same token at once.

**Q: Where are permissions enforced, and how do you know they hold?**
On the server, in `requireWorkspaceRole` and `requireDocumentRole`. They load the workspace, find the
caller's role, and call `can(role, action)` from `shared`. A document's access always comes from its
workspace. `permissions.test.ts` sends every route as a non-member and expects 403. It also checks
that Viewers can't write, Editors can't manage members, and the last owner can't be removed.

**Q: Why does the client call the API through Vercel instead of Render directly?**
With the rewrite in `vercel.json`, the browser sees the API on the same site. The refresh cookie is
then first-party and can be `SameSite=Lax`, so other sites can't make the browser send it with a
POST. That blocks CSRF without extra tokens, and avoids third-party-cookie blocking.

## 9. Commits made today

```
1f5c99f chore: scaffold monorepo
82345c3 feat(shared): zod schemas and permission matrix
e043bb8 feat(server): auth, role-checked REST API, models and ws echo
8059d99 feat(client): design tokens, theme and design-system components
5b7d8ba feat(client): landing page
d0f7a9c feat(client): auth, workspace and document screens wired to the API
4f3431f ci: format, typecheck, lint, test with mongo and redis, build
568506c chore: deploy config for Render and Vercel
1999ce8 fix(server): validate database URLs at startup so a bad value is never printed
0d35ce8 fix(server): fail fast on startup errors instead of hanging
```

## 10. Tomorrow's prerequisites

- The live site still works: `/api/health` shows `{"mongo":true,"redis":true}`.
- The Upstash password from the early logs has been reset.
- Locally: free space on C: stays above 5 GB. Before running anything, start MongoDB and Memurai from
  `D:\dev-tools\atelier-services` and set `TEMP`/`TMP` and `npm_config_cache` to D:.
- Day 2 replaces `server/src/ws/echo.ts` with Hocuspocus. It will check the access token sent in
  the connection's auth message, and check the user's membership in the document's workspace.
