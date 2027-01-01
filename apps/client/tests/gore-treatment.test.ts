import {
  AGE_BANDS,
  DAMAGE_TYPES,
  HIT_LOCATIONS,
  type DamageType,
  type HitLocation,
} from '@fch/protocol';
import {
  BLOOD_LEVELS,
  DEATH_TREATMENTS,
  GoreProfileType,
  TEEN_LIMITS,
  gorePolicyFor,
  loadGameContent,
  type BloodLevel,
} from '@fch/content';
import { describe, expect, it } from 'vitest';
import {
  type GoreEvent,
  type GoreRules,
  type GoreTreatment,
  REDUCED_GORE_BLOOD,
  hitSeverity,
  minBlood,
  resolveGoreTreatment,
} from '../src/combat-fx/gore-treatment';

const content = loadGameContent();
const rank = (b: BloodLevel) => BLOOD_LEVELS.indexOf(b);
const SEVER_ALL = [
  { location: 'HEAD', part: 'HEAD', minDamageFraction: 0, lethalOnly: false },
  { location: 'TORSO', part: 'ARM', minDamageFraction: 0, lethalOnly: false },
  { location: 'LEGS', part: 'LEG', minDamageFraction: 0, lethalOnly: false },
] as const;

/** Every combination of rule fields (with and without sever rules). */
function everyRules(): GoreRules[] {
  const out: GoreRules[] = [];
  for (const bloodLevel of BLOOD_LEVELS)
    for (const allowDismemberment of [false, true])
      for (const deathTreatment of DEATH_TREATMENTS)
        for (const downedTreatment of DEATH_TREATMENTS)
          for (const sever of [undefined, SEVER_ALL])
            out.push({ bloodLevel, allowDismemberment, deathTreatment, downedTreatment, sever });
  return out;
}

/** Every moment: hits of each location, type, size, block and lethality, downed, death. */
function everyEvent(): GoreEvent[] {
  const out: GoreEvent[] = [{ kind: 'DOWNED' }, { kind: 'DEATH' }];
  for (const hitLocation of HIT_LOCATIONS as readonly HitLocation[])
    for (const damageType of DAMAGE_TYPES as readonly DamageType[])
      for (const damage of [0, 1, 10, 40, 100, 500])
        for (const blocked of [false, true])
          for (const lethal of [false, true])
            out.push({
              kind: 'HIT',
              damage,
              healthMax: 100,
              hitLocation,
              damageType,
              blocked,
              lethal,
            });
  return out;
}

const RULES = everyRules();
const EVENTS = everyEvent();

function forEveryCase(
  check: (rules: GoreRules, reduce: boolean, e: GoreEvent, t: GoreTreatment) => void,
) {
  for (const rules of RULES)
    for (const reduceGore of [false, true])
      for (const event of EVENTS)
        check(rules, reduceGore, event, resolveGoreTreatment(rules, { reduceGore }, event));
}

/** Graphic gore, as Non-Negotiable #8 means it. */
function isGraphic(t: GoreTreatment): boolean {
  return t.sever !== null || t.pool > 0 || rank(t.blood) > rank('LIGHT') || t.body === 'COLLAPSE';
}

describe('resolveGoreTreatment', () => {
  it('REQUIRED: a downed TEEN never spawns dismemberment or heavy blood', () => {
    const teen = gorePolicyFor(content, 'TEEN');
    for (const reduceGore of [false, true]) {
      for (const kind of ['DOWNED', 'DEATH'] as const) {
        const t = resolveGoreTreatment(teen, { reduceGore }, { kind });
        expect(t.sever).toBeNull();
        expect(t.pool).toBe(0);
        expect(t.spray).toBe(0);
        expect(t.splat).toBe(0);
        expect(['CUT_AWAY', 'FADE']).toContain(t.body);
        expect(isGraphic(t)).toBe(false);
      }
      // Nor does the blow that downs them, whatever it is.
      for (const e of EVENTS) {
        const t = resolveGoreTreatment(teen, { reduceGore }, e);
        expect(t.sever).toBeNull();
        expect(t.pool).toBe(0);
        expect(rank(t.blood)).toBeLessThanOrEqual(rank(TEEN_LIMITS.maxBlood));
        expect(isGraphic(t)).toBe(false);
      }
    }
  });

  it('a downed TEEN under a stray rule set still follows its policy only (the age band is never read)', () => {
    // The function takes rules, never an age: every band's own policy decides.
    for (const band of AGE_BANDS) {
      const policy = gorePolicyFor(content, band);
      const t = resolveGoreTreatment(policy, { reduceGore: false }, { kind: 'DOWNED' });
      expect(t.body).toBe(
        policy.downedTreatment === 'GRAPHIC' ? 'COLLAPSE' : policy.downedTreatment,
      );
    }
  });

  it('adults and enemies get the full treatment', () => {
    const adult = gorePolicyFor(content, 'ADULT');
    const flesh = content.get(GoreProfileType, 'gore-profile.flesh')!;
    expect(resolveGoreTreatment(adult, { reduceGore: false }, { kind: 'DOWNED' })).toMatchObject({
      body: 'COLLAPSE',
      blood: 'FULL',
    });
    const killing: GoreEvent = {
      kind: 'HIT',
      damage: 30,
      healthMax: 100,
      hitLocation: 'HEAD',
      damageType: 'PHYSICAL',
      blocked: false,
      lethal: true,
    };
    const t = resolveGoreTreatment(flesh, { reduceGore: false }, killing);
    expect(t.sever).toBe('HEAD');
    expect(t.spray).toBeGreaterThan(20);
    expect(t.splat).toBeGreaterThan(0);
    // The same with a bare hand takes nothing off, and still bleeds (#310).
    const fist = resolveGoreTreatment(flesh, { reduceGore: false }, { ...killing, severs: false });
    expect(fist.sever).toBeNull();
    expect(fist.spray).toBeGreaterThan(0);
    // ... in drops: seven seconds of fists covered the ground.
    expect(fist.splat).toBeGreaterThan(0);
    expect(fist.splat).toBeLessThan(t.splat / 2);
  });

  it('Reduce gore lowers gore for every entity: minimal blood, never dismember, fade', () => {
    forEveryCase((rules, reduce, e, t) => {
      if (!reduce) return;
      expect(t.sever).toBeNull();
      expect(t.pool).toBe(0);
      expect(rank(t.blood)).toBeLessThanOrEqual(rank(REDUCED_GORE_BLOOD));
      expect(t.splat).toBe(0);
      if (e.kind !== 'HIT') expect(t.body).toBe('FADE');
      expect(isGraphic(t)).toBe(false);
    });
  });

  it('never shows more blood than the rules allow, nor severs without permission', () => {
    forEveryCase((rules, _reduce, e, t) => {
      expect(rank(t.blood)).toBeLessThanOrEqual(rank(rules.bloodLevel));
      if (!rules.allowDismemberment) expect(t.sever).toBeNull();
      if (e.kind !== 'HIT') expect(t.sever).toBeNull();
      expect(t.spray).toBeGreaterThanOrEqual(0);
      expect(Number.isInteger(t.spray)).toBe(true);
    });
  });

  it('downed and death follow their own treatment; only a graphic one pools blood', () => {
    forEveryCase((rules, reduce, e, t) => {
      if (e.kind === 'HIT' || reduce) return;
      const treatment = e.kind === 'DOWNED' ? rules.downedTreatment : rules.deathTreatment;
      expect(t.body).toBe(treatment === 'GRAPHIC' ? 'COLLAPSE' : treatment);
      if (treatment !== 'GRAPHIC') {
        expect(t.pool).toBe(0);
        expect(t.blood).toBe('NONE');
      } else {
        expect(t.pool > 0).toBe(rank(rules.bloodLevel) >= rank('LIGHT'));
      }
    });
  });

  it('a blocked blow throws sparks and no blood; fire and light burn instead of bleeding', () => {
    forEveryCase((_rules, _reduce, e, t) => {
      if (e.kind !== 'HIT') return;
      // A block reads even when it absorbs the whole blow (#251).
      if (e.blocked) {
        expect(t.sparks).toBeGreaterThan(0);
        expect(t).toMatchObject({ spray: 0, embers: 0, sever: null, body: 'NONE' });
        return;
      }
      if (e.damage <= 0) {
        expect(t).toMatchObject({ spray: 0, sparks: 0, embers: 0, sever: null, body: 'NONE' });
        return;
      }
      if (e.blocked) {
        expect(t.sparks).toBeGreaterThan(0);
        expect(t.spray).toBe(0);
        expect(t.sever).toBeNull();
      } else if (e.damageType !== 'PHYSICAL') {
        expect(t.embers).toBeGreaterThan(0);
        expect(t.spray).toBe(0);
        expect(t.sever).toBeNull();
      } else {
        expect(t.sparks).toBe(0);
      }
      expect(t.body).toBe('NONE');
    });
  });

  it('severs by the profile rules: location, damage share and the killing blow', () => {
    const rules: GoreRules = {
      bloodLevel: 'FULL',
      allowDismemberment: true,
      deathTreatment: 'GRAPHIC',
      downedTreatment: 'GRAPHIC',
      sever: [{ location: 'HEAD', part: 'HEAD', minDamageFraction: 0.2, lethalOnly: true }],
    };
    const hit = (
      damage: number,
      lethal: boolean,
      hitLocation: HitLocation = 'HEAD',
    ): GoreEvent => ({
      kind: 'HIT',
      damage,
      healthMax: 100,
      hitLocation,
      damageType: 'PHYSICAL',
      blocked: false,
      lethal,
    });
    const off = { reduceGore: false };
    expect(resolveGoreTreatment(rules, off, hit(30, true)).sever).toBe('HEAD');
    expect(resolveGoreTreatment(rules, off, hit(30, false)).sever).toBeNull();
    expect(resolveGoreTreatment(rules, off, hit(10, true)).sever).toBeNull();
    expect(resolveGoreTreatment(rules, off, hit(30, true, 'LEGS')).sever).toBeNull();
  });

  it('scales spray with the size of the hit', () => {
    const adult = gorePolicyFor(content, 'ADULT');
    const spray = (damage: number) =>
      resolveGoreTreatment(
        adult,
        { reduceGore: false },
        {
          kind: 'HIT',
          damage,
          healthMax: 100,
          hitLocation: 'TORSO',
          damageType: 'PHYSICAL',
          blocked: false,
          lethal: false,
        },
      ).spray;
    expect(spray(2)).toBeLessThan(spray(10));
    expect(spray(10)).toBeLessThan(spray(20));
    expect(spray(20)).toBe(spray(80));
    expect(hitSeverity(0, 100)).toBe(0);
    expect(hitSeverity(5, 0)).toBe(0);
    expect(minBlood('FULL', 'MINIMAL')).toBe('MINIMAL');
  });
});
