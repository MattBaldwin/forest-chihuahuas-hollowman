import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import SessionPresetType, {
  PhaseDurations,
  checkSessionPresets,
  cycleSeconds,
  sessionPresetFor,
} from '../src/types/session-preset';

const mp = (id: string, sessionLength?: 'SHORT' | 'STANDARD' | 'LONG') =>
  ({ id, mode: 'MULTIPLAYER', sessionLength }) as const;
const sp = { id: 'session-preset.sp', mode: 'SINGLE_PLAYER' } as const;

describe('session presets', () => {
  it('ships one preset per multiplayer session length and one for single player', () => {
    const all = loadGameContent().all(SessionPresetType);
    expect(checkSessionPresets(all)).toEqual([]);
    expect(all.map((p) => p.id).sort()).toEqual([
      'session-preset.long',
      'session-preset.short',
      'session-preset.single-player',
      'session-preset.standard',
    ]);
    expect(cycleSeconds(sessionPresetFor(all, 'MULTIPLAYER', 'STANDARD'))).toBe(810);
  });

  it('keeps every multiplayer preset agreed on containers (#37): the lobby picks one later', () => {
    const full = [mp('a', 'SHORT'), mp('b', 'STANDARD'), mp('c', 'LONG'), sp];
    const on = <T extends object>(p: T) => ({ ...p, containers: true });
    expect(checkSessionPresets([...full.slice(0, 3).map(on), sp])).toEqual([]);
    expect(
      checkSessionPresets([on(mp('a', 'SHORT')), mp('b', 'STANDARD'), mp('c', 'LONG'), sp]),
    ).toEqual([{ message: 'MULTIPLAYER presets must agree on `containers`' }]);
    // Single player may differ: it has its own preset.
    expect(checkSessionPresets([...full.slice(0, 3), { ...sp, containers: true }])).toEqual([]);
  });

  it('keeps every multiplayer preset agreed on crafting (#307), off by default', () => {
    const full = [mp('a', 'SHORT'), mp('b', 'STANDARD'), mp('c', 'LONG'), sp];
    const on = <T extends object>(p: T) => ({ ...p, crafting: true });
    expect(checkSessionPresets([...full.slice(0, 3).map(on), sp])).toEqual([]);
    expect(
      checkSessionPresets([on(mp('a', 'SHORT')), mp('b', 'STANDARD'), mp('c', 'LONG'), sp]),
    ).toEqual([{ message: 'MULTIPLAYER presets must agree on `crafting`' }]);
    for (const preset of loadGameContent().all(SessionPresetType)) {
      expect(preset.crafting, preset.id).toBe(false);
    }
  });

  it('rejects a missing, duplicated or misplaced session length', () => {
    const full = [mp('a', 'SHORT'), mp('b', 'STANDARD'), mp('c', 'LONG'), sp];
    expect(checkSessionPresets(full)).toEqual([]);
    expect(checkSessionPresets([mp('a', 'SHORT'), mp('c', 'LONG'), sp])).toEqual([
      { message: 'Need exactly one MULTIPLAYER preset for STANDARD, found 0' },
    ]);
    expect(checkSessionPresets([...full, mp('d', 'LONG')])[0]?.message).toMatch(/LONG, found 2/);
    expect(checkSessionPresets([...full, mp('e')])).toContainEqual(
      expect.objectContaining({ id: 'e', path: ['sessionLength'] }),
    );
    expect(checkSessionPresets([...full, { ...sp, id: 'x', sessionLength: 'LONG' }])).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'x', path: ['sessionLength'] }),
        { message: 'Need exactly one SINGLE_PLAYER preset, found 2' },
      ]),
    );
  });

  it('needs every phase, each a positive number of seconds', () => {
    expect(PhaseDurations.safeParse({ DAY: 1, DUSK: 1, NIGHT: 1, DAWN: 1 }).success).toBe(true);
    expect(PhaseDurations.safeParse({ DAY: 1, DUSK: 1, NIGHT: 1 }).success).toBe(false);
    expect(PhaseDurations.safeParse({ DAY: 0, DUSK: 1, NIGHT: 1, DAWN: 1 }).success).toBe(false);
    expect(PhaseDurations.safeParse({ DAY: 1, DUSK: 1, NIGHT: 1, DAWN: 1, NOON: 1 }).success).toBe(
      false,
    );
  });
});
