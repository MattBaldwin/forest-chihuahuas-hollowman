/** Server entry point: `pnpm --filter @fch/server dev` (watch) or `node dist/main.js` (production). */
import { createGameServer } from './app';
import { ConfigError, loadConfig, type ServerConfig } from './config';
import { createLogger } from './logger';
import { installShutdownHandlers } from './shutdown';
import { worldgenPool } from './worldgen/pool';

let config: ServerConfig;
try {
  config = loadConfig();
} catch (err) {
  if (err instanceof ConfigError) {
    console.error(err.message);
    process.exit(1);
  }
  throw err;
}
const logger = createLogger(config.logLevel);
const server = createGameServer(config, logger);
installShutdownHandlers(process, server, logger, config.shutdownTimeoutMs);
// Load the worldgen workers and their content now, so the first host does not wait for them.
worldgenPool.warm();
try {
  await server.listen();
} catch (err) {
  logger.fatal({ err }, 'failed to start');
  process.exit(1);
}
