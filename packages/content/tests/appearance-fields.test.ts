import {
  AGE_BANDS,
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

  it('covers every leaf field of an appearance, age band first', () => {
    expect(fields.map((f) => f.key)).toEqual([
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

  it('offers the colours the presets use as swatches', () => {
    const skin = byKey(fields, 'skinTone');
    if (skin.kind !== 'color') throw new Error('skinTone should be a colour');
    const used = appearancePresets(content).map((p) => p.appearance.skinTone);
    expect(new Set(skin.swatches)).toEqual(new Set(used));
    expect(skin.swatches.length).toBeGreaterThan(1);
  });

  it('has no swatches without content', () => {
    const skin = byKey(appearanceFields(), 'skinTone');
    expect(skin).toMatchObject({ kind: 'color', swatches: [] });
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
