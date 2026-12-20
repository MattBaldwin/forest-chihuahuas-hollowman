#!/usr/bin/env bash
# LOCAL / CI TEST ONLY. Runs the real production path on this machine and checks it end to end,
# so deploy changes are proven before they reach the server (adapted from Heartpatch's):
#   1. builds both images and pushes them to a throwaway local registry
#   2. deploys with deploy.sh, exactly as GitHub Actions does on the server
#   3. checks the site through Caddy (HTTPS from Caddy's internal CA for `localhost`, the
#      TLS-less local mode): /health and its version, the client, cache and security headers,
#      HTTP → HTTPS, closed ports, origin checks, and two players joining one game over wss
#      (with SMOKE_BROWSER=1, also two real browsers playing it under the site's CSP)
#   4. a release that fails its health check rolls back to the previous one
#   5. a second good release deploys, waiting for port 443 while another process still holds it
#      when Caddy starts, and old images are pruned
#   6. a manual rollback works from the images kept on the server
# Everything it creates (containers, volumes, registry, temp folder) is removed at the end.
# Needs Docker, curl, ss (iproute2) and free ports 80, 443 and 5555.
#
# Usage, from the repo root:
#   infra/scripts/local-smoke.sh
#   KEEP=1 infra/scripts/local-smoke.sh        # leave the stack running to poke at
#   SMOKE_BROWSER=1 infra/scripts/local-smoke.sh   # also play it in Chromium (needs
#     `pnpm install` and `pnpm exec playwright install chromium` first)
# DOCKER_BUILD_FLAGS adds flags to both `docker build`s.
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
registry_port=5555
registry=localhost:$registry_port
prefix=$registry/hollowman-smoke
project=hollowman-smoke
FCH_DIR=$(mktemp -d)
export FCH_DIR
read -r -a build_flags <<<"${DOCKER_BUILD_FLAGS:-}"

step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
pass() { printf '  ok: %s\n' "$*"; }
fail() {
  printf '  FAIL: %s\n' "$*" >&2
  exit 1
}

cleanup() {
  if [[ ${KEEP:-} == 1 ]]; then
    printf '\nKEEP=1: stack left running. Stack folder: %s\n' "$FCH_DIR"
    printf 'Stop it with: (cd %s && docker compose down -v) && docker rm -f %s-registry\n' "$FCH_DIR" "$project"
    return
  fi
  step "cleaning up"
  (cd "$FCH_DIR" && docker compose down -v --remove-orphans >/dev/null 2>&1) || true
  docker rm -f "$project-registry" "$project-port-holder" >/dev/null 2>&1 || true
  rm -rf "$FCH_DIR"
}
trap cleanup EXIT

compose() { (cd "$FCH_DIR" && docker compose "$@"); }
https() { curl -fsS --insecure --max-time 10 "$@"; }
# Puts a release in the "incoming" folder, as the deploy workflow does over SSH.
stage() {
  mkdir -p "$FCH_DIR/incoming"
  cp "$repo/infra/compose/docker-compose.prod.yml" "$repo/infra/scripts/deploy.sh" "$FCH_DIR/incoming/"
}
current_version() { https https://localhost/health | sed -n 's/.*"version":"\([^"]*\)".*/\1/p'; }
# A WebSocket upgrade request with the given Origin; prints the HTTP status.
upgrade_status() {
  curl -s --insecure --http1.1 --max-time 3 -o /dev/null -w '%{http_code}' \
    -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' \
    -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H "Origin: $1" \
    "https://localhost/ws/$2" || true
}

step "starting a throwaway registry on $registry"
docker rm -f "$project-registry" >/dev/null 2>&1 || true
docker run -d --name "$project-registry" -p "127.0.0.1:$registry_port:5000" registry:2 >/dev/null

step "building images"
docker build "${build_flags[@]}" -f "$repo/infra/docker/server.Dockerfile" \
  --build-arg GIT_SHA=good-1 -t "$prefix-server:good-1" "$repo"
docker build "${build_flags[@]}" -f "$repo/infra/docker/caddy.Dockerfile" \
  -t "$prefix-caddy:good-1" "$repo"
# Release 2: starts, but never answers /health (rollback test).
printf 'FROM %s\nHEALTHCHECK NONE\nCMD ["node", "-e", "setInterval(() => {}, 1000)"]\n' "$prefix-server:good-1" |
  docker build -q -t "$prefix-server:no-health" - >/dev/null
# Release 3: a good release again (tests the second successful deploy + pruning).
docker tag "$prefix-server:good-1" "$prefix-server:good-2"
for tag in no-health good-2; do docker tag "$prefix-caddy:good-1" "$prefix-caddy:$tag"; done
for tag in good-1 no-health good-2; do
  docker push -q "$prefix-server:$tag" >/dev/null
  docker push -q "$prefix-caddy:$tag" >/dev/null
done
# Deploys must pull from the registry, like the server does.
for tag in good-1 no-health good-2; do
  docker image rm "$prefix-server:$tag" "$prefix-caddy:$tag" >/dev/null
done

step "writing a production-style .env in $FCH_DIR"
cp "$repo/infra/compose/.env.prod.example" "$FCH_DIR/.env"
cat >>"$FCH_DIR/.env" <<ENV
COMPOSE_PROJECT_NAME=$project
FCH_IMAGE_PREFIX=$prefix
FCH_SITE_ADDRESS=localhost
ENV
chmod 600 "$FCH_DIR/.env"

step "first deploy: good-1"
# Caddy publishes 80 and 443 on the host. If something else holds one, say what (#169).
for port in 80 443; do
  holders=$({ sudo -n ss -Hltnp "sport = :$port" 2>/dev/null || ss -Hltnp "sport = :$port" 2>/dev/null || true; } | tr -s ' ')
  if [[ -n $holders ]]; then printf '  note: port %s is in use before the deploy: %s\n' "$port" "$holders"; fi
done
stage
"$FCH_DIR/incoming/deploy.sh" good-1 || fail "first deploy failed"
[[ $(current_version) == good-1 ]] || fail "health reports $(current_version), not good-1"
pass "/health through Caddy reports version good-1"
grep -qx 'FCH_TAG=good-1' "$FCH_DIR/.env" || fail ".env does not record good-1"
pass ".env records FCH_TAG=good-1"
[[ $(stat -c %a "$FCH_DIR/.env") == 600 ]] || fail ".env is not mode 600"
pass ".env is still mode 600"

step "checking the site through Caddy"
headers=$(https -D - -o /dev/null https://localhost/)
html=$(https https://localhost/)
grep -q '<div id="app"' <<<"$html" || grep -q 'type="module"' <<<"$html" || fail "index.html is not the client"
pass "client index.html is served"
grep -qi '^cache-control: no-cache' <<<"$headers" || fail "index.html is cacheable"
pass "index.html is no-cache"
for header in strict-transport-security content-security-policy x-content-type-options \
  x-frame-options referrer-policy permissions-policy; do
  grep -qi "^$header:" <<<"$headers" || fail "missing $header"
done
pass "security headers present"
grep -qi '^server:' <<<"$headers" && fail "Server header leaks"
pass "no Server header"

asset=$(grep -o '/assets/[^"]*\.js' <<<"$html" | head -n 1)
[[ -n $asset ]] || fail "no hashed JS asset in index.html"
asset_headers=$(https -D - -o /dev/null -H 'Accept-Encoding: zstd, gzip' "https://localhost$asset")
grep -qi '^cache-control: public, max-age=31536000, immutable' <<<"$asset_headers" ||
  fail "hashed asset is not long-cached"
pass "hashed bundles are cached for a year (immutable)"
grep -qiE '^content-encoding: (zstd|gzip)' <<<"$asset_headers" || fail "asset is not compressed"
pass "bundles are compressed ($(grep -i '^content-encoding' <<<"$asset_headers" | tr -d '\r'))"
model_headers=$(https -D - -o /dev/null https://localhost/assets/core/models/lantern.glb)
grep -qi '^cache-control: no-cache' <<<"$model_headers" || fail "unhashed game asset is long-cached"
pass "game assets (unhashed names) are revalidated"
status=$(curl -s --insecure -o /dev/null -w '%{http_code}' https://localhost/assets/missing-abc12345.js)
[[ $status == 404 ]] || fail "missing asset returned $status, not 404"
pass "a missing asset is a 404, not the app shell"
grep -q 'type="module"' <<<"$(https https://localhost/join/ABCDEF)" || fail "SPA fallback"
pass "client routes (/join/{CODE}) fall back to index.html"
status=$(curl -s -o /dev/null -w '%{http_code}' http://localhost/)
[[ $status == 308 || $status == 301 ]] || fail "HTTP returned $status, not a redirect"
pass "HTTP redirects to HTTPS ($status)"

curl -s --max-time 3 -o /dev/null http://127.0.0.1:2567/ && fail "server port 2567 is reachable from the host"
pass "server port 2567 is not published"
[[ $(compose ps --format '{{.Service}} {{.Health}}' | sort | tr '\n' ' ') == "caddy healthy server healthy " ]] ||
  fail "not every service is healthy: $(compose ps)"
pass "caddy and server are healthy"

step "origin checks"
cors=$(https -D - -o /dev/null -H 'Origin: https://localhost' https://localhost/ws/games -X OPTIONS || true)
grep -qi '^access-control-allow-origin: https://localhost' <<<"$cors" || fail "CORS does not allow the site's origin"
pass "CORS allows https://localhost (the site)"
cors=$(curl -s --insecure -D - -o /dev/null -H 'Origin: https://evil.example' -X OPTIONS https://localhost/ws/games || true)
grep -qi '^access-control-allow-origin:' <<<"$cors" && fail "CORS allows another origin"
pass "CORS refuses another origin"
status=$(upgrade_status https://evil.example not-a-process/not-a-room)
[[ $status != 101 ]] || fail "a WebSocket from another origin was accepted"
pass "a WebSocket upgrade from another origin is refused ($status)"
status=$(upgrade_status https://localhost not-a-process/not-a-room)
[[ $status == 101 ]] || fail "a WebSocket upgrade from the site's origin got $status, not 101"
pass "a WebSocket upgrade from the site's origin is accepted"

step "two players host and join one game over wss://localhost/ws"
docker run --rm --network host -e NODE_TLS_REJECT_UNAUTHORIZED=0 \
  -v "$repo/infra/scripts/ws-join-check.mjs:/check.mjs:ro" node:22-slim \
  node /check.mjs https://localhost/ws 2>&1 | grep -v 'NODE_TLS_REJECT_UNAUTHORIZED' ||
  fail "WebSocket join through Caddy"
pass "host and join by code work through Caddy"

if [[ ${SMOKE_BROWSER:-} == 1 ]]; then
  step "two browsers play one game under the site's headers (CSP)"
  (cd "$repo" && node infra/scripts/browser-check.mjs https://localhost) || fail "browser check"
  pass "both browsers reached the game with no errors or CSP violations"
  # The server's side of the start: room creation, worldgen included (#169).
  compose logs --no-color --no-log-prefix server 2>/dev/null | grep '"room created"' |
    sed -n 's/.*"code":"\([A-Z0-9]*\)".*"worldgenMs":\([0-9]*\).*"createMs":\([0-9]*\).*/  room \1 created in \3 ms (worldgen \2 ms)/p' || true
fi

step "a release that fails /health rolls back"
stage
if "$FCH_DIR/incoming/deploy.sh" no-health; then fail "deploy of no-health succeeded"; fi
[[ $(current_version) == good-1 ]] || fail "running $(current_version) after rollback, not good-1"
grep -qx 'FCH_TAG=good-1' "$FCH_DIR/.env" || fail ".env changed by a failed deploy"
pass "rolled back: good-1 is serving and still recorded in .env"

step "second good deploy: good-2"
# An unrelated image whose name looks similar must survive the pruning.
unrelated=$project-unrelated-server:keep
docker tag "$prefix-caddy:good-1" "$unrelated"
# Docker can refuse to publish 443 for the new Caddy while the port is still held (#169): the
# old Caddy's port proxy going away, or a process on the host. Reproduce it: free 443, hold it
# from another process for a while, and deploy. The switch must wait for the port, not fail.
compose stop caddy >/dev/null 2>&1
docker run -d --rm --name "$project-port-holder" --network host node:22-slim node -e \
  "const s = require('net').createServer().listen(443, '0.0.0.0'); setTimeout(() => s.close(), 15000)" >/dev/null
for _ in $(seq 1 30); do [[ -n $(ss -Hltn 'sport = :443') ]] && break; sleep 0.5; done
[[ -n $(ss -Hltn 'sport = :443') ]] || fail "could not hold port 443 for the test (needs ss, from iproute2)"
stage
deploy_log=$(mktemp)
"$FCH_DIR/incoming/deploy.sh" good-2 2>&1 | tee "$deploy_log" || fail "deploy of good-2 failed"
grep -q 'port 443 was still in use when Caddy started' "$deploy_log" || fail "the port race was not exercised"
rm -f "$deploy_log"
pass "the switch waited for port 443 to be released instead of failing"
[[ $(current_version) == good-2 ]] || fail "health reports $(current_version), not good-2"
pass "serving good-2"
images=$(docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -F "$prefix-server" | sort | tr '\n' ' ')
[[ $images == "$prefix-server:good-1 $prefix-server:good-2 " ]] ||
  fail "expected only good-1 and good-2 images to be kept, found: $images"
pass "kept only the current and previous images"
docker image inspect "$unrelated" >/dev/null 2>&1 || fail "pruning removed an unrelated image"
docker image rm "$unrelated" >/dev/null
pass "left other images alone"
grep -q good-2 <<<"$(tail -n 2 "$FCH_DIR/releases.log")" || fail "releases.log"
pass "releases.log records the deploys"

step "manual rollback on the server, with no registry access"
docker stop "$project-registry" >/dev/null
# A failed upload can leave a newer compose file behind; a manual run must ignore it.
mkdir -p "$FCH_DIR/incoming"
printf '# stale upload\n' >"$FCH_DIR/incoming/docker-compose.prod.yml"
"$FCH_DIR/bin/deploy.sh" good-1 || fail "manual rollback to good-1 failed"
grep -q 'stale upload' "$FCH_DIR/compose.yaml" && fail "manual deploy installed a stale upload"
pass "a manual deploy ignores a stale incoming/ folder"
[[ $(current_version) == good-1 ]] || fail "health reports $(current_version), not good-1"
pass "bin/deploy.sh good-1 used the images kept on the server"

step "all checks passed"
