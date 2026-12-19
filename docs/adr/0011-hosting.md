# ADR 0011: Staging hosting on Fly.io and Cloudflare Pages

- Status: accepted
- Issue: #24 (the issue names this file `0002-hosting.md`; 0002 was already taken, so it uses
  the next free number)

## Context

Playtests over the internet need the static client and the Colyseus server hosted somewhere
with TLS, deployed automatically from `main`. The issue leaves the hosts to the agent, from
Cloudflare Pages, Netlify or Vercel for the client and Fly.io or Railway for the server.

## Decision

1. **Server: Fly.io**, running the existing image (`apps/server/Dockerfile`) from `fly.toml`.
   - Fly builds and runs any Dockerfile and has a free allowance for one small machine.
   - Its proxy terminates TLS and passes WebSocket upgrades through, so clients connect with
     `wss://<app>.fly.dev` without any certificate setup.
   - Its health checks use the existing `/health` endpoint.
2. **One always-on machine.** Rooms and game codes live in process memory. A second machine
   would not know the first one's games, and an auto-stopped machine would drop live games.
   So `min_machines_running = 1` and auto-stop is off. Deploys replace the machine, so staging
   games in progress end on each deploy. Scaling out needs a shared room registry (Colyseus
   presence and driver backed by Redis); that is a later decision.
3. **Client: Cloudflare Pages.**
   - It serves the static `apps/client/dist` build from a global CDN with automatic HTTPS.
   - With no `404.html` it falls back to `index.html`, so `/join/{CODE}` links work.
   - `wrangler pages deploy` uploads a prebuilt folder, so the build runs in our own workflow
     with our pnpm and Turborepo setup.
4. **Deploys run in GitHub Actions** (`.github/workflows/deploy-staging.yml`).
   - The workflow starts after CI succeeds on a push to `main`, and can also be run by hand.
   - Credentials live only in GitHub secrets, and host names in GitHub variables (environment
     `staging`). Nothing environment-specific is committed: `fly.toml`'s `app` is a default
     that the workflow overrides with `--app`.
   - Until it is configured, the workflow skips with a notice instead of failing.
5. **The client finds the server through the build-time `VITE_SERVER_URL`.**
   - The server's `ALLOWED_ORIGINS` is set to the client's origin on every deploy. It already
     guards both CORS and the WebSocket upgrade.
   - The workflow refuses non-`https://` URLs.
6. **A staging smoke test runs after every deploy** (`pnpm e2e:staging`). It checks four
   things against the deployed hosts:
   - health over TLS;
   - CORS allows the client's origin and refuses another;
   - two browsers host and join one game over `wss`;
   - the server and client URLs are `https://`.

## Consequences

- Setting up staging is a one-time human task: create the two accounts, the Fly app, the
  Pages project, and the secrets and variables (`docs/deployment.md`).
- Staging is single-instance and loses live games on deploy. That is acceptable for playtests.
- Switching hosts later touches only `fly.toml`, the deploy workflow and the docs. The client
  and server read everything from environment variables.
