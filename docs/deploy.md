# Deploying Atelier

The browser only ever talks to Vercel. Vercel serves the client and forwards `/api/*` to Render.
That makes the API same-origin, so the login cookie is first-party.

## 1. Render (API)

1. New > Blueprint > choose the `atelier` repo. Render reads `render.yaml`.
2. Fill in the three values it asks for:
   - `MONGO_URI`: the Atlas connection string with `/atelier` before the `?`, for example
     `mongodb+srv://USER:PASSWORD@HOST/atelier?retryWrites=true&w=majority`
   - `REDIS_URL`: the Upstash URL that starts with `rediss://`
   - `CLIENT_ORIGIN`: `https://example.com` for now; step 3 corrects it
3. Apply, wait for "Live", then open `<render url>/api/health`.
   It should show `{"mongo":true,"redis":true}`.

If the URL is not `https://atelier-api-hitxnshu.onrender.com`, update it in `vercel.json`.

## 2. Vercel (client)

1. Add New > Project > import the `atelier` repo.
2. Keep the Root Directory as the repo root. `vercel.json` sets everything else. Deploy.

## 3. Connect them

In Render > Environment, set `CLIENT_ORIGIN` to the Vercel URL (with `https://`, no trailing slash).

## Still to check once live

`TRUST_PROXY` is how many proxies Express trusts when reading a visitor's IP address. `1` cannot be
spoofed, but may make all visitors look like one IP, so they would share one rate limit. Compare it
with a real `x-forwarded-for` header in the Render logs, then adjust.

## What triggers a deploy

- Render (`buildFilter` in `render.yaml`) redeploys only for changes in `server/`, `shared/`, the root
  `package.json`/`package-lock.json` or `render.yaml`. A redeploy restarts the API and drops open
  editor connections, so client-only commits skip it.
- Vercel (`ignoreCommand` in `vercel.json`) skips the build when nothing in `client/`, `shared/`, the
  root package files or `vercel.json` changed.
