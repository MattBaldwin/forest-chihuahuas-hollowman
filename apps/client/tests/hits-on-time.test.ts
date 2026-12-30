import {
  buttonsOf,
  emptyInput,
  fullSnapshotMessage,
  PROTOCOL_VERSION,
  TICK_MS,
  type EventsMessage,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import { createSim, initSim, Predictor, SYSTEMS } from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { beforeAll, describe, expect, it } from 'vitest';
import { TickClock } from '../src/engine/tick-clock';
import { Emitter } from '../src/net/emitter';
import { GameSession } from '../src/net/game-session';
import { SimulatedNetworkTransport, type SimulatorClock } from '../src/net/network-simulator';
import type { GameTransport } from '../src/net/transport';

type Does = { moveY?: number; attack?: boolean };

interface Play {
  /** What the player does at a time (ms). */
  does?: (ms: number) => Does;
  seconds?: number;
  /** No frame is drawn for this long (ms), from `HITCH_AT` on. */
  hitch?: number;
  /** The network: one way late by up to this much more (ms), each message by chance. */
  jitter?: number;
  /** From a picture to the next (ms); left out: 60 a second. */
  frame?: (random: () => number, now: number) => number;
  lag?: number;
  /** Which run of chance. */
  chance?: number;
  /** Sturdy enemies in front of the player. */
  enemies?: number;
  /** As it was: the client does not hear that commands wait. */
  before?: boolean;
  /** Only who sent what and when: nobody moves, fights or is predicted. For long runs. */
  counts?: boolean;
}

const HITCH_AT = 6000;
const world = testStaticWorld();

/** The authority, the link and the client's own session and clocks, on one clock of a ms a step. */
async function play(p: Play) {
  let now = 0;
  let turn = p.chance ?? 1;
  const later: { at: number; fn: () => void }[] = [];
  const clock: SimulatorClock = {
    now: () => now,
    schedule: (fn, delay) => void later.push({ at: now + delay, fn }),
    random: () => (turn = (turn * 16807) % 2147483647) / 2147483647,
  };
  const sim = createSim({
    seed: 's',
    mode: 'MULTIPLAYER',
    ...(p.counts ? { systems: SYSTEMS.filter((s) => s.name === 'input') } : { staticWorld: world }),
  });
  const entityId = sim.addPlayer('me', { displayName: 'Me' });
  const me = sim.getPlayerMotion('me')!;
  for (let i = 0; i < (p.enemies ?? 0); i++) {
    sim.spawnCombatant({
      faction: 'SPARRING',
      position: { x: me.x + (i ? 0.7 : -0.2), y: me.y, z: me.z - (i ? 0.8 : 1) },
      yaw: Math.PI,
      healthMax: 1e6,
    });
  }
  const snapshots = new Emitter<SnapshotMessage>();
  const events = new Emitter<EventsMessage>();
  const never = () => () => undefined;
  const direct: GameTransport = {
    connect: async (): Promise<WelcomeMessage> => ({
      type: 'WELCOME',
      protocolVersion: PROTOCOL_VERSION,
      playerId: 'me',
      entityId,
      mode: 'MULTIPLAYER',
      code: 'ABCDEF',
      seed: 's',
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
  const transport =
    p.lag || p.jitter
      ? new SimulatedNetworkTransport(
          direct,
          { latencyMs: p.lag ?? 0, jitterMs: p.jitter ?? 0, loss: 0 },
          clock,
        )
      : direct;
  const session = new GameSession(transport, { interpolationDelayMs: 100, now: () => now });
  await session.start();
  if (!p.counts) session.enablePrediction((spawn) => new Predictor({ staticWorld: world }, spawn));
  const ticks = new TickClock(1000 / TICK_MS);

  let seq = 0;
  let down = false;
  let lastFrame = 0;
  /** When each press was made, and when the enemy took it. */
  const presses: number[] = [];
  const hits: number[] = [];
  /** When the authority began each of their blows. */
  const begun: number[] = [];
  const waits: { at: number; ticks: number; applied: number }[] = [];
  const drawn: { at: number; z: number }[] = [];
  let starved = 0;
  let told = 0;
  let due = 0;
  /** How far each moved the player (m). */
  const corrections: number[] = [];
  let reconciled = 0;
  const end = (p.seconds ?? 11) * 1000;
  for (; now < end; now++) {
    for (let i = 0; i < later.length;) {
      if (later[i]!.at <= now) later.splice(i, 1)[0]!.fn();
      else i++;
    }
    if (now % TICK_MS === 20) {
      const before = sim.lastProcessedInput('me');
      sim.tickOnce();
      const applied = sim.lastProcessedInput('me');
      if (applied === before && now > 500) starved++;
      waits.push({ at: now, ticks: seq - applied, applied });
      const news = sim.events.drain();
      for (const e of news) {
        if (e.type === 'ENTITY_DAMAGED' && e.sourceId === entityId) hits.push(now);
        if (e.type === 'ATTACK_STARTED' && e.entityId === entityId) begun.push(now);
      }
      snapshots.emit(fullSnapshotMessage(sim.snapshot(), applied));
      told += news.filter((e) => e.type === 'INPUTS_WAITING').length;
      const heard = p.before ? news.filter((e) => e.type !== 'INPUTS_WAITING') : news;
      if (heard.length > 0) events.emit({ type: 'EVENTS', events: heard });
    }
    // 60 frames a second, but for the hitch.
    const hitching = now > HITCH_AT && now < HITCH_AT + (p.hitch ?? 0);
    if (p.frame) {
      if (now < due) continue;
      due = now + Math.round(p.frame(clock.random, now));
    } else if (![0, 17, 34].includes(now % 50)) continue;
    if (hitching) continue;
    const dt = Math.min(0.25, (now - lastFrame) / 1000);
    lastFrame = now;
    session.reconcilePending();
    const correction = session.prediction?.lastCorrection ?? 0;
    if (now > 500 && correction > 0.001 && session.reconcileCount > reconciled)
      corrections.push(correction);
    reconciled = session.reconcileCount;
    const n = Math.min(ticks.advance(session.inputSeconds(dt)), 5);
    for (let i = 0; i < n; i++) {
      const { moveY = 0, attack = false } = p.does?.(now) ?? {};
      if (attack && !down) presses.push(now);
      down = attack;
      seq++;
      session.sendInput({
        ...emptyInput(seq, seq),
        moveY,
        buttons: attack ? buttonsOf('ATTACK_LIGHT') : 0,
      });
    }
    const local = session.prediction?.render(ticks.alpha, dt);
    if (!local) continue;
    drawn.push({ at: now, z: local.transform.z });
  }
  const done = sim.getPlayerMotion('me')!;
  const result = {
    presses,
    hits,
    begun,
    waits,
    drawn,
    starved,
    told,
    corrections,
    off: Math.abs(done.z - (session.prediction?.render(1, 1).transform.z ?? 0)),
  };
  session.stop();
  sim.dispose();
  return result;
}

/** A tap (100 ms) every so many ms. */
const taps = (every: number) => (ms: number) => ({ attack: ms > 300 && ms % every < 100 });
type Played = Awaited<ReturnType<typeof play>>;
/** From each press to the blow landing (ms), for blows further apart than they last. */
const answers = (r: Played, from: number, to: number) =>
  r.presses
    .filter((at) => at >= from && at < to)
    .map((at) => r.hits.find((hit) => hit >= at)! - at);
const mean = (of: number[]) => of.reduce((a, b) => a + b, 0) / of.length;
/** Commands waiting before the hitch at the most, and when no more than that did again (ms after). */
function backAfter(r: Played, hitch: number): number {
  const usual = Math.max(
    ...r.waits.filter((w) => w.at > 1000 && w.at < HITCH_AT).map((w) => w.ticks),
  );
  const late = r.waits.filter((w) => w.at > HITCH_AT + hitch && w.ticks > usual);
  return (late.at(-1)?.at ?? 0) + TICK_MS - HITCH_AT - hitch;
}

describe('after a hitch of 300 ms', () => {
  beforeAll(() => initSim());

  it.each<[string, Play]>([
    ['a player who stands', {}],
    ['one who walks all the time', { does: () => ({ moveY: 1 }) }],
    ['one who taps and taps between two enemies', { does: taps(350), enemies: 2 }],
    ['one who walks and taps', { does: (ms) => ({ moveY: 1, ...taps(350)(ms) }), enemies: 2 }],
  ])('%s is back on time within 2.5 s', async (_, p) => {
    const before = await play({ ...p, hitch: 300, before: true });
    expect(before.waits.at(-1)!.ticks, 'and never was').toBe(3);
    const after = await play({ ...p, hitch: 300 });
    expect(after.waits.at(-1)!.ticks).toBe(0);
    expect(backAfter(after, 300)).toBeLessThanOrEqual(2500);
    // The authority was given and applied the same kind of thing, and the two agree at the end.
    expect(after.off).toBeLessThan(0.001);
    expect(after.corrections.length).toBeLessThanOrEqual(before.corrections.length);
    expect(Math.max(0, ...after.corrections)).toBeLessThanOrEqual(
      Math.max(0, ...before.corrections) + 1e-9,
    );
    expect(after.starved).toBeLessThanOrEqual(before.starved);
  });

  it('the enemy answers a press as soon as before it', async () => {
    const fight = { does: taps(1000), enemies: 1, hitch: 300, seconds: 14 };
    const before = await play({ ...fight, before: true });
    const after = await play(fight);
    const usual = mean(answers(await play({ ...fight, hitch: 0 }), 9500, 13500));
    // 170 ms as it should be; 320 ms for good after the hitch.
    expect(mean(answers(before, 9500, 13500)) - usual).toBe(150);
    expect(mean(answers(after, 9500, 13500))).toBe(usual);
  });

  it('no press and no metre is lost by it, and nobody sees it', async () => {
    const r = await play({
      hitch: 300,
      // On and off, with taps and long holds, all through the time it takes.
      does: (ms) => ({
        moveY: ms % 1500 < 1000 ? 1 : 0,
        attack: ms % 700 < (ms % 1400 < 700 ? 60 : 400),
      }),
    });
    // From the end of the burst on, the authority applied every command, one by one.
    const applied = r.waits.filter((w) => w.at > HITCH_AT + 500).map((w) => w.applied);
    for (let i = 1; i < applied.length; i++) expect(applied[i]! - applied[i - 1]!).toBe(1);

    const walk = await play({ hitch: 300, does: () => ({ moveY: 1 }) });
    const speeds = walk.drawn
      .map((d, i) =>
        i ? ((walk.drawn[i - 1]!.z - d.z) / (d.at - walk.drawn[i - 1]!.at)) * 1000 : 0,
      )
      .slice(walk.drawn.findIndex((d) => d.at > HITCH_AT + 1000));
    const usual = Math.max(...speeds);
    // Never back, never still: at the least the 15 % slower that the ticks come.
    expect(Math.min(...speeds)).toBeGreaterThan(usual * 0.75);
    const calm = await play({ does: () => ({ moveY: 1 }) });
    const fastest = calm.drawn.map((d, i) =>
      i ? ((calm.drawn[i - 1]!.z - d.z) / (d.at - calm.drawn[i - 1]!.at)) * 1000 : 0,
    );
    expect(usual).toBeLessThan(Math.max(...fastest) * 1.02);
  });
});

type Frame = NonNullable<Play['frame']>;
const between = (from: number, to: number, by: number) => from + by * (to - from);
/** Mostly 30 pictures a second, and a slow one every second or two. Made anew for each run. */
function nowAndThen(): Frame {
  let next = 0;
  return (random, now) => {
    if (now < next) return 33;
    next = now + between(1000, 2000, random());
    return between(100, 200, random());
  };
}
/** 60 pictures a second, and a hitch of 300 ms every so often, up to a time. */
const hitches =
  (every: number, until = Infinity): Frame =>
  (_, now) =>
    now >= every && now < until && now % every < 17 ? 300 : 17;

describe('a phone that draws slowly or unevenly, for two minutes', () => {
  beforeAll(() => initSim());
  const does = (ms: number) => ({ moveY: ms % 2000 < 1000 ? 1 : -1, ...taps(1500)(ms) });
  /** The same with it and without, from the same chance. */
  async function both(frame: () => Frame, chance = 1, seconds = 120) {
    const now = await play({ does, frame: frame(), seconds, chance, counts: true });
    const before = await play({
      does,
      frame: frame(),
      seconds,
      chance,
      counts: true,
      before: true,
    });
    return { now, before };
  }

  it.each([33, 50, 100, 150, 200])('a picture every %i ms: never held back', async (ms) => {
    // Two or three commands come at once, but the next pictures use them up: none is to spare.
    const { now, before } = await both(() => () => ms);
    expect(now.told).toBe(0);
    expect(now.starved).toBe(before.starved);
  });

  const uneven: [string, () => Frame][] = [
    ['one every 50 to 150 ms', () => (random) => between(50, 150, random())],
    ['one every 30 to 250 ms', () => (random) => between(30, 250, random())],
    ['a slow one every second or two', nowAndThen],
  ];
  it.each(
    uneven.flatMap(([name, frame]) => [1, 7, 99].map((chance) => [name, chance, frame] as const)),
  )('%s (%i): what it needs stays, as before', async (_, chance, frame) => {
    const { now, before } = await both(frame, chance);
    expect(now.starved).toBeLessThanOrEqual(before.starved);
  });

  it.each(uneven)('%s: the player is put right no more often than before', async (_, frame) => {
    const walk = { does, seconds: 40, chance: 7 };
    const now = await play({ ...walk, frame: frame() });
    const before = await play({ ...walk, frame: frame(), before: true });
    expect(now.corrections.length).toBeLessThanOrEqual(before.corrections.length);
  });

  it('a hitch every 10 s is how it runs: let go once, and then what is ready stays', async () => {
    const { now, before } = await both(() => hitches(10_000));
    expect(now.told).toBe(1);
    // The second hitch finds none of the three that the first had left.
    expect(now.starved).toBeLessThanOrEqual(before.starved + 3);
  });

  it('once it runs evenly again, the delay goes', async () => {
    const { now, before } = await both(() => hitches(10_000, 45_000), 1, 80);
    expect(before.waits.at(-1)!.ticks).toBe(3);
    expect(now.waits.at(-1)!.ticks).toBe(0);
  });

  it('one every 30 s is a hitch each time, and no longer felt soon after', async () => {
    const { now, before } = await both(() => hitches(30_000));
    const wait = (r: Played) => mean(r.waits.filter((w) => w.at > 33_000).map((w) => w.ticks));
    expect(wait(before)).toBeGreaterThan(2.5);
    expect(wait(now)).toBeLessThan(0.3);
  });
});

describe('a network that delivers unevenly', () => {
  beforeAll(() => initSim());
  const does = (ms: number) => ({ moveY: ms % 2000 < 1000 ? 1 : -1 });

  it.each([50, 75, 100])('by up to %i ms: what evens it out stays', async (jitter) => {
    const link = { does, jitter, lag: 80, seconds: 20 };
    const before = await play({ ...link, before: true });
    const after = await play(link);
    expect(after.starved).toBeLessThanOrEqual(before.starved);
    expect(after.corrections.length).toBeLessThanOrEqual(before.corrections.length);
  });

  it.each([50, 100])('by up to %i ms, and a hitch: no tick starved for it', async (jitter) => {
    const link = { does, jitter, lag: 80, seconds: 20, hitch: 300 };
    const before = await play({ ...link, before: true });
    const after = await play(link);
    const wait = (r: Played) => mean(r.waits.filter((w) => w.at > 10_000).map((w) => w.ticks));
    // (With as much as 100 ms, one more ready is no more than it can use.)
    expect(wait(after)).toBeLessThan(jitter < 100 ? wait(before) - 0.9 : wait(before) + 0.01);
    expect(after.starved).toBeLessThanOrEqual(before.starved);
    expect(after.corrections.length).toBeLessThanOrEqual(before.corrections.length);
  });
});
