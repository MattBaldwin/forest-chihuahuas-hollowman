import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import LightType from '../src/types/light';
import SessionPresetType from '../src/types/session-preset';

/**
 * The flashlight starts on (#375), except in full daylight (#397: a player starts out by day with
 * it off and switches it on at dusk). Left on from the start, it must still give light through
 * the whole first night, in every preset: a game starts at the beginning of day one, so a fresh
 * battery has to outlast day one, its dusk and night one. Shorten the battery or lengthen a
 * preset and this fails.
 */
describe('a fresh flashlight left on from the start (#375)', () => {
  const content = loadGameContent();
  const flashlight = content.get(LightType, 'light.flashlight')!;
  const presets = content.all(SessionPresetType);

  it('starts on, with a battery that runs down', () => {
    expect(flashlight.startsOn).toBe(true);
    expect(flashlight.fuel).toBeDefined();
  });

  it.each(presets.map((p) => [p.id, p] as const))('lasts through night one in %s', (_, p) => {
    const { capacity, drainPerSecond } = flashlight.fuel!;
    const lastsSeconds = capacity / drainPerSecond;
    const { DAY, DUSK, NIGHT } = p.phaseSeconds;
    expect(lastsSeconds).toBeGreaterThan(DAY + DUSK + NIGHT);
  });
});
