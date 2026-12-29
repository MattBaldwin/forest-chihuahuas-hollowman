import {
  PROTOCOL_VERSION,
  SERVER_TICK_HZ,
  type ServerMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameSession, WORLD_WAIT_MAX_MS } from '../src/net/game-session';
import { LocalGameHost } from '../src/net/local-host';
import type { GameTransport } from '../src/net/transport';
import { setPauseReason } from '../src/state/game-store';
import { gameShown } from '../src/scenes/world-shown';

/**
 * #353: single player's world waits at tick 0 until the game is shown and takes input. Behind
 * the loading screen nothing strikes, no clock runs and no fire burns down (a sparring duelist
 * once downed the player there, and the "You're down" card's arrival was over before its first
 * frame). A server's world never waits for a client.
 */

const welcome = (mode: WelcomeMessage['mode']): WelcomeMessage => ({
  type: 'WELCOME',
  protocolVersion: PROTOCOL_VERSION,
  playerId: 'me',
  entityId: 1,
  mode,
  code: null,
  seed: 's',
  tick: 0,
});

/** A transport that records what the session asks of the authority. */
function transport(mode: WelcomeMessage['mode']) {
  const paused: boolean[] = [];
  const inputs: number[] = [];
  const none = () => () => undefined;
  const t: GameTransport = {
    connect: () => Promise.resolve(welcome(mode)),
    sendInput: (c) => void inputs.push(c.length),
    sendIntent: () => 0,
    setPaused: (p) => void paused.push(p),
    onSnapshot: none,
    onEvent: none,
    onIntentResult: none,
    onLobby: none,
    onConnectionChange: none,
    onDisconnect: none,
    disconnect: () => undefined,
  };
  /** Whether the authority is held now (the last thing asked of it). */
  const held = () => paused.at(-1) === true;
  return { t, paused, inputs, held };
}

let session: GameSession | null = null;
afterEach(() => {
  session?.stop();
  session = null;
  vi.useRealTimers();
});

describe('the world waits for the game to be shown (#353)', () => {
  it('the local host starts held: no tick passes, however long loading takes', async () => {
    let now = 0;
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      {
        seed: 'test',
        displayName: 'Solo',
        staticWorld: testStaticWorld(),
        bots: 0,
        startHeld: true,
      },
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    const snapshots = () => sent.filter((m) => m.type === 'SNAPSHOT').length;
    // The starting snapshot is there, so the scene can draw its first frame.
    const first = snapshots();
    expect(first).toBe(1);
    const step = 1000 / SERVER_TICK_HZ;
    for (let t = 0; t < 10_000; t += step / 2) {
      now += step / 2;
      host.update();
    }
    expect(snapshots()).toBe(first);
    // Let go: the first step is one tick, the 10 s of loading never caught up.
    host.setPaused(false);
    now += step;
    host.update();
    expect(snapshots()).toBe(first + 1);
    host.stop();
  });

  it('single player: held from the start, inputs not sent, let go once shown', async () => {
    const { t, inputs, held } = transport('SINGLE_PLAYER');
    session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    expect(session.worldWaitsForShown).toBe(true);
    expect(held()).toBe(true);
    session.sendInput({ tick: 1 } as never);
    expect(inputs).toEqual([]);
    session.worldShown();
    expect(session.worldWaitsForShown).toBe(false);
    expect(held()).toBe(false);
  });

  it('the bag or the page away (#406) and this hold never lift each other', async () => {
    const { t, held } = transport('SINGLE_PLAYER');
    session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    // The page goes away and comes back while loading: still held, the game is not shown yet.
    setPauseReason('HIDDEN', true);
    setPauseReason('HIDDEN', false);
    expect(held()).toBe(true);
    // Shown while the bag is open: the bag still holds it, until it closes.
    setPauseReason('PANEL', true);
    session.worldShown();
    expect(held()).toBe(true);
    setPauseReason('PANEL', false);
    expect(held()).toBe(false);
  });

  it('should "shown" never come, the world starts in the end', async () => {
    vi.useFakeTimers();
    const { t, held } = transport('SINGLE_PLAYER');
    session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    vi.advanceTimersByTime(WORLD_WAIT_MAX_MS - 1);
    expect(held()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(session.worldWaitsForShown).toBe(false);
    expect(held()).toBe(false);
  });

  it('a server never waits for a client', async () => {
    const { t, paused } = transport('MULTIPLAYER');
    session = new GameSession(t, { interpolationDelayMs: 100, now: () => 0 });
    await session.start();
    expect(session.worldWaitsForShown).toBe(false);
    expect(paused).toEqual([]);
  });

  it('shown: the first frame drawn, and the loading screen gone or letting taps through', () => {
    const marks =
      (...on: string[]) =>
      (p: string) =>
        on.includes(p);
    expect(gameShown(marks(), () => false)).toBe(false);
    expect(gameShown(marks('first-frame'), () => false)).toBe(true); // a quick load: no screen
    expect(gameShown(marks('first-frame'), () => true)).toBe(false); // the screen still up
    expect(gameShown(marks('first-frame', 'input-open'), () => true)).toBe(true); // melting
    expect(gameShown(marks('input-open'), () => false)).toBe(false);
  });
});
