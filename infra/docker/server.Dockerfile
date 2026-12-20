# syntax=docker/dockerfile:1
# Production image for the game server. Build from the repository root:
#   docker build -f infra/docker/server.Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) -t fch-server .
#   docker run --rm -p 2567:2567 fch-server
# Config comes from environment variables (see .env.example). In production it runs behind
# Caddy (infra/compose/docker-compose.prod.yml), which publishes no server port.

FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@fch/server..." \
 && pnpm --filter @fch/server build

FROM node:22-slim AS runtime
ENV NODE_ENV=production \
    PORT=2567 \
    HOST=0.0.0.0
ARG GIT_SHA=""
ENV GIT_SHA=${GIT_SHA}
WORKDIR /app
# The bundle is self-contained: no node_modules needed at runtime.
COPY --from=build /repo/apps/server/dist ./dist
USER node
EXPOSE 2567
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 2567) + '/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node as PID 1 receives SIGTERM directly; the server shuts down gracefully.
CMD ["node", "dist/main.js"]
