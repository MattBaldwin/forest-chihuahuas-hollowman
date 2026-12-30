import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createEndpoint, createRouter, matchMaker, Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { GAME_ROOM_NAME } from '@fch/protocol';
import type { ServerConfig } from './config';
import { gameEndpoints } from './games-api';
import { healthInfo, serverVersion } from './health';
import type { Logger } from './logger';
import { corsHeadersFor, isOriginAllowed } from './origins';
import { voiceFactory } from './hollowman/voice-factory';
import { GameRoom } from './rooms/game-room';
import { worldgenPool } from './worldgen/pool';

export interface GameServer {
  readonly colyseus: Server;
  readonly http: HttpServer;
  /** Start listening; resolves with the bound port. */
  listen(): Promise<number>;
  /** Stop accepting players, let rooms close, then close the HTTP server. */
  shutdown(): Promise<void>;
}

/**
 * The Colyseus server: WebSocket transport, `/health`, host/join-by-code endpoints, the
 * `GameRoom`, and origin checks. Rooms adapt the sim to the network and hold no game rules.
 */
export function createGameServer(config: ServerConfig, logger: Logger): GameServer {
  const startedAt = Date.now();
  const version = serverVersion();
  const http = createServer();
  const transport = new WebSocketTransport({
    server: http,
    verifyClient: ({ origin }: { origin?: string }) => {
      const ok = isOriginAllowed(origin, config.allowedOrigins);
      if (!ok) logger.warn({ origin }, 'rejected websocket from disallowed origin');
      return ok;
    },
  });
  const colyseus = new Server({
    transport,
    greet: false,
    // We own signal handling (see main.ts) so shutdown is logged and bounded.
    gracefullyShutdown: false,
    logger: logger.child({ component: 'colyseus' }),
  });
  colyseus.router = createRouter({
    health: createEndpoint('/health', { method: 'GET' }, async () =>
      Response.json(healthInfo(version, startedAt, Date.now())),
    ),
    ...gameEndpoints(logger.child({ component: 'games' })),
  });
  colyseus.define(GAME_ROOM_NAME, GameRoom);
  // Sim tick timings, one line per room per minute; warn when a room is over its tick budget.
  const simLog = logger.child({ component: 'sim' });
  GameRoom.tickReporter = (report) =>
    report.overBudget
      ? simLog.warn(report, 'room tick over budget')
      : simLog.info(report, 'room tick time');
  GameRoom.createdReporter = (report) => simLog.info(report, 'room created');
  // The Hollowman's chat lines (#230): which voice, and why a line fell back (never chat text).
  const hollowLog = logger.child({ component: 'hollowman' });
  const { voice, model, effort, maxCallsPerRoom, arc } = config.hollowman;
  hollowLog.info({ voice, model, effort, maxCallsPerRoom, arc }, 'hollowman voice');
  GameRoom.voiceFor = voiceFactory(config.hollowman, (event) =>
    hollowLog.debug(event, 'hollowman line'),
  );
  GameRoom.infiltratorArcId = config.hollowman.arc;
  GameRoom.lootContainers = config.lootContainers;
  GameRoom.downedRules = config.downedRules;
  GameRoom.devMode = config.devMode;
  if (config.devMode) logger.warn('DEV_MODE=on: players may run developer console commands');
  // Colyseus defaults to `Access-Control-Allow-Origin: *`; only echo allowed origins instead.
  delete (matchMaker.controller.DEFAULT_CORS_HEADERS as Record<string, string>)[
    'Access-Control-Allow-Origin'
  ];
  matchMaker.controller.getCorsHeaders = (headers: Headers) =>
    corsHeadersFor(headers.get('origin'), config.allowedOrigins);

  let stopping: Promise<void> | null = null;
  return {
    colyseus,
    http,
    async listen() {
      await colyseus.listen(config.port, config.host);
      const port = (http.address() as AddressInfo).port;
      logger.info(
        { port, host: config.host, version, allowedOrigins: config.allowedOrigins },
        'server listening',
      );
      return port;
    },
    shutdown() {
      stopping ??= (async () => {
        logger.info('shutting down');
        await colyseus.gracefullyShutdown(false);
        if (http.listening) await new Promise<void>((resolve) => http.close(() => resolve()));
        await worldgenPool.close();
        logger.info('shutdown complete');
      })();
      return stopping;
    },
  };
}
