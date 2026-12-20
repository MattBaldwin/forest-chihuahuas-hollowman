# syntax=docker/dockerfile:1
# Caddy with the built client baked in. Build from the repository root:
#   docker build -f infra/docker/caddy.Dockerfile -t fch-caddy .
# Uses its own ignore file (caddy.Dockerfile.dockerignore): unlike the server image, it needs
# the client's game assets (apps/client/public/assets).

FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
# No VITE_SERVER_URL: the production build talks to `/ws` on its own origin, which Caddy
# proxies to the game server.
RUN pnpm install --frozen-lockfile --filter "@fch/client..." \
 && pnpm --filter "@fch/client..." build

FROM caddy:2-alpine AS caddy
COPY infra/caddy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/client/dist /srv
# Fail the build, not the deploy, on a broken Caddyfile.
RUN caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
