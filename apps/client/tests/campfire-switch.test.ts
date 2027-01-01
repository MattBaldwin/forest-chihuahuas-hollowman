import type { CampfireState, SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it, vi } from 'vitest';
import { DIES_DOWN, emberGlow, SimFireFollower } from '../src/engine/lighting/sim-fire';
import { parseGameLaunch } from '../src/net/create-transport';
import { LocalGameHost } from '../src/net/local-host';
import { wantsCampfire } from '../src/net/starter-kit';

/**
 * #52: the simulated camp fire is off in every shipped preset until feeding and relighting have a
 * button and the fire's look is reviewed. Test-kit builds turn it on for one game, `?campfire=on`.
 */
describe('the camp fire switch (#52)', () => {
  it('is read from ?campfire=on, only with the test kit, single player only', () => {
    expect(wantsCampfire('?campfire=on', true)).toBe(true);
    expect(wantsCampfire('?campfire=on', false)).toBe(false);
    expect(wantsCampfire('?campfire=1', true)).toBe(false);
    expect(wantsCampfire('', true)).toBe(false);
    expect(parseGameLaunch({}, '?campfire=on', true)).toEqual({
      mode: 'SINGLE_PLAYER',
      campfire: true,
    });
    expect(parseGameLaunch({}, '?campfire=on', false)).toEqual({ mode: 'SINGLE_PLAYER' });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER' }, '?campfire=on', true)).toEqual({
      mode: 'MULTIPLAYER',
      host: true,
    });
  });

  it('reaches the sim the worker creates, which then has a fire and says so on joining', async () => {
    const createSim = vi.fn(simModule.createSim);
    for (const campfireOn of [true, undefined]) {
      const sent: unknown[] = [];
      const host = new LocalGameHost(
        {
          seed: 'campfire',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          ...(campfireOn ? { campfireOn } : {}),
        },
        (m) => sent.push(m),
        () => 0,
      );
      await host.start({ ...simModule, createSim }, false);
      expect(createSim.mock.lastCall?.[0]?.campfireOn).toBe(campfireOn);
      const events = sent.flatMap((m) =>
        (m as { type?: string }).type === 'EVENTS' ? (m as { events: SimEvent[] }).events : [],
      );
      const fire = events.filter((e) => e.type === 'CAMPFIRE');
      expect(fire.length).toBe(campfireOn ? 1 : 0);
      host.stop();
    }
  });
});

describe('the drawn fire follows the sim fire (#52)', () => {
  const event = (o: Partial<Extract<SimEvent, { type: 'CAMPFIRE' }>>): SimEvent => ({
    type: 'CAMPFIRE',
    tick: 1,
    entityId: 1,
    x: 0,
    z: 0,
    tier: 1,
    lit: true,
    fuel: 100,
    fuelMax: 600,
    burnPerSecond: 1,
    radius: 12,
    radiusPerSecond: 0,
    fullRadius: 12,
    safeRadius: 9,
    reason: 'TICK',
    ...o,
  });

  it('changes nothing until the sim has a fire', () => {
    const f = new SimFireFollower();
    f.handle([{ type: 'PHASE_CHANGED' } as unknown as SimEvent], 0);
    expect(f.look(0, 10)).toBeNull();
  });

  it('scales the look radius by the sim fire, carries on at its rate, and goes out', () => {
    const f = new SimFireFollower();
    f.handle([event({ radius: 6, radiusPerSecond: -0.5 })], 10);
    expect(f.look(10, 10)).toEqual({ radius: 5, strength: 0.5 });
    const later = f.look(11, 10)!;
    expect(later.radius).toBeCloseTo((5.5 / 12) * 10, 5);
    // Never further than two seconds on a guess.
    expect(f.look(100, 10)!.radius).toBeCloseTo((5 / 12) * 10, 5);
    f.handle([event({ lit: false, radius: 0, reason: 'WENT_OUT' })], 12);
    // The ground is safe no more; its light goes over into the embers' in half a second, not at once.
    expect(f.safe).toBeNull();
    let before = f.look(12, 10)!.strength;
    expect(before).toBeCloseTo(5 / 12, 5);
    for (let i = 1; i < DIES_DOWN * 60; i++) {
      const { strength, radius } = f.look(12 + i / 60, 10)!;
      expect(strength).toBeLessThan(before);
      expect(before - strength).toBeLessThan(0.05);
      expect(radius).toBeCloseTo((5 / 12) * 10, 5);
      before = strength;
    }
    expect(f.look(12 + DIES_DOWN, 10)).toEqual({ radius: 0, strength: 0 });
    // Fed again before it is all gone, it burns; told that it is out from the start, it never fades.
    f.handle([event({})], 12.2);
    expect(f.look(12.2, 10)!.strength).toBe(1);
    const late = new SimFireFollower();
    late.handle([event({ lit: false, radius: 0 })], 5);
    expect(late.look(5, 10)).toEqual({ radius: 0, strength: 0 });
  });

  it('fed, its light slides out to the new size, told once a second, and never jumps (#494)', () => {
    for (const fps of [20, 60]) {
      const f = new SimFireFollower();
      // Fed at 1 s: from there it grows 2 m a second, which the client hears of a second later.
      const size = (t: number) => (t < 1 ? 5 - 0.01 * t : Math.min(10, 4.99 + 2 * (t - 1)));
      const rate = (t: number) => (t <= 1 ? -0.01 : t < 3.5 ? 2 : -0.01);
      let before = (size(0) / 12) * 10;
      for (let i = 0; i <= 8 * fps; i++) {
        const t = i / fps;
        if (i % fps === 0) f.handle([event({ radius: size(t), radiusPerSecond: rate(t) })], t);
        const now = f.look(t, 10)!.radius;
        // Its own 2 m a second, and the 2 m it was behind closing over 0.8 s: never 6 m a second.
        expect(Math.abs(now - before) * 1.2, `${fps} ${t}`).toBeLessThan(6 / fps);
        before = now;
      }
      expect(before * 1.2).toBeCloseTo(10, 1);
    }
  });

  it('its embers glow as long as fuel alone lights it: falling all the way, then nothing (#394)', () => {
    const f = new SimFireFollower();
    const glow = (now: number) => f.glow(now);
    f.handle([event({ embersLeft: 0, embersFor: 30 })], 0);
    expect(glow(0)).toBe(0);
    const out = { lit: false, radius: 0, safeRadius: 0, embersFor: 30 } as const;
    let before = Infinity;
    // Sixty frames a second, told once a second how long is left.
    for (let i = 0; i < 30 * 60; i++) {
      if (i % 60 === 0) f.handle([event({ ...out, embersLeft: 30 - i / 60 })], i / 60);
      const now = glow(i / 60);
      // (Over the first half second they come out as the flame goes.)
      const dies = i / 60 < DIES_DOWN;
      if (i > 0) expect(now).toBeGreaterThan(0);
      if (dies) expect(f.look(i / 60, 10)!.strength).toBeGreaterThan(0);
      else {
        expect(f.look(i / 60, 10)!.strength).toBe(0);
        if (i > DIES_DOWN * 60) expect(now).toBeLessThan(before);
      }
      before = now;
    }
    // Two seconds before the end it is still easy to see.
    expect(emberGlow(2 / 30)).toBeGreaterThan(0.12);
    f.handle([event({ ...out, embersLeft: 0 })], 30);
    expect(glow(30)).toBe(0);
    f.handle([event({ embersLeft: 0, embersFor: 30 })], 31);
    expect(glow(31)).toBe(0);
  });

  it('untold, embers do not go on fading for long by the client’s own clock', () => {
    const f = new SimFireFollower();
    f.handle([event({ lit: false, embersLeft: 20, embersFor: 30 })], 0);
    expect(f.embers(100)).toBeCloseTo(18 / 30, 5);
  });

  it('starts from the fire the authority last sent, though the scene missed it (#397, 06-cold)', () => {
    // The join's sync went by before the scene listened: the fire started out. Drawn burning
    // under "Fire out" before; now out.
    let known: CampfireState | null = null;
    const f = new SimFireFollower(() => known);
    expect(f.look(0, 10)).toBeNull();
    known = event({ lit: false, radius: 0, reason: 'SYNC' }) as CampfireState;
    expect(f.look(1, 10)).toEqual({ radius: 0, strength: 0 });
    // Its own events win from then on.
    f.handle([event({ radius: 6, radiusPerSecond: 0, reason: 'FED' })], 2);
    expect(f.look(2, 10)).toEqual({ radius: 5, strength: 0.5 });
  });
});
