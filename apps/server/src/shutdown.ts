import type { Logger } from './logger';

export interface Stoppable {
  shutdown(): Promise<void>;
}

export interface ProcessLike {
  once(event: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
  exit(code?: number): never | void;
}

/**
 * On SIGTERM or SIGINT: shut down gracefully, then exit 0. If shutdown takes
 * longer than `timeoutMs` (or fails), exit 1 so the orchestrator is not kept waiting.
 */
export function installShutdownHandlers(
  proc: ProcessLike,
  server: Stoppable,
  logger: Logger,
  timeoutMs: number,
): void {
  const handle = (signal: string) => {
    logger.info({ signal }, 'received signal');
    const timer = setTimeout(() => {
      logger.error({ timeoutMs }, 'shutdown timed out; exiting');
      proc.exit(1);
    }, timeoutMs);
    timer.unref?.();
    server.shutdown().then(
      () => {
        clearTimeout(timer);
        proc.exit(0);
      },
      (err: unknown) => {
        clearTimeout(timer);
        logger.error({ err }, 'shutdown failed');
        proc.exit(1);
      },
    );
  };
  proc.once('SIGTERM', () => handle('SIGTERM'));
  proc.once('SIGINT', () => handle('SIGINT'));
}
