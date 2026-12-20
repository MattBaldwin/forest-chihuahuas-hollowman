import {
  AGE_BANDS,
  BODY_FRAMES,
  FACIAL_HAIR_STYLES,
  sanitizeAppearance,
  DEFAULT_APPEARANCE,
  FACE_VARIANTS,
  HAIR_STYLES,
  MAX_HEIGHT_M,
  MIN_HEIGHT_M,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  appearanceFields,
  appearancePresets,
  loadGameContent,
  SKIN_TONE_SWATCHES,
  readField,
  writeField,
  type AppearanceField,
} from '../src';

const byKey = (fields: AppearanceField[], key: string) => {
  const field = fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field;
};

describe('appearanceFields', () => {
  const content = loadGameContent();
  const fields = appearanceFields(content);

  it('covers every leaf field of an appearance, body frame then age band first', () => {
    expect(fields.map((f) => f.key)).toEqual([
      'bodyFrame',
      'ageBand',
      'bodyType',
      'height',
      'skinTone',
      'face',
      'hair.style',
      'hair.color',
      'facialHair.style',
      'facialHair.color',
      'clothing.top',
      'clothing.bottom',
      'clothing.footwear',
      'colors.primary',
      'colors.secondary',
      'colors.accent',
    ]);
  });

  it('generates choice options from the schema enums, with labels', () => {
    const age = byKey(fields, 'ageBand');
    expect(age.kind).toBe('choice');
    if (age.kind !== 'choice') return;
    expect(age.options.map((o) => o.value)).toEqual([...AGE_BANDS]);
    expect(age.options[0]?.label).toBe('Teen (13–17)');
    const hair = byKey(fields, 'hair.style');
    if (hair.kind !== 'choice') throw new Error('hair.style should be a choice');
    expect(hair.options.map((o) => o.value)).toEqual([...HAIR_STYLES]);
    expect(hair.group).toBe('Hair');
  });

  it('generates ranges from the schema bounds', () => {
    expect(byKey(fields, 'height')).toMatchObject({
      kind: 'range',
      min: MIN_HEIGHT_M,
      max: MAX_HEIGHT_M,
      step: 0.01,
    });
    expect(byKey(fields, 'face')).toMatchObject({
      kind: 'range',
      min: 0,
      max: FACE_VARIANTS - 1,
      step: 1,
    });
  });

  it('offers the skin palette, then any other colours the presets use, as swatches', () => {
    const skin = byKey(fields, 'skinTone');
    if (skin.kind !== 'color') throw new Error('skinTone should be a colour');
    expect(skin.swatches.slice(0, SKIN_TONE_SWATCHES.length)).toEqual([...SKIN_TONE_SWATCHES]);
    const used = appearancePresets(content).map((p) => p.appearance.skinTone);
    for (const tone of used) expect(skin.swatches).toContain(tone);
    expect(new Set(skin.swatches).size).toBe(skin.swatches.length);
    const hair = byKey(fields, 'hair.color');
    if (hair.kind !== 'color') throw new Error('hair.color should be a colour');
    expect(new Set(hair.swatches)).toEqual(
      new Set(appearancePresets(content).map((p) => p.appearance.hair.color)),
    );
  });

  it('has a broad skin range: at least 12 tones, very light to very deep', () => {
    expect(SKIN_TONE_SWATCHES.length).toBeGreaterThanOrEqual(12);
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const values = SKIN_TONE_SWATCHES.map(luminance);
    expect(Math.max(...values)).toBeGreaterThan(0.85);
    expect(Math.min(...values)).toBeLessThan(0.15);
    // Ordered light to deep, so the picker reads as a range.
    for (let i = 1; i < values.length; i++) expect(values[i]!).toBeLessThan(values[i - 1]!);
  });

  it('has only the schema palette without content', () => {
    const skin = byKey(appearanceFields(), 'skinTone');
    expect(skin).toMatchObject({ kind: 'color', swatches: [...SKIN_TONE_SWATCHES] });
    expect(byKey(appearanceFields(), 'hair.color')).toMatchObject({ kind: 'color', swatches: [] });
  });

  it('offers the body frame as a Male / Female toggle', () => {
    const frame = byKey(fields, 'bodyFrame');
    expect(frame).toMatchObject({ kind: 'choice', control: 'toggle', title: 'Body' });
    if (frame.kind !== 'choice') return;
    expect(frame.options).toEqual([
      { value: 'MASCULINE', label: 'Male' },
      { value: 'FEMININE', label: 'Female' },
    ]);
    expect(frame.options.map((o) => o.value)).toEqual([...BODY_FRAMES]);
  });

  it('never limits hair, facial hair or any other option by body frame', () => {
    // Options come from the schema alone: the same for both frames.
    for (const field of fields) {
      if (field.key === 'bodyFrame' || field.kind !== 'choice') continue;
      expect(field.options.length).toBeGreaterThan(1);
    }
    const hair = byKey(fields, 'hair.style');
    if (hair.kind !== 'choice') throw new Error('hair.style should be a choice');
    for (const frame of BODY_FRAMES) {
      for (const style of HAIR_STYLES) {
        const look = writeField(
          { ...DEFAULT_APPEARANCE, bodyFrame: frame },
          ['hair', 'style'],
          style,
        );
        expect(look).toMatchObject({ bodyFrame: frame, hair: { style } });
      }
      for (const style of FACIAL_HAIR_STYLES) {
        const look = writeField(
          { ...DEFAULT_APPEARANCE, bodyFrame: frame },
          ['facialHair', 'style'],
          style,
        );
        expect(look).toMatchObject({ bodyFrame: frame, facialHair: { style } });
      }
    }
    // Switching frame keeps every other choice.
    const styled = { ...DEFAULT_APPEARANCE, hair: { style: 'LONG' as const, color: '#112233' } };
    expect(writeField(styled, ['bodyFrame'], 'FEMININE')).toEqual({
      ...styled,
      bodyFrame: 'FEMININE',
    });
  });

  it('loads looks saved before body frames with the male frame they rendered with', () => {
    const { bodyFrame: _omit, ...old } = DEFAULT_APPEARANCE;
    const loaded = sanitizeAppearance({ ...old, hair: { style: 'BUN', color: '#a0522d' } });
    expect(loaded.bodyFrame).toBe('MASCULINE');
    expect(loaded.hair).toEqual({ style: 'BUN', color: '#a0522d' });
    expect(sanitizeAppearance({ ...old, bodyFrame: 'ROBOT' }).bodyFrame).toBe('MASCULINE');
    expect(sanitizeAppearance({ ...old, bodyFrame: 'FEMININE' }).bodyFrame).toBe('FEMININE');
  });
});

describe('readField / writeField', () => {
  it('reads top-level and nested fields', () => {
    expect(readField(DEFAULT_APPEARANCE, ['height'])).toBe(DEFAULT_APPEARANCE.height);
    expect(readField(DEFAULT_APPEARANCE, ['hair', 'color'])).toBe(DEFAULT_APPEARANCE.hair.color);
  });

  it('writes a copy and leaves the original alone', () => {
    const next = writeField(DEFAULT_APPEARANCE, ['hair', 'color'], '#123456');
    expect(next.hair.color).toBe('#123456');
    expect(next.hair.style).toBe(DEFAULT_APPEARANCE.hair.style);
    expect(DEFAULT_APPEARANCE.hair.color).not.toBe('#123456');
  });

  it('ignores invalid values', () => {
    expect(writeField(DEFAULT_APPEARANCE, ['ageBand'], 'ANCIENT').ageBand).toBe(
      DEFAULT_APPEARANCE.ageBand,
    );
    expect(writeField(DEFAULT_APPEARANCE, ['height'], 9).height).toBe(MAX_HEIGHT_M);
  });
});
