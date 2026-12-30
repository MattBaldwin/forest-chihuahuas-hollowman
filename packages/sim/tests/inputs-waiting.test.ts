import { buttonsOf, emptyInput, SERVER_TICK_HZ, type InputCommand } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { createSim } from '../src/sim';
import { WAITING_HEARD, WAITING_WINDOW } from '../src/systems/input';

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
  it.each([1, 2, 3])('%i: their player is told, once they waited a whole second', (late) => {
    const { told } = run(WAITING_WINDOW, (t) => (t === 0 ? late + 1 : 1));
    expect(told).toEqual([{ t: WAITING_WINDOW - 1, ticks: late, audience: 'p' }]);
  });

  it('nobody is told where the arrivals use them up now and then', () => {
    // Three at once every third tick.
    expect(run(200, (t) => (t % 3 === 0 ? 3 : 0)).told).toEqual([]);
    // None for four ticks every second, and then all of them.
    expect(run(200, (t) => (t % 20 < 4 ? 0 : t % 20 === 4 ? 5 : 1)).told).toEqual([]);
  });

  it('only what never ran out in that second counts', () => {
    const { told } = run(WAITING_WINDOW, (t) => (t === 0 ? 4 : t === 10 ? 0 : t === 12 ? 2 : 1));
    expect(told.map((e) => e.ticks)).toEqual([2]);
  });

  it('a client that does nothing about it hears it now and then, not every tick', () => {
    const { told } = run(10 * SERVER_TICK_HZ, (t) => (t === 0 ? 4 : 1));
    expect(told.length).toBeLessThanOrEqual(
      Math.ceil((10 * SERVER_TICK_HZ) / (WAITING_WINDOW + WAITING_HEARD)),
    );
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
