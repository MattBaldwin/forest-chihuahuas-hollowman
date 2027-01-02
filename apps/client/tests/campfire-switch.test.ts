import type { CampfireState, SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it, vi } from 'vitest';
import { SimFireFollower } from '../src/engine/lighting/sim-fire';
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
    expect(f.look(12, 10)).toEqual({ radius: 0, strength: 0 });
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
