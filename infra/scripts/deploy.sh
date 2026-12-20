#!/usr/bin/env bash
# Deploys one image tag on the server (adapted from Heartpatch's deploy.sh, without the database
# steps):
#   pull → switch → /health (version must be the new tag) → check through Caddy,
# and rolls back to the previous tag if the switch or the health check fails.
#
# Usage (as the deploy user, on the server):
#   /opt/hollowman/bin/deploy.sh <tag>
#
# GitHub Actions uploads the new compose file and scripts to /opt/hollowman/incoming/ and runs
# incoming/deploy.sh <commit sha>. Run bin/deploy.sh by hand with an older tag to roll back
# (docs/DEPLOY.md, "Rolling back").
#
# Environment (for testing; the defaults are right on the server):
#   FCH_DIR   stack folder holding compose.yaml and .env (default /opt/hollowman)
set -euo pipefail

FCH_DIR=${FCH_DIR:-/opt/hollowman}
HEALTH_URL=http://127.0.0.1:2567/health

log() { printf '%s deploy: %s\n' "$(date -u +%H:%M:%S)" "$*"; }
fail() {
  log "ERROR: $*" >&2
  exit 1
}

tag=${1:-}
[[ $tag =~ ^[A-Za-z0-9._-]{1,128}$ ]] || fail "usage: deploy.sh <image tag>"

cd "$FCH_DIR"
FCH_DIR=$(pwd -P)

# One deploy at a time (a push and a manual rollback could otherwise overlap).
exec 9>"$FCH_DIR/.deploy.lock"
flock -n 9 || fail "another deploy is running; try again when it finishes"

# .env holds optional settings and the deployed tag. Nothing in it is required, so the first
# deploy creates it.
if [[ ! -f .env ]]; then
  install -m 600 /dev/null .env
  log "created an empty $FCH_DIR/.env"
fi

# Reads KEY=value from .env without sourcing it (values may hold shell characters).
env_value() { sed -n "s/^$1=//p" .env | tail -n 1; }

previous_tag=$(env_value FCH_TAG)
site=$(env_value FCH_SITE_ADDRESS)
site=${site:-hollowman.pumpkinpatchgames.com}

# The tag is passed through the environment, which wins over .env for compose interpolation,
# and is written to .env only once the deploy has succeeded.
compose() { FCH_TAG=$deploy_tag docker compose "$@"; }
deploy_tag=$tag

# Install the uploaded compose file and scripts, keeping the current ones so a rollback runs the
# previous release with the config it shipped with. Only when this script *is* the uploaded
# one: a manual `bin/deploy.sh <old tag>` must never pick up a newer compose file left behind by
# a failed upload.
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
staged=false
if [[ $script_dir == "$FCH_DIR/incoming" ]]; then
  rm -rf .rollback && mkdir .rollback
  [[ -f compose.yaml ]] && cp -p compose.yaml .rollback/
  [[ -d bin ]] && cp -pR bin .rollback/
  mkdir -p bin
  cp incoming/docker-compose.prod.yml compose.yaml
  # `install` writes a new file rather than rewriting one a shell may be running.
  for script in incoming/*.sh; do install -m 755 "$script" bin/; done
  rm -rf incoming
  staged=true
fi
[[ -f compose.yaml ]] || fail "$FCH_DIR/compose.yaml is missing; deploy through GitHub Actions first"
# Compose also reads compose.override.yaml from this folder. The server has none; the smoke test
# (local-smoke.sh) adds one to publish Caddy on 127.0.0.1 only (#171). Say so if one is here.
for override in compose.override.yaml compose.override.yml; do
  if [[ -f $override ]]; then log "also using $FCH_DIR/$override (local testing only; production has none)"; fi
done

restore_config() {
  if [[ $staged == true ]]; then
    [[ -f .rollback/compose.yaml ]] && cp -p .rollback/compose.yaml compose.yaml
    [[ -d .rollback/bin ]] && rm -rf bin && cp -pR .rollback/bin bin
  fi
}

# Runs a URL check inside the server container (the image has Node, not curl). Prints the body.
server_fetch() {
  compose exec -T server node -e "
    fetch('$1').then(async (r) => { console.log(await r.text()); process.exit(r.ok ? 0 : 1); },
      (e) => { console.log(String(e)); process.exit(1); });"
}

# Healthy means /health answers AND reports the tag being deployed as its version, so an old
# container that is somehow still running can't pass for the new one.
wait_healthy() {
  local i body
  for i in $(seq 1 15); do
    if body=$(server_fetch "$HEALTH_URL" 2>/dev/null) && [[ $body == *"\"version\":\"$deploy_tag\""* ]]; then
      return 0
    fi
    log "waiting for /health to report $deploy_tag ($i/15)"
    sleep 2
  done
  return 1
}

show_logs() { compose logs --no-color --tail 60 server caddy >&2 || true; }

# Who is listening on a host port: the process if this user may see it, and any container
# publishing it. For the log when a port is taken.
port_holders() {
  local port=$1
  { sudo -n ss -Hltnp "sport = :$port" 2>/dev/null || ss -Hltnp "sport = :$port" 2>/dev/null || true; } |
    sed 's/^/    /'
  docker ps --filter "publish=$port" --format '    container {{.Names}} ({{.Status}})' 2>/dev/null || true
}

# Listening sockets on a host port that block a bind to <address>:<port>: the same address, or a
# wildcard (0.0.0.0, [::], *) on either side. A listener on another loopback address, such as a
# runner's resident proxy on 127.0.0.2:443, does not block 127.0.0.1:443 (#171).
port_conflicts() {
  local address=$1 port=$2
  ss -Hltn "sport = :$port" 2>/dev/null | awk -v want="$address" '
    function wildcard(a) { return a == "0.0.0.0" || a == "[::]" || a == "::" || a == "*" }
    {
      listener = $4
      sub(/:[0-9]+$/, "", listener)
      sub(/%[^%]*$/, "", listener) # interface suffix, e.g. 127.0.0.53%lo
      if (wildcard(want) || wildcard(listener) || listener == want || listener == "[" want "]") print
    }'
}

port_in_use() { [[ -n $(port_conflicts "$1" "$2") ]]; }

# Starts the release (`compose up --wait`). Docker can refuse to publish Caddy's ports 80/443
# with "address already in use" when the port is still held at that instant: by the container
# being replaced while Docker tears its port proxy down, or by something on the host. That is
# not a broken release, so wait for the port to be released and try again (a few times, with a
# clear log line and who held it); any other failure is final. The container that failed to start
# is removed first: Docker would start it again with none of its ports published (#169).
# A holder that outlasts the wait and is not Docker's (no container publishes the port) will not
# go away by itself, so that fails at once with its name rather than after every attempt (#171).
compose_up() {
  local attempt out status bind address port
  out=$(mktemp)
  for attempt in 1 2 3 4; do
    status=0
    compose up -d --wait --wait-timeout 180 --remove-orphans 2>&1 | tee "$out" >&2 || status=$?
    if ((status == 0)); then
      rm -f "$out"
      return 0
    fi
    # Docker 28: "…bind host port for 0.0.0.0:443:172.18.0.3:443/tcp: address already in use";
    # Docker 29: "…bind host port 0.0.0.0:443/tcp: address already in use".
    bind=$(sed -nE 's/.*failed to bind host port (for )?(\[[^]]*\]|[0-9.]+):([0-9]+)[:/].*address already in use.*/\2 \3/p' "$out" | head -n 1)
    read -r address port <<<"$bind" || true
    if [[ -z $port ]] || ((attempt == 4)); then
      rm -f "$out"
      return "$status"
    fi
    log "port $port was still in use when Caddy started (attempt $attempt/4); held by:"
    port_holders "$port" >&2
    local waited=0
    while port_in_use "$address" "$port" && ((waited < 30)); do
      sleep 1
      waited=$((waited + 1))
    done
    compose ps -aq --status created | xargs -r docker rm -f >/dev/null
    if port_in_use "$address" "$port" && [[ -z $(docker ps -q --filter "publish=$port" 2>/dev/null) ]]; then
      log "ERROR: port $port is still held after ${waited} s by a process outside Docker (no container publishes it), so Caddy cannot bind $address:$port:"
      port_conflicts "$address" "$port" | sed 's/^/    /' >&2
      log "only Caddy may listen on 80 and 443: stop that process (sudo ss -ltnp 'sport = :$port'; docs/DEPLOY.md, Troubleshooting)"
      rm -f "$out"
      return "$status"
    fi
    log "port $port is $(port_in_use "$address" "$port" && echo 'STILL in use' || echo free) after ${waited} s; starting again"
    sleep "$attempt"
  done
}

rollback() {
  log "FAILED: $1"
  show_logs
  restore_config
  if [[ -z $previous_tag ]]; then
    fail "first deploy failed, so there is no previous release to roll back to"
  fi
  log "rolling back to $previous_tag"
  deploy_tag=$previous_tag
  if compose_up && wait_healthy; then
    fail "deploy of $tag failed; rolled back to $previous_tag, which is healthy"
  fi
  show_logs
  fail "deploy of $tag failed AND rollback to $previous_tag is unhealthy: see docs/DEPLOY.md, Troubleshooting"
}

log "deploying $tag (currently ${previous_tag:-nothing})"

log "pulling images"
if ! compose pull --quiet; then
  # A manual rollback on the server has no registry login, but the previous release's images
  # are kept locally; use them if they're all here.
  missing_images=false
  for image in $(compose config --images); do
    docker image inspect "$image" >/dev/null 2>&1 || missing_images=true
  done
  if [[ $missing_images == true ]]; then
    restore_config
    fail "could not pull images for $tag; nothing changed"
  fi
  log "pull failed, but every image for $tag is already on this server; using those"
fi

# Games live in the server's memory, so switching ends the games in progress. Players see
# "Reconnecting…" and then the menu; that's accepted for playtests (ADR 0011).
log "switching to $tag"
compose_up || rollback "containers did not become healthy"

log "checking /health"
wait_healthy || rollback "/health did not report version $tag"

# Through Caddy, as a browser would see it. Only a warning: on the very first deploy the
# certificate may still be on its way, or DNS may not point here yet.
insecure=()
[[ $site == localhost ]] && insecure=(--insecure) # Caddy's internal CA, local testing only
public_ok=false
for _ in $(seq 1 12); do
  if curl -fsS --max-time 5 "${insecure[@]}" --resolve "$site:443:127.0.0.1" \
    "https://$site/health" >/dev/null 2>&1; then
    public_ok=true
    break
  fi
  sleep 5
done
if [[ $public_ok == true ]]; then
  log "https://$site/health is OK through Caddy"
else
  log "WARNING: https://$site/health failed through Caddy. Check DNS and 'docker compose logs caddy' (docs/DEPLOY.md, Troubleshooting)"
fi

# Record the release: .env now names it, so plain `docker compose` commands (logs, exec) use the
# running tag.
tmp=$(mktemp "$FCH_DIR/.env.XXXXXX")
grep -v '^FCH_TAG=' .env >"$tmp" || true
printf 'FCH_TAG=%s\n' "$tag" >>"$tmp"
chmod 600 "$tmp"
mv "$tmp" .env
printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$tag" >>releases.log
rm -rf .rollback

# Keep the images for this release and the previous one (for a quick rollback); remove older
# Hollowman images and dangling layers to save disk. Only this stack's own server and Caddy
# repositories are touched.
keep="$tag ${previous_tag:-}"
for repository in $(compose config --images | grep -E -- '-(server|caddy):' | sed 's/:[^:]*$//'); do
  docker image ls "$repository" --format '{{.Tag}}' | while read -r old_tag; do
    [[ " $keep " == *" $old_tag "* ]] || docker image rm "$repository:$old_tag" >/dev/null 2>&1 || true
  done
done
docker image prune -f >/dev/null

log "deployed $tag"
