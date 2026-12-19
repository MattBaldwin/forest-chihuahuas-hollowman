import { AGE_BANDS, DEFAULT_APPEARANCE, sanitizeAppearance } from '@fch/protocol';
import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
  Appearance,
  ContentRegistry,
  GorePolicyType,
  appearancePresets,
  checkGorePolicies,
  defineContentType,
  formatIssue,
  gorePolicyFor,
  loadGameContent,
} from '../src';

const content = loadGameContent();

describe('appearance presets', () => {
  const presets = appearancePresets(content);

  it('has about 8 presets covering every age band', () => {
    expect(presets.length).toBeGreaterThanOrEqual(8);
    expect(new Set(presets.map((p) => p.appearance.ageBand))).toEqual(new Set(AGE_BANDS));
  });

  it('are valid network appearances (sanitizing changes nothing)', () => {
    for (const preset of presets) {
      expect(sanitizeAppearance(preset.appearance)).toEqual(preset.appearance);
    }
  });

  it('shares its shape with the protocol type', () => {
    expect(Appearance.parse(DEFAULT_APPEARANCE)).toEqual(DEFAULT_APPEARANCE);
    expect(() => Appearance.parse({ ...DEFAULT_APPEARANCE, ageBand: 'CHILD' })).toThrow();
    expect(() => Appearance.parse({ ...DEFAULT_APPEARANCE, skinTone: 'tan' })).toThrow();
  });
});

describe('gore policy', () => {
  it('has one policy per age band, and the teen one is never graphic', () => {
    for (const band of AGE_BANDS) expect(gorePolicyFor(content, band).ageBand).toBe(band);
    expect(gorePolicyFor(content, 'TEEN')).toMatchObject({
      allowDismemberment: false,
      bloodLevel: 'MINIMAL',
      deathTreatment: 'CUT_AWAY',
    });
    expect(gorePolicyFor(content, 'ADULT')).toMatchObject({
      allowDismemberment: true,
      bloodLevel: 'FULL',
      deathTreatment: 'GRAPHIC',
    });
  });

  const base = {
    bloodLevel: 'FULL',
    allowDismemberment: true,
    deathTreatment: 'GRAPHIC',
    downedTreatment: 'GRAPHIC',
  } as const;
  const everyBand = AGE_BANDS.map((ageBand) => ({
    ...base,
    id: `gore-policy.${ageBand.toLowerCase().replace('_', '-')}`,
    ageBand,
  }));

  it('rejects a graphic teen policy, a missing band and a duplicate band', () => {
    const messages = checkGorePolicies(everyBand).map((v) => `${v.id}:${v.path?.join('.')}`);
    // The all-graphic set breaks every teen limit...
    expect(messages).toEqual([
      'gore-policy.teen:bloodLevel',
      'gore-policy.teen:allowDismemberment',
      'gore-policy.teen:deathTreatment',
      'gore-policy.teen:downedTreatment',
    ]);
    // ...and band coverage is checked too.
    const gaps = checkGorePolicies([
      ...everyBand.slice(1),
      { ...everyBand[1]!, id: 'gore-policy.x' },
    ]);
    expect(gaps.map((v) => v.message)).toEqual(
      expect.arrayContaining([
        'No gore policy for age band TEEN',
        expect.stringMatching(/^Age band YOUNG_ADULT has 2 gore policies/),
      ]),
    );
  });

  it('reports rule violations as RULE issues from the registry', () => {
    const registry = new ContentRegistry().addTypes([GorePolicyType]).register(everyBand);
    const issues = registry.validate();
    expect(issues.every((i) => i.kind === 'RULE')).toBe(true);
    expect(issues.map(formatIssue)).toContain(
      '[RULE] gore-policy.teen at allowDismemberment: gore-policy: TEEN: never dismember',
    );
    expect(() => registry.assertValid()).toThrow(/TEEN: never dismember/);
  });
});

describe('collection rules', () => {
  it('run over all definitions of the type, and only when declared', () => {
    const seen: string[][] = [];
    const Thing = defineContentType('thing', z.object({}), {
      check: (defs) => {
        seen.push(defs.map((d) => d.id));
        return defs.length > 1 ? [{ message: 'only one thing allowed' }] : [];
      },
    });
    const Plain = defineContentType('plain', z.object({}));
    expect(Plain.check).toBeUndefined();
    const registry = new ContentRegistry()
      .addTypes([Thing, Plain])
      .register([{ id: 'thing.b' }, { id: 'thing.a' }, { id: 'plain.x' }]);
    expect(registry.validate().map(formatIssue)).toEqual([
      '[RULE] (no id): thing: only one thing allowed',
    ]);
    expect(seen).toEqual([['thing.a', 'thing.b']]);
  });
});
