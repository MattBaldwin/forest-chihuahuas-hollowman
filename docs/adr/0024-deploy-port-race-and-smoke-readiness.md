# ADR 0024: Deploy switch retries a held published port; the smoke waits on load marks

- Status: accepted (agent's choice, within #169)
- Issue: #169
- Related: ADR 0011 (production hosting on AWS Lightsail), #24 (go-live), #149/#161 (off-thread
  worldgen)

## Context

The `smoke` job (`infra/scripts/local-smoke.sh`) failed intermittently in two ways.

1. **Caddy could not publish 443.** `compose up -d --wait` failed with Docker's
   `failed to bind host port … :443 … address already in use`. Both failures were on the smoke's
   first deploy, on a fresh runner with no earlier Hollowman container. So the holder was a
   process on the host, not an old Caddy. The same error can also happen on every later deploy,
   in production too. Caddy's image tag changes with each release, so Caddy is recreated, and the
   old container's port can still be held at the moment the new one starts.
2. **The browsers did not reach the HUD within 45 s.** Nothing recorded where the time went, and
   the check slept a fixed 8 s after the HUD appeared.

When Docker fails to program a container's ports, it leaves the container in `created`. Starting
that container again succeeds and passes its healthcheck, but with **no ports published**
(reproduced on Docker 29). So a plain retry would turn a loud failure into a silent outage.

## Decision

1. **`deploy.sh` starts releases through `compose_up`**, for both the switch and the rollback.
   - Only a bind failure on a published port is retried: Docker's `address already in use`, with
     the Docker 28 and 29 wordings both parsed.
   - On that failure, the script logs who holds the port (`ss -p`, through `sudo -n` when
     allowed, plus any container publishing it) and waits up to 30 s for the port to be free.
   - It then **removes the project's containers left in `created`**, so compose creates them
     afresh with their ports, and tries again. It makes at most 4 attempts.
   - Any other failure is final and rolls back as before.
2. **The smoke reproduces the race on every run.** Before the second good deploy it stops Caddy,
   holds 0.0.0.0:443 from another process for 15 s and deploys. The deploy must log the retry and
   then serve the new release through Caddy. Before the first deploy, the smoke logs anything
   already listening on 80 or 443.
3. **The game scene marks its load with User Timing**: `fch:game:<phase>` for `load-start`,
   `connected`, `sim-ready`, `worldgen`, `scenery`, `assets`, `loaded` and `first-frame`.
   - Each load clears the previous game's marks.
   - The browser check waits for `first-frame` on both pages, instead of a fixed sleep, and
     prints each phase and the long main-thread tasks since the start click.
   - The marks cost nothing measurable and also show in DevTools.
4. **Timeouts are unchanged (45 s).** Across the first runs on the runner, each browser loaded
   the game in 3.8–7.8 s (worldgen 1.4–2.1 s, scenery 1.7–2.3 s, first frame 0.7–4.2 s), and
   the HUDs showed 4.2–16 s after the start. A timeout should only change when these numbers
   justify it.

## Consequences

- A deploy can take up to about 2 minutes longer before it gives up on a port that stays held.
  The log names the holder, and docs/DEPLOY.md's troubleshooting table explains the line.
- The smoke takes about 15 s longer (the forced race).
- One run also showed a single 6.8 s main-thread task about 1 s after the first frame, which
  held that browser's HUD until 16 s after the start. Software rendering (SwiftShader) compiles
  the materials drawn after the first frame (player rigs, shadow variants, post passes) on the
  main thread. The shader warm-up in #157 (PR #168) is the place to move that into the load.
- If the HUD wait is slow again, the log shows which phase used the time. Worldgen and scenery
  run as one synchronous task of about 2.5–4 s on the main thread. Moving worldgen off the main
  thread (#149/#161) is the product fix for that part.
