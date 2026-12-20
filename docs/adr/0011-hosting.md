# ADR 0011: Hosting on a dedicated AWS Lightsail server, modeled on Heartpatch

- Status: accepted (owner decision; see `bible.md` → Core Architecture Decisions → Hosting)
- Issue: #24
- Supersedes: the Fly.io (server) and Cloudflare Pages (client) proposal for this ADR in PR #134,
  which was never merged. Its workflow, `fly.toml`, staging smoke test and `docs/deployment.md`
  are not carried over.

## Context

Playtests over the internet need the static client and the Colyseus server hosted with TLS and
deployed automatically from `main`. The owner already runs Heartpatch (`MattBaldwin/heartpatch`)
on AWS Lightsail with a proven runbook, and wants one AWS account and bill, a fixed monthly cost,
and the same operating model for both games. Hollowman v1 has no database: games live in the
server's memory.

## Decision

1. **One dedicated Lightsail instance**: Ubuntu 24.04, the 2 GB plan to start, Ohio
   (`us-east-2`), with a static IP, automatic snapshots, and the Lightsail firewall plus `ufw`
   open only on 22, 80 and 443. It is never shared with Heartpatch: separate instance, IP, deploy
   key, secrets and stack folder (`/opt/hollowman`).
2. **Docker Compose with two containers** (`infra/compose/docker-compose.prod.yml`):
   - **Caddy** (`infra/docker/caddy.Dockerfile`, `infra/caddy/Caddyfile`) gets the certificate
     from Let's Encrypt, serves the built client from `/srv` (SPA fallback for `/join/{CODE}`,
     long-lived caching only for Vite's hashed bundles), proxies `/health` and `/ws/*` (prefix
     stripped) to the game server, and sets security headers including a CSP. It is the only
     container with published ports.
   - **The game server** (`infra/docker/server.Dockerfile`, the existing image moved from
     `apps/server/Dockerfile`), on the private Docker network only, read-only root filesystem.
3. **One origin.** The site is `https://hollowman.pumpkinpatchgames.com` (GoDaddy DNS, an `A`
   record to the static IP). The client's production build defaults to `<page origin>/ws` when
   the build-time `VITE_SERVER_URL` is unset, so no URL is baked into the image. The compose file
   sets the server's `ALLOWED_ORIGINS` to `https://<site>` only, which guards CORS and the
   WebSocket upgrade. The client now keeps the server URL's path when it calls `/games`.
4. **`/health` reports the deployed commit SHA as `version`** (`GIT_SHA`, set at build time and
   by the compose file from the image tag). Without it, the package version.
5. **Deploys copy Heartpatch's pattern**, minus everything database-related (Postgres,
   migrations, backup and restore):
   - `.github/workflows/deploy.yml` builds both images on every push to `main`, pushes them to
     GHCR tagged with the commit SHA, then SSHes in with a pinned host key and runs
     `infra/scripts/deploy.sh`.
   - `deploy.sh` pulls, switches, waits until `/health` reports the new SHA, checks the site
     through Caddy, and rolls back to the previous tag (and its compose file) on failure. It
     keeps the current and previous images for a manual rollback without GitHub.
   - Secrets live only in GitHub (`LIGHTSAIL_HOST`, `LIGHTSAIL_USER`, `LIGHTSAIL_SSH_KEY`,
     `LIGHTSAIL_KNOWN_HOSTS`). Until they exist, the deploy job is skipped with a notice.
   - `infra/scripts/server-setup.sh` prepares a fresh instance idempotently (Docker, swap, a
     `deploy` user with one key, key-only SSH, `ufw`, fail2ban, unattended upgrades, log
     rotation).
6. **Pull requests that touch the deploy setup run the production stack on the runner**
   (`infra/scripts/local-smoke.sh`): Caddy with a `localhost` certificate from its internal CA,
   the real `deploy.sh`, headers and caching, origin checks, two players hosting and joining over
   `wss`, two Chromium players reaching the game under the CSP, a failed release rolling back,
   and a manual rollback with the registry offline.
7. **The CSP allows `'unsafe-eval'`** in `script-src`. three.js's Basis/KTX2 texture transcoder
   (Emscripten bindings in a blob worker) builds functions with `new Function`; without it the
   game stays black. Scripts still load only from this origin.

## Consequences

- Fixed cost: about $12 a month for the 2 GB plan, plus small snapshot storage; a budget alarm
  covers both games (`docs/DEPLOY.md`).
- Single instance, games in memory: a deploy or an automatic-update reboot (09:00 UTC) ends the
  games in progress. Acceptable for playtests. Scaling out needs a shared room registry (Colyseus
  presence and driver), a later decision.
- Lightsail CPUs are burstable. The runbook says how to watch burst capacity and when to move up
  a plan.
- A CDN (CloudFront) in front of the static assets can be added later without changing the game.
- Setting up the server, DNS and secrets is a one-time human task (`docs/DEPLOY.md`).
