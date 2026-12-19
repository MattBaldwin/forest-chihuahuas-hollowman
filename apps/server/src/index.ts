/** @fch/server: Colyseus game server, a thin adapter between the network and the sim. */
export const PACKAGE_NAME = '@fch/server';
export { createGameServer, type GameServer } from './app';
export { ConfigError, loadConfig, LOG_LEVELS, type LogLevel, type ServerConfig } from './config';
export { healthInfo, serverVersion, SERVICE_NAME, type HealthInfo } from './health';
export { createLogger } from './logger';
export { corsHeadersFor, isOriginAllowed } from './origins';
export { installShutdownHandlers } from './shutdown';
