import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Footprint } from '../src/engine/contact-shadows';
import { CONTACT_SHADOW } from '../src/engine/contact-shadows';
import { fightStage } from './fixtures/fight-stage';

/*
 * What carries a bare-fisted blow (#310). The front foot was in the air for a third of the chain, off
 * its shadow in every second picture seen from above, and still up as the fist landed; and before the
 * held blow the whole body stood still, coiled, for as long as the button took to be one.
 */

const FPS = 30;
/** The press rests this many pictures on the button before it is a held blow. */
const RESTS = 10;
/** Higher than this (m) over where it stands at ease, a foot is off the ground. */
const UP = 0.03;
/** The drawn ground is so much lower than where the sim has the feet, as in the game (m). */
const UNDER = 0.02;

interface Moment {
  picture: number;
  /** Which blow of the fight this is, and its phase (contact at 1). */
  blow: number;
  phase: number;
  /** How high the front foot's heel and ball are over the ground, less at ease; the lower one (m). */
  foot: number;
  /** How far the front foot, and hips, chest, head and fist together, went since the last picture (m). */
  slid: number;
  went: number;
  /** How far the feet are apart (m), and the shade they stand in: how long it is for its width. */
  apart: number;
  long: number;
  /** Each foot's way from the shade's middle, for the way there to its edge along the same line. */
  out: number;
}

interface Scene {
  taps: readonly number[];
  held?: boolean;
  /** How much the ground falls away ahead of them, a metre (m). */
  falls?: number;
  /** Real ones, who come and strike. */
  real?: boolean;
  frame: (typeof BODY_FRAMES)[number];
}

async function play({ taps, held, real, falls = 0, frame }: Scene): Promise<Moment[]> {
  const stage = await fightStage({
    ...(real ? { foe: 'enemy.hollowed' } : { health: 400 }),
    fps: FPS,
    weapon: null,
    assist: true,
    foes: real
      ? [
          { ahead: 1.6, right: 0 },
          { ahead: 1.8, right: 1.2 },
        ]
      : [{ ahead: 1.4, right: 0 }],
    appearance: { ...DEFAULT_APPEARANCE, bodyFrame: frame },
  });
  const { input } = stage;
  const moments: Moment[] = [];
  const at = new Vector3();
  const BODY = ['Hips', 'Chest', 'Head', 'HandR'];
  const was = [...BODY, 'FootL'].map(() => new Vector3());
  let sole: Vector3[] = [];
  let blow = 0;
  let last: number | null = null;
  for (let f = real ? -FPS : 0; f < 2 * FPS; f++) {
    // (The first press brings the enemies.)
    if (real && f === -FPS) input.touchAction('jump', true);
    if (real && f === 2 - FPS) input.touchAction('jump', false);
    for (const tap of taps) {
      const since = f - Math.round(tap * FPS);
      if (held) {
        if (since === 0) input.touchReady('attackLight', true);
        if (since === RESTS) {
          input.touchReady('attackLight', false);
          input.touchAction('attackHeavy', true);
        }
        if (since === RESTS + 2) input.touchAction('attackHeavy', false);
      } else {
        if (since === 0) input.touchAction('attackLight', true);
        if (since === 2) input.touchAction('attackLight', false);
      }
    }
    const me = stage.seen().find((s) => s.id === stage.me)?.view;
    // (They look down −z here; the ground keeps falling by the same from wherever they stand.)
    const ground = (_: number, z: number): number =>
      me!.root.position.y - UNDER + (z - me!.root.position.z) * falls;
    if (me) me.groundAt = ground;
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    const foot = root.getObjectByName('FootL')!;
    foot.updateWorldMatrix(true, false);
    if (f === 5) {
      foot.getWorldPosition(at);
      const [x, z] = [-Math.sin(root.rotation.y), -Math.cos(root.rotation.y)];
      sole = [0.14, -0.05].map((far) =>
        foot.worldToLocal(new Vector3(at.x + x * far, ground(0, at.z + z * far), at.z + z * far)),
      );
    }
    const phase = character!.swing?.phase ?? null;
    // (The press that becomes a held blow begins as a light one: still the same.)
    if (phase !== null && (last === null || (last >= 1 && phase < last - 0.3))) blow++;
    last = phase;
    const height = Math.min(
      ...sole.map((s) => {
        foot.localToWorld(at.copy(s));
        return at.y - ground(at.x, at.z);
      }),
    );
    let went = 0;
    let slid = 0;
    for (const [i, name] of [...BODY, 'FootL'].entries()) {
      root.getObjectByName(name)!.getWorldPosition(at);
      const far = at.distanceTo(was[i]!);
      if (i < BODY.length) went = Math.max(went, far);
      else slid = far;
      was[i]!.copy(at);
    }
    const shade: Footprint = { x: 0, z: 0, ground: 0, radius: 0, height: 0 };
    character!.footprint(shade);
    const long = shade.long ?? 1;
    const way = Math.hypot(shade.alongX ?? 0, shade.alongZ ?? 0) || 1;
    const [ax, az] = [(shade.alongX ?? 0) / way, (shade.alongZ ?? 0) / way];
    const wide = shade.radius * CONTACT_SHADOW.spread;
    const feet = ['FootL', 'FootR'].map((n) =>
      root.getObjectByName(n)!.getWorldPosition(at).clone(),
    );
    const out = Math.max(
      ...feet.map((p) => {
        const [x, z] = [p.x - shade.x, p.z - shade.z];
        return Math.hypot((x * ax + z * az) / (wide * long), (x * az - z * ax) / wide);
      }),
    );
    const apart = Math.hypot(feet[0]!.x - feet[1]!.x, feet[0]!.z - feet[1]!.z);
    if (f > 5)
      moments.push({
        ...{ picture: f, blow, phase: phase ?? 4, foot: height, slid, went },
        ...{ apart, long, out },
      });
  }
  stage.dispose();
  return moments;
}

const CHAIN = [0.4, 0.72, 1.05];

describe.each(BODY_FRAMES)('a %s body with bare fists', (frame) => {
  it.each([
    ['the chain', { taps: CHAIN }],
    ['two who strike back', { taps: CHAIN, real: true }],
    ['the held blow', { taps: [0.4], held: true }],
    ['the held blow at two who strike back', { taps: [0.2], held: true, real: true }],
  ] as const)('%s: both feet stand in its shade, however wide', async (_, scene) => {
    const moments = await play({ ...scene, frame });
    // (The widest stance of the four: held, and struck at meanwhile.)
    if ('held' in scene && 'real' in scene)
      expect(Math.max(...moments.map((m) => m.apart))).toBeGreaterThan(0.5);
    for (const [i, m] of moments.entries()) {
      // (0.65 of the way to its edge, the shade is still half as dark as in its middle.) A foot on
      // its way out may be ahead of it for two pictures, not once the fist lands.
      const lit = moments.slice(Math.max(0, i - 2), i + 1).filter((x) => x.out > 0.65).length;
      expect(lit, `picture ${m.picture}: a foot in the light`).toBeLessThan(3);
      if (m.phase >= 0.99 && m.phase < 1.5)
        expect(m.out, `picture ${m.picture}: in the light as the fist lands`).toBeLessThan(0.65);
      if (i > 0)
        expect(
          Math.abs(m.long - moments[i - 1]!.long),
          `picture ${m.picture}: throbs`,
        ).toBeLessThan(0.35);
    }
  });

  it.each([
    ['the chain', { taps: CHAIN }, 3],
    ['the held blow', { taps: [0.4], held: true }, 1],
    ['the chain down a slope', { taps: CHAIN, falls: 0.15 }, 3],
    ['the chain up a slope', { taps: CHAIN, falls: -0.15 }, 3],
  ] as const)('%s: the front foot is down before the fist lands', async (_, scene, blows) => {
    const moments = await play({ ...scene, frame });
    expect(moments.at(-1)!.blow).toBeGreaterThanOrEqual(blows);
    for (let b = 1; b <= blows; b++) {
      const own = moments.filter((m) => m.blow === b && m.phase < 1.5);
      const hit = own.findIndex((m) => m.phase >= 0.99);
      expect(hit, `blow ${b} lands`).toBeGreaterThan(0);
      // From the picture before the fist arrives until it is on its way back.
      for (const m of own.slice(hit - 1))
        expect(m.foot, `picture ${m.picture}, blow ${b}: off the ground (m)`).toBeLessThan(UP);
      // One short low step, if any: no hanging about in the air.
      const up = own.filter((m) => m.foot >= UP);
      expect(up.length, `blow ${b}: pictures in the air`).toBeLessThanOrEqual(4);
    }
    for (const m of moments)
      expect(m.foot, `picture ${m.picture}: how high (m)`).toBeLessThan(0.08);
  });

  // They strike whenever they like: the hit comes before a blow, in it, or as its step begins.
  it.each([0, 0.07, 0.13, 0.2, 0.27, 0.33, 0.4, 0.5])(
    'between two who strike back, begun %f s later: the same',
    async (later) => {
      const taps = [0.2, 0.6, 1].map((t) => t + later);
      const moments = await play({ taps, real: true, frame });
      for (const m of moments.filter((o) => o.phase >= 0.99 && o.phase < 1.5))
        expect(m.foot, `picture ${m.picture}, blow ${m.blow}: (m)`).toBeLessThan(UP);
    },
  );

  it('coiled for the held blow, the body never stands still', async () => {
    const moments = await play({ taps: [0.4], held: true, frame });
    const press = Math.round(0.4 * FPS);
    const loads = moments.filter((m) => m.picture > press + 1 && m.phase < 1 && m.blow <= 1);
    expect(loads.length).toBeGreaterThan(RESTS);
    for (const m of loads)
      expect(m.went, `picture ${m.picture}: hips, chest, head or fist (m)`).toBeGreaterThan(0.003);
  });
});
