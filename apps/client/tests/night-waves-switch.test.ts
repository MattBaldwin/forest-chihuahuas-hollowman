import type { SimEvent } from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { describe, expect, it, vi } from 'vitest';
import { parseGameLaunch } from '../src/net/create-transport';
import { LocalGameHost } from '../src/net/local-host';
import { wantsNightWaves } from '../src/net/starter-kit';

/**
 * #51: Mark and the night's wave are off in every shipped preset until the HUD shows Mark.
 * Test-kit builds turn them on for one game, `?nightwaves=on`.
 */
describe('the night waves switch (#51)', () => {
  it('is on in the playable build unless ?nightwaves=off (playable 15)', () => {
    expect(wantsNightWaves('', false, true)).toBe(true);
    expect(wantsNightWaves('?start=endgame', false, true)).toBe(true);
    expect(wantsNightWaves('?nightwaves=on', false, true)).toBe(true);
    expect(wantsNightWaves('?nightwaves=off', false, true)).toBe(false);
    expect(wantsNightWaves('?nightwaves=off', true, true)).toBe(false);
  });

  it('is read from ?nightwaves=on, only with the test kit, single player only', () => {
    expect(wantsNightWaves('?nightwaves=on', true)).toBe(true);
    expect(wantsNightWaves('?nightwaves=on', false)).toBe(false);
    expect(wantsNightWaves('?nightwaves=1', true)).toBe(false);
    expect(wantsNightWaves('', true)).toBe(false);
    expect(parseGameLaunch({}, '?nightwaves=on&creatures=on', true)).toEqual({
      mode: 'SINGLE_PLAYER',
      creatures: true,
      nightWaves: true,
    });
    expect(parseGameLaunch({}, '?nightwaves=on', false)).toEqual({ mode: 'SINGLE_PLAYER' });
    expect(parseGameLaunch({ mode: 'MULTIPLAYER' }, '?nightwaves=on', true)).toEqual({
      mode: 'MULTIPLAYER',
      host: true,
    });
  });

  it('reaches the sim the worker creates, which then tells the player their Mark on joining', async () => {
    const createSim = vi.fn(simModule.createSim);
    for (const nightWavesOn of [true, undefined]) {
      const sent: unknown[] = [];
      const host = new LocalGameHost(
        {
          seed: 'waves',
          displayName: 'Solo',
          staticWorld: testStaticWorld(),
          ...(nightWavesOn ? { nightWavesOn } : {}),
        },
        (m) => sent.push(m),
        () => 0,
      );
      await host.start({ ...simModule, createSim }, false);
      expect(createSim.mock.lastCall?.[0]?.nightWavesOn).toBe(nightWavesOn);
      const events = sent.flatMap((m) =>
        (m as { type?: string }).type === 'EVENTS' ? (m as { events: SimEvent[] }).events : [],
      );
      const mark = events.filter((e) => e.type === 'MARK_CHANGED');
      expect(mark).toEqual(
        nightWavesOn ? [expect.objectContaining({ mark: 0, reason: 'SYNC' })] : [],
      );
      host.stop();
    }
  });
});
