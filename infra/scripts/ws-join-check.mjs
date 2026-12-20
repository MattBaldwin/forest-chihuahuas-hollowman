// LOCAL / CI TEST ONLY (infra/scripts/local-smoke.sh). Two players host and join one game
// through Caddy, the way the client does: POST /ws/games (host) and /ws/games/{code}/join over
// HTTPS, then each opens its WebSocket at /ws/{processId}/{roomId} and waits for the server's
// JOIN_ROOM handshake. Needs only Node 22+ (global fetch and WebSocket), no packages.
//
//   node ws-join-check.mjs https://localhost/ws
//
// The smoke test runs it in a node:22 container with NODE_TLS_REJECT_UNAUTHORIZED=0, because
// a `localhost` site gets its certificate from Caddy's internal CA.

const JOIN_ROOM = 10; // Colyseus protocol code for the join handshake.
const TIMEOUT_MS = 15_000;

const base = (process.argv[2] ?? '').replace(/\/+$/, '');
if (!base) {
  console.error('usage: node ws-join-check.mjs <server url, e.g. https://localhost/ws>');
  process.exit(2);
}
const origin = new URL(base).origin;

// The versions a client must match: protocol, worldgen and world content (#149), from /health.
async function seat(path, displayName, health) {
  const { protocolVersion, worldgenVersion, worldContentHash } = health;
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ displayName, protocolVersion, worldgenVersion, worldContentHash }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.reservation) {
    throw new Error(`POST ${path} answered ${res.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

function connect({ reservation }, who) {
  const { processId, roomId, sessionId } = reservation;
  const url = new URL(`${base}/${processId}/${roomId}`);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('sessionId', sessionId);
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`${who}: no JOIN_ROOM within ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    ws.addEventListener('message', (event) => {
      const bytes = new Uint8Array(event.data);
      if (bytes[0] !== JOIN_ROOM) return;
      clearTimeout(timer);
      ws.send(new Uint8Array([JOIN_ROOM])); // acknowledge, as the SDK does
      resolve(ws);
    });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error(`${who}: WebSocket error connecting to ${url.pathname}`));
    });
    ws.addEventListener('close', (event) => {
      clearTimeout(timer);
      reject(new Error(`${who}: WebSocket closed (${event.code}) before joining`));
    });
  });
}

try {
  const health = await (await fetch(`${new URL(base).origin}/health`)).json();
  const host = await seat('/games', 'Smoke Host', health);
  const hostSocket = await connect(host, 'host');
  const guest = await seat(`/games/${encodeURIComponent(host.code)}/join`, 'Smoke Guest', health);
  if (guest.code !== host.code) throw new Error(`joined ${guest.code}, not ${host.code}`);
  const guestSocket = await connect(guest, 'guest');
  console.log(`two players joined game ${host.code} over ${base.replace(/^http/, 'ws')}`);
  for (const ws of [hostSocket, guestSocket]) ws.close();
  process.exit(0);
} catch (error) {
  console.error(String(error));
  process.exit(1);
}
