import { pino, type Logger } from 'pino';
import type { LogLevel } from './config';
import { SERVICE_NAME } from './health';

/** Structured JSON logs (one object per line) to stdout. */
export function createLogger(level: LogLevel, destination?: pino.DestinationStream): Logger {
  return pino(
    { level, base: { service: SERVICE_NAME }, timestamp: pino.stdTimeFunctions.isoTime },
    destination,
  );
}

export type { Logger };
