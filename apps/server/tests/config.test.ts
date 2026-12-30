import { PROTOCOL_VERSION } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';
import { healthInfo, serverVersion } from '../src/health';
import { serverWorldVersion } from '../src/world';
import { corsHeadersFor, isOriginAllowed } from '../src/origins';
import pkg from '../package.json' with { type: 'json' };

describe('loadConfig', () => {
  it('uses defaults for missing or empty values', () => {
    expect(loadConfig({ PORT: '', LOG_LEVEL: '  ' })).toEqual({
      port: 2567,
      host: '0.0.0.0',
      allowedOrigins: ['http://localhost:5173', 'http://localhost:4173'],
      logLevel: 'info',
      shutdownTimeoutMs: 10_000,
      lootContainers: false,
      downedRules: false,
      devMode: false,
      hollowman: {
        voice: 'FALLBACK',
        apiKey: null,
        model: 'claude-haiku-5-5',
        effort: 'low',
        timeoutMs: 4000,
        maxCallsPerRoom: 40,
        arc: null,
      },
    });
  });
  it('reads every variable', () => {
    const c = loadConfig({
      PORT: '8080',
      HOST: '127.0.0.1',
      ALLOWED_ORIGINS: 'https://play.example.com/, https://beta.example.com',
      LOG_LEVEL: 'debug',
      SHUTDOWN_TIMEOUT_MS: '2500',
      LOOT_CONTAINERS: 'on',
      DOWNED_RULES: 'on',
      DEV_MODE: 'on',
      ANTHROPIC_API_KEY: 'test-key-not-real',
      HOLLOWMAN_MODEL: 'claude-opus-5-6',
      HOLLOWMAN_EFFORT: 'medium',
      HOLLOWMAN_TIMEOUT_MS: '3000',
      HOLLOWMAN_MAX_CALLS_PER_ROOM: '10',
      HOLLOWMAN_ARC: 'infiltrator-arc.rehearsal',
    });
    expect(c).toEqual({
      port: 8080,
      host: '127.0.0.1',
      allowedOrigins: ['https://play.example.com', 'https://beta.example.com'],
      logLevel: 'debug',
      shutdownTimeoutMs: 2500,
      lootContainers: true,
      downedRules: true,
      devMode: true,
      hollowman: {
        voice: 'MODEL',
        apiKey: 'test-key-not-real',
        model: 'claude-opus-5-6',
        effort: 'medium',
        timeoutMs: 3000,
        maxCallsPerRoom: 10,
        arc: 'infiltrator-arc.rehearsal',
      },
    });
  });
  it('chooses the Hollowman voice from the key and HOLLOWMAN_VOICE', () => {
    expect(loadConfig({ HOLLOWMAN_VOICE: 'mock' }).hollowman).toMatchObject({ voice: 'MOCK' });
    expect(
      loadConfig({ ANTHROPIC_API_KEY: 'k', HOLLOWMAN_VOICE: 'fallback' }).hollowman,
    ).toMatchObject({ voice: 'FALLBACK', apiKey: null });
    expect(() => loadConfig({ HOLLOWMAN_VOICE: 'model' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ HOLLOWMAN_ARC: 'other.thing' })).toThrow(/HOLLOWMAN_ARC/);
    expect(() => loadConfig({ HOLLOWMAN_MAX_CALLS_PER_ROOM: '-1' })).toThrow(ConfigError);
  });
  it('rejects invalid values with a readable error', () => {
    expect(() => loadConfig({ PORT: 'eighty' })).toThrow(ConfigError);
    expect(() => loadConfig({ PORT: '70000' })).toThrow(/PORT/);
    expect(() => loadConfig({ LOG_LEVEL: 'loud' })).toThrow(/LOG_LEVEL/);
  });
});

describe('origins', () => {
  const allowed = ['https://play.example.com'];
  it('allows listed origins and requests without an Origin', () => {
    expect(isOriginAllowed('https://play.example.com', allowed)).toBe(true);
    expect(isOriginAllowed('https://play.example.com/', allowed)).toBe(true);
    expect(isOriginAllowed(undefined, allowed)).toBe(true);
    expect(isOriginAllowed('https://evil.example', allowed)).toBe(false);
    expect(isOriginAllowed('https://anything', ['*'])).toBe(true);
  });
  it('echoes only allowed origins in CORS headers', () => {
    expect(corsHeadersFor('https://play.example.com', allowed)['Access-Control-Allow-Origin']).toBe(
      'https://play.example.com',
    );
    expect(
      corsHeadersFor('https://evil.example', allowed)['Access-Control-Allow-Origin'],
    ).toBeUndefined();
    expect(corsHeadersFor(null, allowed)).toEqual({ Vary: 'Origin' });
    expect(corsHeadersFor('https://x', ['*'])['Access-Control-Allow-Origin']).toBe('*');
  });
});

describe('health', () => {
  it('reports status, version, protocol, world version and uptime', () => {
    expect(healthInfo('1.2.3', 1000, 4600)).toEqual({
      status: 'ok',
      service: '@fch/server',
      version: '1.2.3',
      protocolVersion: PROTOCOL_VERSION,
      ...serverWorldVersion(),
      uptimeSeconds: 4,
    });
    expect(healthInfo('v', 5000, 1000).uptimeSeconds).toBe(0);
  });
  it('reports the deployed commit as the version when provided', () => {
    expect(serverVersion({})).toBe(pkg.version);
    expect(serverVersion({ GIT_SHA: '  ' })).toBe(pkg.version);
    const sha = '0123456789abcdef0123456789abcdef01234567';
    expect(serverVersion({ GIT_SHA: sha })).toBe(sha);
  });
});
