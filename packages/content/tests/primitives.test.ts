import { describe, expect, it } from 'vitest';
import {
  AssetRef,
  ContentId,
  LocalizableText,
  RARITIES,
  Rarity,
  contentTypeOf,
  resolveText,
} from '../src/schema/primitives';

describe('ContentId', () => {
  it.each(['item.stick', 'chihuahua.mohawk', 'item.crossbow-rusty', 'scare.audio.whisper-1'])(
    'accepts %s',
    (id) => expect(ContentId.safeParse(id).success).toBe(true),
  );
  it.each(['stick', 'Item.stick', 'item.Stick', 'item.', 'item..x', 'item.x_y', 'item.-x', ''])(
    'rejects %j',
    (id) => expect(ContentId.safeParse(id).success).toBe(false),
  );
  it('contentTypeOf returns the namespace', () => {
    expect(contentTypeOf('appearance-preset.rookie')).toBe('appearance-preset');
    expect(contentTypeOf('bare')).toBe('bare');
  });
});

describe('Rarity', () => {
  it('is the bible scale in order', () => {
    expect(RARITIES).toEqual(['NORMAL', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY']);
    expect(Rarity.safeParse('MYTHIC').success).toBe(false);
  });
});

describe('LocalizableText', () => {
  it('accepts a string or an object with English', () => {
    expect(LocalizableText.safeParse('STAY IN THE LIGHT.').success).toBe(true);
    expect(LocalizableText.safeParse({ en: 'Torch', de: 'Fackel' }).success).toBe(true);
    expect(LocalizableText.safeParse({ de: 'Fackel' }).success).toBe(false);
    expect(LocalizableText.safeParse('').success).toBe(false);
  });

  it('resolves with fallback to English', () => {
    const text = { en: 'Torch', de: 'Fackel' };
    expect(resolveText('Stick', 'de')).toBe('Stick');
    expect(resolveText(text)).toBe('Torch');
    expect(resolveText(text, 'de')).toBe('Fackel');
    expect(resolveText(text, 'de-AT')).toBe('Fackel');
    expect(resolveText(text, 'fr')).toBe('Torch');
  });
});

describe('AssetRef', () => {
  it.each(['models/humanoid-base', 'audio/growls/low-01'])('accepts %s', (ref) =>
    expect(AssetRef.safeParse(ref).success).toBe(true),
  );
  it.each(['humanoid', 'models/Humanoid', '/models/x', 'models/x.glb'])('rejects %s', (ref) =>
    expect(AssetRef.safeParse(ref).success).toBe(false),
  );
});
