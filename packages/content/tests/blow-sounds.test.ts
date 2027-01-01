import { describe, expect, it } from 'vitest';
import { SoundType } from '../src/audio';
import { loadGameContent } from '../src/game-content';
import { BLOW_STRENGTHS, blowSound, STRIKES, STRUCK } from '../src/schema/blows';
import CombatFeedbackType, {
  checkBlowSounds,
  combatFeedbackFor,
} from '../src/types/combat-feedback';
import EnemyType from '../src/types/enemy';
import GoreProfileType, { goreProfileFor } from '../src/types/gore-profile';
import ItemType from '../src/types/item';
import MovesetType from '../src/types/moveset';

const content = loadGameContent();
const fb = combatFeedbackFor(content);
const { sounds } = fb;
const sound = (id: string) => content.require(SoundType, id);

describe('the sounds of blows (#487)', () => {
  const pairs = STRIKES.flatMap((strikes) => STRUCK.map((struck) => [strikes, struck] as const));

  it.each(pairs)('%s on %s sounds at every strength, in at least four takes', (strikes, struck) => {
    const ids = BLOW_STRENGTHS.map((s) => blowSound(sounds?.blows, strikes, struck, s));
    expect(new Set(ids).size).toBe(BLOW_STRENGTHS.length);
    for (const id of ids) {
      const def = sound(id!);
      expect(new Set(def.variations.map((v) => v.asset)).size).toBeGreaterThanOrEqual(4);
      expect(def.pitchJitter).toBe(0.03);
      expect(def.gainJitterDb).toBe(1);
      expect(def.spatial).toBeDefined();
      // Every take as loud as it was made: the strengths keep their order (audio-library).
      expect(new Set(def.variations.map((v) => v.gainDb)).size).toBe(1);
      expect(def.gainDb).toBe(sound(ids[0]!).gainDb);
    }
  });

  it('a pair without a sound, or with two, is no valid content', () => {
    expect(checkBlowSounds([fb])).toEqual([]);
    expect(checkBlowSounds([{ id: 'a' }])).toEqual([]);
    const [first, ...rest] = sounds!.blows;
    expect(checkBlowSounds([{ id: 'a', sounds: { blows: rest } }])).toEqual([
      expect.objectContaining({ message: 'WOOD on FLESH has 0 sounds, not one' }),
    ]);
    expect(checkBlowSounds([{ id: 'a', sounds: { blows: [first!, first!, ...rest] } }])).toEqual([
      expect.objectContaining({ message: 'WOOD on FLESH has 2 sounds, not one' }),
    ]);
  });

  it('a player who is hit sounds unlike anyone they hit', () => {
    const on = (struck: 'PLAYER' | 'FLESH' | 'WOOD') =>
      STRIKES.filter((s) => s !== 'TEETH').map((s) => blowSound(sounds!.blows, s, struck, 'light'));
    for (const id of on('PLAYER')) expect([...on('FLESH'), ...on('WOOD')]).not.toContain(id);
  });

  it('every weapon says what it strikes with, and creatures of wood what they are', () => {
    for (const item of content.all(ItemType))
      if (item.moveset) expect(content.require(MovesetType, item.moveset).strikes).toBeDefined();
    for (const enemy of content.all(EnemyType))
      if (enemy.moveset) expect(content.require(MovesetType, enemy.moveset).strikes).toBeDefined();
    expect(content.require(GoreProfileType, 'gore-profile.splinter').body).toBe('WOOD');
    expect(goreProfileFor(content).body).toBe('FLESH');
  });

  it('music and the forest give way for less than half a second', () => {
    expect(sounds?.duck?.to).toBeLessThan(1);
    expect(sounds?.duck?.seconds).toBeLessThan(0.5);
    expect(sound(sounds!.fall!).bus).toBe('SFX');
    expect(
      CombatFeedbackType.schema.safeParse({ ...fb, sounds: { swing: 'x', blow: 'y' } }).success,
    ).toBe(false);
  });
});
