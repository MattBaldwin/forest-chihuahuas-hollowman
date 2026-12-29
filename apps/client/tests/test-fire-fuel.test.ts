import type { ServerMessage } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it } from 'vitest';
import { LocalGameHost } from '../src/net/local-host';
import { wantsTestFireFuel } from '../src/net/starter-kit';

/**
 * `?fire=<seconds>` (#397 blind review): a test launch that starts the camp fire with little
 * fuel, so the fire low, out with its embers and cold can be shot without its whole burn-down.
 */
describe('test launch fire fuel (test and preview builds only)', () => {
  it('is honoured only when allowed, for a number of seconds', () => {
    expect(wantsTestFireFuel('?kit=1&fire=20', true)).toBe(20);
    expect(wantsTestFireFuel('?fire=0', true)).toBe(0);
    expect(wantsTestFireFuel('?fire=7.5', true)).toBe(7.5);
    expect(wantsTestFireFuel('?fire=20', false)).toBeNull();
    expect(wantsTestFireFuel('?fire=low', true)).toBeNull();
    expect(wantsTestFireFuel('?fire=-3', true)).toBeNull();
    expect(wantsTestFireFuel('?phase=night', true)).toBeNull();
  });

  const fireAtStart = async (startFireFuel?: number) => {
    const sent: ServerMessage[] = [];
    const host = new LocalGameHost(
      {
        seed: 'test',
        displayName: 'Solo',
        staticWorld: testStaticWorld(),
        campfireOn: true,
        ...(startFireFuel !== undefined ? { startFireFuel } : {}),
      },
      (m) => sent.push(m),
      () => 0,
    );
    await host.start(simModule, false);
    const fire = sent
      .flatMap((m) => (m.type === 'EVENTS' ? m.events : []))
      .find((e) => e.type === 'CAMPFIRE');
    host.stop();
    return fire as { fuel: number; burnPerSecond: number; lit: boolean } | undefined;
  };

  it('starts the fire with that many seconds of burning, through the sim, and out at 0', async () => {
    const full = await fireAtStart();
    const low = await fireAtStart(20);
    const out = await fireAtStart(0);
    const seconds = (f: typeof full) => (f ? f.fuel / f.burnPerSecond : NaN);
    expect(seconds(full)).toBeGreaterThan(120);
    expect(seconds(low)).toBeCloseTo(20, 5);
    expect(low?.lit).toBe(true);
    expect(out).toMatchObject({ fuel: 0, lit: false });
  });
});
