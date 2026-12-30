import { buttonsOf, emptyInput, SERVER_TICK_HZ, type InputCommand } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim';
import { HEARD_AFTER, KNOWS_AFTER, SETTLED_AFTER } from '../src/systems/input-arrivals';

/** A client that sends `sends(t)` commands before each tick, whatever it is told. */
function run(ticks: number, sends: (t: number) => number, patch: Partial<InputCommand> = {}) {
  const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
  sim.addPlayer('p', { displayName: 'P' });
  sim.addPlayer('other', { displayName: 'O' });
  for (let i = 0; i < 5; i++) sim.tickOnce(); // land
  sim.events.drain();
  const told: { t: number; ticks: number; audience: string | undefined }[] = [];
  let blows = 0;
  let seq = 0;
  let fastest = 0;
  let at = sim.getPlayerMotion('p')!;
  const start = at;
  for (let t = 0; t < ticks; t++) {
    for (let k = sends(t); k > 0; k--) {
      seq++;
      const buttons = patch.buttons && seq % 2 ? patch.buttons : 0;
      sim.applyInput('p', { ...emptyInput(seq, seq), ...patch, buttons });
    }
    sim.tickOnce();
    const now = sim.getPlayerMotion('p')!;
    fastest = Math.max(fastest, Math.hypot(now.x - at.x, now.z - at.z));
    at = now;
    for (const e of sim.events.drain()) {
      if (e.type === 'INPUTS_WAITING') told.push({ t, ticks: e.ticks, audience: e.audience });
      if (e.type === 'ATTACK_STARTED') blows++;
    }
  }
  return { told, blows, fastest, way: Math.hypot(at.x - start.x, at.z - start.z) };
}

describe('commands left waiting (#460)', () => {
  /** One a tick, but none in a hitch, and all of them after it. */
  const hitch = (at: number, long: number) => (t: number) =>
    t >= at && t < at + long ? 0 : t === at + long ? long + 1 : 1;

  it('their player is told how many, once a hitch is over for good', () => {
    const { told } = run(300, hitch(150, 3));
    expect(told).toEqual([{ t: 152 + SETTLED_AFTER, ticks: 3, audience: 'p' }]);
  });

  it('nobody is told anything in the first seconds, from which nothing can be known', () => {
    const { told } = run(300, hitch(20, 3));
    expect(told).toEqual([{ t: KNOWS_AFTER, ticks: 3, audience: 'p' }]);
  });

  it('nobody is told where the arrivals use them up now and then', () => {
    // Three at once every third tick.
    expect(run(900, (t) => (t % 3 === 0 ? 3 : 0)).told).toEqual([]);
    // None for four ticks every ten seconds, and then all of them.
    // The first could have been the only one; from the second on it is how they come.
    expect(run(900, (t) => (t % 200 < 4 ? 0 : t % 200 === 4 ? 5 : 1)).told.length).toBe(1);
  });

  it('only what never would have run out counts', () => {
    // Three too many, and once two that come late.
    const { told } = run(300, (t) => (t === 0 ? 4 : t === 40 || t === 41 ? 0 : t === 42 ? 3 : 1));
    expect(told[0]!.ticks).toBe(1);
  });

  it('a client that does nothing about it hears it now and then, not every tick', () => {
    const { told } = run(10 * SERVER_TICK_HZ, (t) => (t === 0 ? 4 : 1));
    expect(told.length).toBeLessThanOrEqual(1 + (5 * SERVER_TICK_HZ) / HEARD_AFTER);
  });

  it.each<[string, (t: number) => number]>([
    ['too many', () => 2],
    ['far too many', () => 8],
    ['none for a second and then all of them', (t) => (t % 40 < 20 ? 0 : t % 40 === 20 ? 21 : 1)],
  ])('a client that sends %s gains no way, no speed and no blow', (_, sends) => {
    const ticks = 10 * SERVER_TICK_HZ;
    const walk = { moveY: 1 };
    const honest = run(ticks, () => 1, walk);
    const greedy = run(ticks, sends, walk);
    expect(greedy.fastest).toBeLessThanOrEqual(honest.fastest + 1e-6);
    expect(greedy.way).toBeLessThanOrEqual(honest.way + 1e-6);
    const tap = { buttons: buttonsOf('ATTACK_LIGHT') };
    expect(run(ticks, sends, tap).blows).toBeLessThanOrEqual(run(ticks, () => 1, tap).blows);
  });
});
