import { createEndpoint, matchMaker } from '@colyseus/core';
import {
  GAME_ROOM_NAME,
  parseGameCode,
  type GameErrorResponse,
  type JoinGameResponse,
} from '@fch/protocol';
import { GameError } from './game-errors';
import type { Logger } from './logger';
import { validateJoinOptions, type GameRoomMetadata } from './rooms/game-room';

/** Path params arrive percent-encoded; malformed encodings are just invalid codes. */
function decodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return '';
  }
}

function errorResponse(error: GameError): Response {
  const body: GameErrorResponse = error.toBody();
  return Response.json(body, { status: error.code });
}

async function respond(logger: Logger, work: () => Promise<JoinGameResponse>): Promise<Response> {
  try {
    return Response.json(await work());
  } catch (error) {
    if (error instanceof GameError) return errorResponse(error);
    logger.error({ err: error }, 'host/join failed');
    return errorResponse(new GameError('INTERNAL'));
  }
}

/** Join by code: normalize, resolve to the room, and turn matchmaker failures into protocol codes. */
export async function joinByCode(rawCode: string, body: unknown): Promise<JoinGameResponse> {
  const options = validateJoinOptions(body);
  const code = parseGameCode(rawCode);
  if (!code) throw new GameError('INVALID_CODE');
  const [room] = await matchMaker.query({ roomId: code, name: GAME_ROOM_NAME });
  if (!room) throw new GameError('INVALID_CODE');
  if (room.clients >= room.maxClients) throw new GameError('ROOM_FULL');
  if ((room.metadata as Partial<GameRoomMetadata> | undefined)?.acceptingPlayers === false) {
    throw new GameError('LATE_JOIN_CLOSED');
  }
  try {
    return { code, reservation: await matchMaker.joinById(code, options) };
  } catch (error) {
    if (error instanceof GameError) throw error;
    // Lost a race: the room filled up (locked), started or closed between the lookup and the
    // reservation.
    const [after] = await matchMaker.query({ roomId: code });
    if (!after) throw new GameError('INVALID_CODE');
    const closed = (after.metadata as Partial<GameRoomMetadata> | undefined)?.acceptingPlayers;
    throw new GameError(closed === false ? 'LATE_JOIN_CLOSED' : 'ROOM_FULL');
  }
}

/** Host: create a room; its id is the newly allocated game code. */
export async function hostGame(body: unknown): Promise<JoinGameResponse> {
  const options = validateJoinOptions(body);
  const reservation = await matchMaker.create(GAME_ROOM_NAME, options);
  return { code: reservation.roomId, reservation };
}

/** `POST /games` (host) and `POST /games/:code/join` (join by code). */
export function gameEndpoints(logger: Logger) {
  return {
    hostGame: createEndpoint('/games', { method: 'POST' }, async (ctx) =>
      respond(logger, () => hostGame(ctx.body)),
    ),
    joinGame: createEndpoint('/games/:code/join', { method: 'POST' }, async (ctx) =>
      respond(logger, () => joinByCode(decodeParam(ctx.params.code), ctx.body)),
    ),
  };
}
