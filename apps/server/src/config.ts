import { z } from 'zod';

/** Log levels, most to least severe (pino's names). */
export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface ServerConfig {
  port: number;
  host: string;
  /** Browser origins allowed to call the HTTP API and open WebSockets. `['*']` allows any. */
  allowedOrigins: readonly string[];
  logLevel: LogLevel;
  /** How long to wait for rooms to close on SIGTERM before exiting anyway. */
  shutdownTimeoutMs: number;
  /**
   * Lootable containers in this server's games (#37): off unless `LOOT_CONTAINERS=on`. Every
   * session preset has them off until their art passes review; dev and test servers may turn
   * them on.
   */
  lootContainers: boolean;
  /**
   * The downed rules in this server's games (#42): off unless `DOWNED_RULES=on`. Every session
   * preset has them off until their screens pass review; dev and test servers may turn them on.
   */
  downedRules: boolean;
  /**
   * The developer console (#30): off unless `DEV_MODE=on`. On, a player in this server's games
   * may run console commands (`phase set NIGHT`, `tp x z`); never on a public server.
   */
  devMode: boolean;
  /** The Hollowman's generated chat lines (#230). */
  hollowman: HollowmanConfig;
}

/** How the Hollowman's chat lines are written (#230; ADR 0052). */
export interface HollowmanConfig {
  /**
   * `MODEL`: the Claude API writes them (needs `apiKey`), with fallback lines when it fails.
   * `FALLBACK`: content fallback lines only (the default with no key). `MOCK`: a scripted
   * stand-in for the API, for end-to-end tests (never a real call).
   */
  voice: 'MODEL' | 'FALLBACK' | 'MOCK';
  /** `ANTHROPIC_API_KEY`, from the environment only. Never logged. */
  apiKey: string | null;
  /** The model ID (owner decision: Claude Haiku 5.5). One value to change it. */
  model: string;
  effort: HollowmanEffort;
  /** A model call that takes longer is abandoned for a fallback line. */
  timeoutMs: number;
  /** Cost guard: model calls per room, at most; after that, fallback lines. */
  maxCallsPerRoom: number;
  /** An `infiltrator-arc` content id, or null for the content's default arc. */
  arc: string | null;
}

export const HOLLOWMAN_EFFORTS = ['low', 'medium', 'high'] as const;
export type HollowmanEffort = (typeof HOLLOWMAN_EFFORTS)[number];

/** The model the owner chose for his lines (#230): cheap and quick enough to read as typing. */
export const DEFAULT_HOLLOWMAN_MODEL = 'claude-haiku-5-5';

const DEFAULT_ORIGINS = 'http://localhost:5173,http://localhost:4173';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(2567),
  HOST: z.string().min(1).default('0.0.0.0'),
  ALLOWED_ORIGINS: z.string().default(DEFAULT_ORIGINS),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(0).default(10_000),
  LOOT_CONTAINERS: z.enum(['on', 'off']).default('off'),
  DOWNED_RULES: z.enum(['on', 'off']).default('off'),
  DEV_MODE: z.enum(['on', 'off']).default('off'),
  ANTHROPIC_API_KEY: z.string().optional(),
  HOLLOWMAN_VOICE: z.enum(['auto', 'model', 'fallback', 'mock']).default('auto'),
  HOLLOWMAN_MODEL: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]*$/)
    .default(DEFAULT_HOLLOWMAN_MODEL),
  HOLLOWMAN_EFFORT: z.enum(HOLLOWMAN_EFFORTS).default('low'),
  HOLLOWMAN_TIMEOUT_MS: z.coerce.number().int().min(500).max(30_000).default(4000),
  HOLLOWMAN_MAX_CALLS_PER_ROOM: z.coerce.number().int().min(0).max(1000).default(40),
  HOLLOWMAN_ARC: z
    .string()
    .regex(/^infiltrator-arc\.[a-z0-9-]+$/)
    .optional(),
});

/**
 * `auto` (the default): the model when a key is set, fallback lines when not. `model` without a
 * key is a configuration error rather than a silent downgrade.
 */
function hollowmanConfig(e: z.infer<typeof EnvSchema>): HollowmanConfig {
  const apiKey = e.ANTHROPIC_API_KEY ?? null;
  if (e.HOLLOWMAN_VOICE === 'model' && !apiKey) {
    throw new ConfigError(
      'Invalid server configuration: HOLLOWMAN_VOICE=model needs ANTHROPIC_API_KEY',
    );
  }
  const voice =
    e.HOLLOWMAN_VOICE === 'mock'
      ? 'MOCK'
      : e.HOLLOWMAN_VOICE === 'fallback' || !apiKey
        ? 'FALLBACK'
        : 'MODEL';
  return {
    voice,
    apiKey: voice === 'MODEL' ? apiKey : null,
    model: e.HOLLOWMAN_MODEL,
    effort: e.HOLLOWMAN_EFFORT,
    timeoutMs: e.HOLLOWMAN_TIMEOUT_MS,
    maxCallsPerRoom: e.HOLLOWMAN_MAX_CALLS_PER_ROOM,
    arc: e.HOLLOWMAN_ARC ?? null,
  };
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/** Read server config from environment variables (see `.env.example`). Empty values use defaults. */
export function loadConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ServerConfig {
  const cleaned = Object.fromEntries(
    Object.keys(EnvSchema.shape).map((k) => [k, env[k]?.trim() ? env[k]!.trim() : undefined]),
  );
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ConfigError(`Invalid server configuration: ${problems}`);
  }
  const e = parsed.data;
  return {
    port: e.PORT,
    host: e.HOST,
    allowedOrigins: e.ALLOWED_ORIGINS.split(',')
      .map((o) => o.trim().replace(/\/+$/, ''))
      .filter(Boolean),
    logLevel: e.LOG_LEVEL,
    shutdownTimeoutMs: e.SHUTDOWN_TIMEOUT_MS,
    lootContainers: e.LOOT_CONTAINERS === 'on',
    downedRules: e.DOWNED_RULES === 'on',
    devMode: e.DEV_MODE === 'on',
    hollowman: hollowmanConfig(e),
  };
}
