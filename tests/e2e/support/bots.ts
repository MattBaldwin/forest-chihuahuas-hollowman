import { Client, type Room } from '@colyseus/sdk';
import {
  PROTOCOL_VERSION,
  joinGamePath,
  type GameErrorResponse,
  type JoinGameOptions,
  type JoinGameResponse,
} from '@fch/protocol';
import { SERVER_URL } from './env';

let worldVersion: Promise<{ worldgenVersion: number; worldContentHash: string }> | null = null;

/** The server's worldgen version and content hash (#149), which a join must match. */
function serverWorldVersion() {
  worldVersion ??= fetch(`${SERVER_URL}/health`)
    .then((res) => res.json() as Promise<{ worldgenVersion: number; worldContentHash: string }>)
    .then(({ worldgenVersion, worldContentHash }) => ({ worldgenVersion, worldContentHash }));
  return worldVersion;
}

/** Ask the server for a seat in game `code` (the HTTP half of joining). */
export async function requestSeat(
  code: string,
  displayName: string,
): Promise<{ status: number; body: JoinGameResponse | GameErrorResponse }> {
  const res = await fetch(`${SERVER_URL}${joinGamePath(code)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      displayName,
      protocolVersion: PROTOCOL_VERSION,
      ...(await serverWorldVersion()),
    } satisfies JoinGameOptions),
  });
  return { status: res.status, body: (await res.json()) as JoinGameResponse | GameErrorResponse };
}

/**
 * Headless players (no browser): they take real seats over WebSockets, which is all a
 * capacity test needs. Call `leave()` when done.
 */
export async function joinBots(
  code: string,
  count: number,
): Promise<{ rooms: Room[]; leave(): Promise<void> }> {
  const client = new Client(SERVER_URL);
  const rooms: Room[] = [];
  for (let i = 0; i < count; i++) {
    const { status, body } = await requestSeat(code, `Bot ${i + 1}`);
    if (status !== 200) throw new Error(`Bot ${i + 1} could not join: ${JSON.stringify(body)}`);
    const room = await client.consumeSeatReservation(
      (body as JoinGameResponse).reservation as never,
    );
    room.onMessage('*', () => {}); // bots ignore the game's messages
    rooms.push(room);
  }
  return {
    rooms,
    leave: async () => {
      await Promise.all(rooms.map((room) => room.leave(true).catch(() => {})));
    },
  };
}
