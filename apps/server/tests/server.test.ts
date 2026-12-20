import { Writable } from 'node:stream';
import { PROTOCOL_VERSION } from '@fch/protocol';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createGameServer, type GameServer } from '../src/app';
import { loadConfig } from '../src/config';
import { createLogger } from '../src/logger';
import { installShutdownHandlers } from '../src/shutdown';
import { serverWorldVersion } from '../src/world';

const lines: Record<string, unknown>[] = [];
const sink = new Writable({
  write(chunk, _enc, done) {
    for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line));
    done();
  },
});

let server: GameServer;
let base: string;

beforeAll(async () => {
  const config = loadConfig({
    PORT: '0',
    HOST: '127.0.0.1',
    ALLOWED_ORIGINS: 'https://play.example.com',
  });
  server = createGameServer(config, createLogger('info', sink));
  const port = await server.listen();
  base = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await server.shutdown();
});

function openSocket(origin: string): Promise<'open' | number> {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/abc/xyz`, {
      headers: { Origin: origin },
    });
    ws.on('open', () => {
      ws.close();
      resolve('open');
    });
    ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
    ws.on('error', () => resolve(0));
  });
}

describe('game server', () => {
  it('serves /health with version info', async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toMatchObject({
      status: 'ok',
      service: '@fch/server',
      protocolVersion: PROTOCOL_VERSION,
    });
    expect(typeof body.version).toBe('string');
    // What a client's world must match (#149); the smoke test hosts with these.
    expect(body).toMatchObject(serverWorldVersion());
  });

  it('applies CORS only for allowed origins', async () => {
    const ok = await fetch(`${base}/health`, { headers: { Origin: 'https://play.example.com' } });
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://play.example.com');
    const bad = await fetch(`${base}/health`, { headers: { Origin: 'https://evil.example' } });
    expect(bad.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects WebSocket upgrades from disallowed origins', async () => {
    expect(await openSocket('https://evil.example')).toBe(401);
  });

  it('writes structured JSON logs', () => {
    const listening = lines.find((l) => l.msg === 'server listening');
    expect(listening).toMatchObject({ service: '@fch/server', level: 30 });
  });
});

describe('shutdown handlers', () => {
  function fakeProcess() {
    const handlers = new Map<string, () => void>();
    return {
      handlers,
      once: (event: string, fn: () => void) => handlers.set(event, fn),
      exit: vi.fn(),
    };
  }
  const log = createLogger('silent');

  it('exits 0 after a graceful shutdown on SIGTERM', async () => {
    const proc = fakeProcess();
    const stop = vi.fn(async () => {});
    installShutdownHandlers(proc, { shutdown: stop }, log, 1000);
    proc.handlers.get('SIGTERM')!();
    await vi.waitFor(() => expect(proc.exit).toHaveBeenCalledWith(0));
    expect(stop).toHaveBeenCalledOnce();
    expect(proc.handlers.has('SIGINT')).toBe(true);
  });

  it('exits 1 when shutdown fails or times out', async () => {
    const failing = fakeProcess();
    installShutdownHandlers(
      failing,
      { shutdown: async () => Promise.reject(new Error('boom')) },
      log,
      1000,
    );
    failing.handlers.get('SIGINT')!();
    await vi.waitFor(() => expect(failing.exit).toHaveBeenCalledWith(1));

    vi.useFakeTimers();
    const hanging = fakeProcess();
    installShutdownHandlers(hanging, { shutdown: () => new Promise(() => {}) }, log, 50);
    hanging.handlers.get('SIGTERM')!();
    vi.advanceTimersByTime(60);
    expect(hanging.exit).toHaveBeenCalledWith(1);
    vi.useRealTimers();
  });
});
