import { EnemyType, loadGameContent } from '@fch/content';
import {
  fullSnapshotMessage,
  PROTOCOL_VERSION,
  TICK_MS,
  type EventsMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { createSim, FLAT_GROUND, forwardFromYaw, initSim, Predictor, rightFromYaw } from '@fch/sim';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TickClock } from '../src/engine/tick-clock';
import { yawToward } from '../src/input/touch/aim-assist';
import { touchMeleeAssist } from '../src/input/touch/assist-source';
import { PlayerInput } from '../src/input/player-input';
import { Emitter } from '../src/net/emitter';
import { GameSession } from '../src/net/game-session';
import type { GameTransport } from '../src/net/transport';
import { gameStore } from '../src/state/game-store';

/**
 * One tap on Attack strikes the foe at hand, on any side, at any picture rate (#393). Played at three
 * or four pictures a second, a Hollowed behind the player took seven taps and none landed: each
 * picture sends five commands at once, the authority keeps four of them waiting and carries the
 * oldest one's press into the next (#460), so its swing began a tick after the prediction's. The aim
 * was held on the commands only through the predicted wind-up, and the authority's strike went along
 * the view. Here the whole client (input, aim assist, session, prediction) plays against the sim.
 */

const CONTENT = loadGameContent();
const KIND = CONTENT.require(EnemyType, 'enemy.hollowed');
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const degrees = (a: number) => (Math.abs(wrap(a)) * 180) / Math.PI;

interface Tap {
  /** Where the foe stands, degrees round from straight ahead of the view. */
  aside: number;
  fps: number;
  heavy: boolean;
  /** What is in the hand: null for bare fists. */
  weapon: string | null;
  /** One picture of 250 ms (a phone loading something): on the tap's picture (0) or the next (1). */
  hitch?: 0 | 1;
  /** Once the blow has landed, on each picture after it (`n` from 0), what the player does. */
  after?: (input: PlayerInput, n: number) => void;
  /** Pictures to go on for after the blow (0: stop at it). */
  afterFrames?: number;
}

/** What a played tap gave: the blow (null: none), and the commands and steps after it. */
interface Played {
  hit: { facing: number; drawnOff: number } | null;
  /** After the blow, per picture: the view's yaw then and the yaws of the commands sent. */
  frames: { view: number; yaws: number[] }[];
  /** Where the player stood at the blow and at the end. */
  from: { x: number; z: number };
  to: { x: number; z: number };
}

async function firstTap({
  aside,
  fps,
  heavy,
  weapon,
  hitch,
  after,
  afterFrames = 0,
}: Tap): Promise<Played> {
  let now = 0;
  const sim = createSim({
    seed: 'tap-aim',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    enemySpawns: false,
    config: { combat: { playerHealthMax: 1e4 } },
    start: { players: { me: { equipped: weapon ? [weapon] : [] } } },
  });
  const entityId = sim.addPlayer('me', { displayName: 'Me' });
  const at = sim.getPlayerMotion('me')!;
  const away = (aside * Math.PI) / 180;
  const foe = sim.spawnEnemy(KIND.id, {
    x: at.x - Math.sin(away) * 1.4,
    z: at.z - Math.cos(away) * 1.4,
  });
  const snapshots = new Emitter<SnapshotMessage>();
  const events = new Emitter<EventsMessage>();
  const never = () => () => undefined;
  const transport: GameTransport = {
    connect: async (): Promise<WelcomeMessage> => ({
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: 'me',
      entityId,
      mode: 'MULTIPLAYER',
      code: 'ABCDEF',
      seed: 'tap-aim',
      tick: 0,
    }),
    sendInput: (commands) => {
      for (const c of commands) sim.applyInput('me', c);
    },
    sendIntent: () => 0,
    onSnapshot: (h) => snapshots.on(h),
    onEvent: (h) => events.on(h),
    onIntentResult: never,
    onLobby: never,
    onConnectionChange: never,
    onDisconnect: never,
    disconnect: () => undefined,
  };
  const session = new GameSession(transport, { interpolationDelayMs: 100, now: () => now });
  await session.start();
  session.enablePrediction((spawn) => new Predictor({ staticWorld: FLAT_GROUND }, spawn));
  const clock = new TickClock(1000 / TICK_MS);
  const el = Object.assign(new EventTarget(), {
    ownerDocument: new EventTarget(),
    requestPointerLock: () => Promise.resolve(),
  }) as unknown as HTMLElement;
  // As the game wires it (game-scene.ts).
  const input = new PlayerInput(el, () => ({ mouseSensitivity: 1, invertY: false }), vi.fn(), {
    swingAhead: () => session.prediction?.swingAhead ?? false,
    swingDue: (late) => session.prediction?.swingDueWithin(late) ?? false,
    meleeAssist: (yaw, stick) =>
      touchMeleeAssist(yaw, session.prediction?.stepReach, stick, session.prediction?.blowYaw),
  });
  gameStore.setState({ localEntityId: entityId });
  /** The predicted facing after each command. */
  const predicted = new Map<number, number>();
  const frameMs = 1000 / fps;
  let due = 0;
  let last = 0;
  let tapped = false;
  let hit: Played['hit'] = null;
  const frames: Played['frames'] = [];
  let from = { x: 0, z: 0 };
  let tapFrame = -1;
  let frame = 0;
  for (; now < 3000 && (!hit || frames.length < afterFrames); now++) {
    if (now % TICK_MS === 20) {
      sim.tickOnce();
      const news = sim.events.drain();
      const struck = news.some(
        (e) => e.type === 'ENTITY_DAMAGED' && e.entityId === foe && e.sourceId === entityId,
      );
      if (struck) {
        const seen = sim.snapshot().entities;
        const p = seen[entityId]!.transform!;
        const f = seen[foe]!.transform!;
        const applied = sim.lastProcessedInput('me');
        hit = {
          facing: degrees(p.yaw - yawToward(p.x, p.z, f.x, f.z)),
          drawnOff: degrees((predicted.get(applied) ?? Number.NaN) - p.yaw),
        };
        from = { x: p.x, z: p.z };
      }
      snapshots.emit(fullSnapshotMessage(sim.snapshot(), sim.lastProcessedInput('me')));
      if (news.length > 0) events.emit({ type: 'EVENTS', events: news });
    }
    if (now < due) continue;
    frame++;
    // The picture after this one is late by a hitch, if this is the one asked for.
    due = now + (tapFrame >= 0 && frame === tapFrame + (hitch ?? -9) ? 250 : frameMs);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    session.reconcilePending();
    if (!tapped && now >= 1000) {
      tapped = true;
      tapFrame = frame;
      if (hitch === 0) due = now + 250;
      const button = heavy ? 'attackHeavy' : 'attackLight';
      input.touchAction(button, true);
      input.touchAction(button, false);
    }
    const later = hit ? { view: Number.NaN, yaws: [] as number[] } : null;
    if (later && after) after(input, frames.length);
    if (later) later.view = input.state.look.yaw;
    const ticks = Math.min(clock.advance(session.inputSeconds(dt)), 5);
    for (let i = 0; i < ticks; i++) {
      const command = input.sample(session.mirror.tick + 1);
      later?.yaws.push(command.yaw);
      session.sendInput(command);
      const ahead = session.prediction;
      if (ahead) predicted.set(command.seq, ahead.state.yaw);
    }
    session.prediction?.render(clock.alpha, dt);
    if (later) frames.push(later);
  }
  const end = sim.getPlayerMotion('me')!;
  input.dispose();
  session.stop();
  sim.dispose();
  return { hit, frames, from, to: { x: end.x, z: end.z } };
}

const SIDES = [0, 90, 180, 270];
const RATES = [60, 20, 10, 4];

describe('one tap strikes the foe at hand at any picture rate (#393)', () => {
  beforeAll(() => initSim());
  beforeEach(() => gameStore.setState({ localEntityId: null, entities: {}, stats: null }));

  for (const weapon of ['item.stick', null])
    for (const heavy of [false, true])
      it(`${weapon ? 'a stick' : 'bare fists'}, ${heavy ? 'heavy' : 'light'}: in front, to each side and behind, at ${RATES.join(', ')} pictures a second`, async () => {
        const seen: string[] = [];
        for (const fps of RATES)
          for (const aside of SIDES) {
            const { hit } = await firstTap({ aside, fps, heavy, weapon });
            const name = `${fps} fps, ${aside}°`;
            // The first tap lands: within its cone, on the one at hand.
            if (!hit) {
              seen.push(`${name}: missed`);
              continue;
            }
            // Turned to them (a light blow from behind is still coming round as it lands).
            if (hit.facing > 40) seen.push(`${name}: ${hit.facing.toFixed(0)}° off them`);
            // Where the client had the body as the blow landed is where the authority had it.
            if (!(hit.drawnOff <= 10)) seen.push(`${name}: drawn ${hit.drawnOff.toFixed(0)}° off`);
          }
        expect(seen).toEqual([]);
      }, 120_000);

  for (const hitch of [0, 1] as const)
    it(`one picture of 250 ms at 20 a second, ${hitch ? 'the one after the tap' : 'at the tap'}: every first tap lands`, async () => {
      const seen: string[] = [];
      for (const weapon of ['item.stick', null])
        for (const heavy of [false, true])
          for (const aside of SIDES) {
            const { hit } = await firstTap({ aside, fps: 20, heavy, weapon, hitch });
            const name = `${weapon ?? 'fists'} ${heavy ? 'heavy' : 'light'}, ${aside}°`;
            if (!hit) seen.push(`${name}: missed`);
            else if (hit.facing > 40) seen.push(`${name}: ${hit.facing.toFixed(0)}° off them`);
          }
      expect(seen).toEqual([]);
    }, 120_000);
});

describe('after the blow the aim lets go (#393)', () => {
  beforeAll(() => initSim());
  beforeEach(() => gameStore.setState({ localEntityId: null, entities: {}, stats: null }));

  for (const fps of [60, 20, 4])
    it(`the view turned away as the blow lands is not held to the foe (${fps} a second)`, async () => {
      for (const aside of SIDES) {
        const { hit, frames } = await firstTap({
          aside,
          fps,
          heavy: false,
          weapon: 'item.stick',
          // A drag of the view, a quarter turn, on the picture after the blow.
          after: (input, n) => {
            if (n === 0) input.state.look.yaw = wrap(input.state.look.yaw + Math.PI / 2);
          },
          afterFrames: Math.ceil(fps / 2),
        });
        expect(hit, `${aside}°`).not.toBeNull();
        // Within 250 ms of the turn every command goes the view's way.
        const sent = frames.flatMap((f) => f.yaws.map((yaw) => ({ yaw, view: f.view })));
        const late = sent.slice(Math.max(1, Math.round((0.25 * 1000) / TICK_MS)));
        expect(late.length, `${aside}°`).toBeGreaterThan(0);
        for (const c of late) expect(degrees(c.yaw - c.view), `${aside}°`).toBeLessThan(1);
      }
    }, 120_000);

  for (const [what, act, stick] of [
    ['walks back', null, { x: 0, y: -1 }],
    ['dodges to the right', 'dodge', { x: 1, y: 0 }],
  ] as const)
    it(`${what} out of the swing: goes where the stick says, not where the foe is`, async () => {
      for (const fps of [60, 20, 4])
        for (const aside of SIDES) {
          let view = Number.NaN;
          const { hit, from, to } = await firstTap({
            aside,
            fps,
            heavy: false,
            weapon: 'item.stick',
            after: (input, n) => {
              if (n === 0) {
                view = input.state.look.yaw;
                input.setTouchMove(stick.x, stick.y, false);
                if (act) input.touchAction(act, true);
              } else if (n === 1 && act) input.touchAction(act, false);
            },
            afterFrames: Math.ceil(fps * 0.6),
          });
          const name = `${fps} fps, ${aside}°`;
          expect(hit, name).not.toBeNull();
          const fwd = forwardFromYaw(view);
          const right = rightFromYaw(view);
          const want = {
            x: fwd.x * stick.y + right.x * stick.x,
            z: fwd.z * stick.y + right.z * stick.x,
          };
          const went = { x: to.x - from.x, z: to.z - from.z };
          expect(Math.hypot(went.x, went.z), name).toBeGreaterThan(0.5);
          const off = Math.atan2(went.x, went.z) - Math.atan2(want.x, want.z);
          expect(degrees(off), name).toBeLessThan(25);
        }
    }, 120_000);
});
