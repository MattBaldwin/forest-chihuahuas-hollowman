# Deployment

Staging runs the game server on **Fly.io** and the static client on **Cloudflare Pages**
(why: [ADR 0011](adr/0011-hosting.md)). The workflow `.github/workflows/deploy-staging.yml`
deploys `main` after CI passes on it. It deploys the server and the client in parallel, then
runs the staging smoke test. Until the settings below exist, it skips with a notice instead of
failing.

## One-time setup

You need a Fly.io account and a Cloudflare account. Both have free tiers that cover staging,
though Fly may ask for a card. Pick two names; this guide uses `fch-staging-server` and
`fch-staging`.

### 1. Fly.io (game server)

```sh
# Install flyctl: https://fly.io/docs/flyctl/install/
fly auth login
fly apps create fch-staging-server            # any free name
fly tokens create deploy -a fch-staging-server # prints a deploy token for that app only
```

The server will be at `https://fch-staging-server.fly.dev`. The region is `primary_region` in
`fly.toml` (default `iad`). Change it there to suit where your playtesters are.

### 2. Cloudflare Pages (client)

1. In the Cloudflare dashboard, go to **Workers & Pages → Create → Pages → Direct upload**.
   Create a project (for example `fch-staging`) and skip the upload; the workflow uploads
   builds. The site will be at `https://fch-staging.pages.dev`.
2. Create an API token: **My Profile → API Tokens → Create Token → Custom token**. Give it the
   permission _Account → Cloudflare Pages → Edit_, limited to your account.
3. Note your **Account ID**. It is on the Workers & Pages overview page.

### 3. GitHub settings

Go to **Settings → Environments → New environment** and create `staging`. Then add:

| Kind     | Name                    | Value                                    |
| -------- | ----------------------- | ---------------------------------------- |
| Secret   | `FLY_API_TOKEN`         | the Fly deploy token from step 1         |
| Secret   | `CLOUDFLARE_API_TOKEN`  | the Cloudflare API token from step 2     |
| Secret   | `CLOUDFLARE_ACCOUNT_ID` | your Cloudflare account ID               |
| Variable | `FLY_APP`               | `fch-staging-server` (your Fly app name) |
| Variable | `CF_PAGES_PROJECT`      | `fch-staging` (your Pages project name)  |
| Variable | `STAGING_SERVER_URL`    | `https://fch-staging-server.fly.dev`     |
| Variable | `STAGING_CLIENT_URL`    | `https://fch-staging.pages.dev`          |

Both URLs must be `https://`: browsers only allow secure WebSockets from an HTTPS page. Never
commit any of these values.

### 4. First deploy

Go to **Actions → Deploy staging → Run workflow** on `main`, or push to `main`. The run deploys
both halves and then runs the smoke test (`pnpm e2e:staging`). The smoke test checks:

- `/health` over TLS;
- that CORS answers only the client origin;
- that two browsers can host and join one game over `wss`.

## How it fits together

| Setting                     | Where it is set                                 | Used for                               |
| --------------------------- | ----------------------------------------------- | -------------------------------------- |
| `VITE_SERVER_URL`           | client build, from `STAGING_SERVER_URL`         | where the browser connects (`wss://…`) |
| `ALLOWED_ORIGINS`           | server, from the origin of `STAGING_CLIENT_URL` | CORS and the WebSocket origin check    |
| `PORT`, `HOST`, `LOG_LEVEL` | `fly.toml` `[env]`                              | server config (see `.env.example`)     |
| `GIT_SHA`                   | image build arg                                 | reported by `/health` as the version   |

- **TLS.** Fly's proxy terminates TLS (`force_https`), and Cloudflare serves the client over
  HTTPS. The server itself listens on plain HTTP inside the machine.
- **One machine.** Games live in memory, so staging runs exactly one always-on machine. Each
  deploy replaces it, which ends any staging game in progress. Do not scale it to more than
  one machine (`fly scale count 1`).
- **Links.** Pages serves `index.html` for unknown paths, so `/join/{CODE}` links work.

## Checking a deploy by hand

```sh
curl https://fch-staging-server.fly.dev/health   # {"status":"ok","version":"<sha>",...}
STAGING_CLIENT_URL=https://fch-staging.pages.dev \
STAGING_SERVER_URL=https://fch-staging-server.fly.dev \
pnpm e2e:staging
fly logs -a fch-staging-server                   # server logs
```

For a real playtest, two people on different networks open `STAGING_CLIENT_URL`. One hosts a
game; the other joins with the code or the share link.
