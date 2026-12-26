import { LightType, loadGameContent, type LightDef } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { addEntity, createWorld } from 'bitecs';
import { describe, expect, it } from 'vitest';
import { createComponents } from '../src/components';
import { EventBus } from '../src/events';
import { attachLight, isLow, switchLight } from '../src/light/lights';
import { createSim } from '../src/sim';
import { lightSystem } from '../src/systems/light';
import type { SimContext } from '../src/systems/types';

/**
 * A light that falters before it dies (#380): lit, with no more than its kind's
 * `low.secondsLeft` of fuel left, it is *low*. Derived from its fuel, so it has no state of its
 * own; its holder is told once as it starts, and everyone sees it on the roster.
 */

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

const TPS = 20;
const LOW_AT_1S: LightDef = {
  id: LightType.schema.shape.id.parse('light.test-low'),
  name: 'Test',
  radius: 5,
  intensity: 1,
  coneDegrees: 30,
  height: 1,
  toggleable: true,
  startsOn: true,
  // 3 s of light; low from 2.025 s left (between two ticks, clear of rounding), so 1 s in.
  fuel: { capacity: 3, drainPerSecond: 1 },
  low: { secondsLeft: 2.025 },
};

/** One light under the light system alone, ticked by hand. */
function bench(def: LightDef) {
  const c = createComponents();
  const world = createWorld({ c });
  const eid = addEntity(world);
  attachLight(world, c, eid, def);
  const events = new EventBus();
  const run = lightSystem.setup({ rng: createRng('l'), world, physics: undefined as never });
  let tick = 0;
  const step = () => run({ world, c, events, dt: 1 / TPS, tick: ++tick } as unknown as SimContext);
  return { c, eid, events, step, tick: () => tick };
}

describe('a light running low (#380)', () => {
  it('turns low as its fuel left falls to its low line, says so once, then runs dry', () => {
    const b = bench(LOW_AT_1S);
    expect(isLow(b.c, b.eid)).toBe(false);
    const changes: SimEvent[] = [];
    let lowFrom = -1;
    for (let i = 0; i < 4 * TPS; i++) {
      b.step();
      if (lowFrom < 0 && isLow(b.c, b.eid)) lowFrom = b.tick();
      changes.push(...ofType(b.events.drain(), 'LIGHT_CHANGED'));
    }
    // Low from the first tick its fuel was within its low line (1 s in), until it ran dry.
    expect(lowFrom).toBe(TPS);
    expect(changes).toEqual([
      expect.objectContaining({ reason: 'LOW', on: true, low: true, tick: TPS }),
      expect.objectContaining({ reason: 'EMPTY', on: false, charge: 0 }),
    ]);
    expect(changes[1]).not.toHaveProperty('low');
    expect(isLow(b.c, b.eid)).toBe(false);
  });

  it('is not low while switched off, and is low again at once when switched back on', () => {
    const b = bench(LOW_AT_1S);
    for (let i = 0; i < 1.5 * TPS; i++) b.step();
    expect(isLow(b.c, b.eid)).toBe(true);
    b.events.drain();
    switchLight(b.c, b.eid, false, b.tick());
    expect(isLow(b.c, b.eid)).toBe(false);
    for (let i = 0; i < TPS; i++) b.step(); // off: it keeps its fuel
    switchLight(b.c, b.eid, true, b.tick());
    expect(isLow(b.c, b.eid)).toBe(true);
    b.step();
    // Switched on already low: no second LOW (the switch itself carries `low`).
    expect(ofType(b.events.drain(), 'LIGHT_CHANGED')).toEqual([]);
  });

  it('stops being low when refilled', () => {
    const b = bench(LOW_AT_1S);
    for (let i = 0; i < 1.5 * TPS; i++) b.step();
    expect(isLow(b.c, b.eid)).toBe(true);
    b.c.LightSource.fuel[b.eid] = 3;
    expect(isLow(b.c, b.eid)).toBe(false);
  });

  it('never: a light without a low line, or one that never runs out', () => {
    const { low: _, ...noLine } = LOW_AT_1S;
    const plain = bench(noLine);
    const { fuel: __, ...endless } = LOW_AT_1S;
    const fire = bench(endless);
    for (let i = 0; i < 2.5 * TPS; i++) {
      plain.step();
      fire.step();
      expect(isLow(plain.c, plain.eid)).toBe(false);
      expect(isLow(fire.c, fire.eid)).toBe(false);
    }
    expect(ofType(plain.events.drain(), 'LIGHT_CHANGED').map((e) => e.reason)).toEqual([]);
  });

  it('reads its low line from content: the flashlight falters for its last minute', () => {
    const def = loadGameContent().require(LightType, 'light.flashlight');
    expect(def.low?.secondsLeft).toBe(60);
    const c = createComponents();
    const world = createWorld({ c });
    const eid = addEntity(world);
    attachLight(world, c, eid, def);
    const L = c.LightSource;
    L.fuel[eid] = def.fuel!.drainPerSecond * 60 + 1e-6;
    expect(isLow(c, eid)).toBe(false);
    L.fuel[eid] = def.fuel!.drainPerSecond * 60;
    expect(isLow(c, eid)).toBe(true);
  });
});

describe('a player whose flashlight runs low (#380)', () => {
  /** A game started with `seconds` of flashlight left (a start's `lightCharge`). */
  function started(seconds: number) {
    const content = loadGameContent();
    const def = content.require(LightType, 'light.flashlight');
    const charge = (def.fuel!.drainPerSecond * seconds) / def.fuel!.capacity;
    const sim = createSim({
      seed: 'light-low',
      mode: 'SINGLE_PLAYER',
      content,
      start: { day: 1, phase: 'NIGHT', stash: [], players: { p: { lightCharge: charge } } },
    });
    const eid = sim.addPlayer('p', { displayName: 'P' });
    return { sim, eid };
  }

  it('shows on the roster to everyone, and tells its holder once, privately', () => {
    const { sim, eid } = started(61);
    const roster = () => sim.snapshot().entities[eid]!.player!.light!;
    sim.tickOnce();
    expect(roster().on).toBe(true);
    expect(roster().low).toBeUndefined();
    sim.events.drain();
    const lows: SimEvent[] = [];
    for (let i = 0; i < 2 * TPS; i++) {
      sim.tickOnce();
      lows.push(...ofType(sim.events.drain(), 'LIGHT_CHANGED'));
    }
    expect(roster().low).toBe(true);
    expect(sim.getLight(eid)!.low).toBe(true);
    expect(lows).toEqual([
      expect.objectContaining({ reason: 'LOW', audience: 'p', on: true, low: true }),
    ]);
    // Its power is unchanged: as bright and as wide as a full one.
    expect(roster()).toMatchObject({ radius: 18, intensity: 1 });
  });

  it('a rejoining holder hears it in their sync', () => {
    const { sim, eid } = started(30);
    sim.tickOnce();
    sim.events.drain();
    expect(sim.getLight(eid)!.low).toBe(true);
    sim.setPlayerConnected('p', false);
    sim.setPlayerConnected('p', true);
    sim.events.drain();
    expect(sim.lightSync('p')).toMatchObject({ reason: 'SYNC', on: true, low: true });
  });
});
