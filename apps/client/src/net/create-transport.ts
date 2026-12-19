import { MAX_PLAYERS, TICK_MS } from '@fch/protocol';
import { testStaticWorld } from '@fch/sim/test-arena';
import { INTERPOLATION_DELAY_MS } from './entity-mirror';
import { parseNetworkConditions, SimulatedNetworkTransport } from './network-simulator';
import type { ResumeTicket } from './resume-ticket';
import type { GameTransport } from './transport';

/** What the GAME scene was asked to start (scene params). */
export type GameLaunch =
  | { mode: 'SINGLE_PLAYER' }
  | { mode: 'MULTIPLAYER'; host: true }
  | { mode: 'MULTIPLAYER'; host: false; code: string }
  | { mode: 'MULTIPLAYER'; resume: ResumeTicket };

function isResumeTicket(value: unknown): value is ResumeTicket {
  const v = value as Partial<ResumeTicket> | null;
  return typeof v?.token === 'string' && typeof v.code === 'string';
}

/** Read launch params passed to the GAME scene; anything unrecognized is single player. */
export function parseGameLaunch(params: Readonly<Record<string, unknown>>): GameLaunch {
  if (params.mode !== 'MULTIPLAYER') return { mode: 'SINGLE_PLAYER' };
  if (isResumeTicket(params.resume)) return { mode: 'MULTIPLAYER', resume: params.resume };
  if (typeof params.code === 'string')
    return { mode: 'MULTIPLAYER', host: false, code: params.code };
  return { mode: 'MULTIPLAYER', host: true };
}

type PageLocation = Pick<Location, 'protocol' | 'hostname'>;
const FALLBACK_PAGE: PageLocation = { protocol: 'http:', hostname: 'localhost' };

/** Game server base URL: `VITE_SERVER_URL`, else port 2567 on the page's host (local dev). */
export function serverUrl(
  env: { VITE_SERVER_URL?: string } = import.meta.env,
  page: PageLocation = globalThis.location ?? FALLBACK_PAGE,
): string {
  const configured = env.VITE_SERVER_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  return `${page.protocol}//${page.hostname}:2567`;
}

export interface TransportChoice {
  transport: GameTransport;
  interpolationDelayMs: number;
}

/**
 * Pick the transport for a launch. In dev builds, `?lag=&jitter=&loss=` wraps it in the network
 * simulator, and the interpolation delay grows by the jitter so remote motion stays smooth.
 * Transports load on demand, so the menu bundle carries neither the Colyseus SDK nor the sim.
 */
export async function createTransport(
  launch: GameLaunch,
  displayName: string,
  search = globalThis.location?.search ?? '',
  dev = import.meta.env.DEV,
): Promise<TransportChoice> {
  let transport: GameTransport;
  let delay: number;
  if (launch.mode === 'MULTIPLAYER') {
    const { ColyseusTransport } = await import('./colyseus-transport');
    transport = new ColyseusTransport({
      serverUrl: serverUrl(),
      displayName,
      request:
        'resume' in launch
          ? { resume: launch.resume }
          : launch.host
            ? { host: true }
            : { host: false, code: launch.code },
    });
    delay = INTERPOLATION_DELAY_MS;
  } else {
    // Single player: the sim in a Web Worker. Still the test scene for now: the local player
    // plus scripted bots in the test arena.
    const [{ WorkerTransport }, { releaseSimWorker, takeSimWorker }] = await Promise.all([
      import('./worker-transport'),
      import('./sim-worker-pool'),
    ]);
    const options = {
      seed: 'test-scene',
      displayName,
      staticWorld: testStaticWorld(),
      bots: MAX_PLAYERS - 1,
    };
    // The worker is handed back when the game ends and reused for the next one.
    transport = new WorkerTransport(takeSimWorker(), options, releaseSimWorker);
    delay = TICK_MS;
  }
  const conditions = dev ? parseNetworkConditions(search) : null;
  if (conditions) {
    transport = new SimulatedNetworkTransport(transport, conditions);
    delay += conditions.jitterMs;
  }
  return { transport, interpolationDelayMs: delay };
}
