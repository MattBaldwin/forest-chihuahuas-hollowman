# ADR 0026: The smoke publishes Caddy on loopback; deploys fail fast on a foreign port holder

- Status: accepted (agent's choice, within #171)
- Issue: #171
- Related: ADR 0024 (deploy port race and smoke readiness), ADR 0011 (hosting)

## Context

The `smoke` job failed on some GitHub runner images while every retry in ADR 0024 ran out. On
those images a resident `outbound-proxy` process listens on `127.0.0.2:443` for the whole job.
The production compose file publishes Caddy as `'80:80'` and `'443:443'`, which binds the
wildcard address (`0.0.0.0` and `[::]`). Linux refuses a wildcard bind while any address holds
the same port, so Docker could never publish 443 there. The deploy waited 30 s for a port that
would never be released, four times, and then failed.

`deploy.sh` also treated any listener on the port as "in use", so a harmless listener on another
address made it wait out every 30 s window.

## Decision

1. **The smoke publishes Caddy on `127.0.0.1` only.** `local-smoke.sh` writes a
   `compose.override.yaml` next to the stack's `compose.yaml` (`ports: !override` with
   `127.0.0.1:80:80` and `127.0.0.1:443:443`), the same way `docker-compose.local.yml` already
   overrides the ports. Compose reads that file by default. `docker-compose.prod.yml` is not
   changed, and production has no override file, so the Lightsail server still publishes
   `80:80` and `443:443`. `deploy.sh` logs a line when an override file is present, so it is
   never silently in effect.
2. **The smoke reproduces the runner.** It holds `127.0.0.2:443` from another process for the
   whole run (or uses the runner's own holder if one is already there) and asserts that the
   first deploy needs no retry. The ADR 0024 race now holds `127.0.0.1:443`, the address Caddy
   binds in the smoke, so it still forces the retry.
3. **`deploy.sh` only counts listeners that really conflict.** The address Docker failed to bind
   is read from its error. A listener conflicts when it has the same address, or when either side
   is a wildcard. On the server Docker binds the wildcard, so every listener on the port still
   counts, as before.
4. **A foreign holder fails fast.** After the 30 s wait, if the port is still held and no
   container publishes it, the holder is not Docker's port proxy and will not go away by itself.
   `deploy.sh` logs an error naming the listener (with the process when `ss -p` can see it) and
   tells the operator to stop it, instead of making the remaining attempts. The retry for a
   holder that is released within the wait (the ADR 0024 race) is unchanged.

The other option in #171, high ports for the smoke with `curl --resolve`, was rejected: the
browser check, origin checks and CSP all use `https://localhost`, and changing the port changes
the origin they test.

## Consequences

- Production behaviour is unchanged except in one case: a non-Docker process that keeps holding
  80 or 443 after the 30 s wait now fails the deploy (and the rollback) after one wait each
  instead of four, with a clearer message. Those extra attempts could never have succeeded.
- The smoke takes about 70 s longer: the fail-fast case waits 30 s for the deploy and 30 s for
  its rollback.
- `Run workflow` on a branch other than main runs only the smoke job, so it can be checked again
  without a new commit. Main's deploy path and concurrency group are unchanged.
