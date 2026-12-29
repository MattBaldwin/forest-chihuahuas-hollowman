import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { PropertyBinding, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * How the player stands in a fight with bare fists (#310). They dropped 11 cm into a squat in two
 * pictures before every blow, and 26 for the uppercut; the back turned on the enemy after a hook; and
 * backing off they sat down on the ground for a blow from below that met nobody.
 */

const FPS = 30;
const DEG = 180 / Math.PI;
const HAND = PropertyBinding.sanitizeNodeName('Hand.R');

interface Scene {
  ahead: number;
  taps: readonly number[];
  heavy?: boolean;
  /** Real ones, who come at them; and the player walks this way from 0.3 s on (rad from ahead). */
  way?: number;
  frame?: (typeof BODY_FRAMES)[number];
}

interface Moment {
  picture: number;
  motion: string | null;
  phase: number;
  /** The hips above the ground, less what they are standing at ease (m). */
  hips: number;
  /** The striking hand above the hips (m). */
  hand: number;
  /** How far the chest is turned off the enemy (degrees). */
  off: number;
}

async function play({ ahead, taps, heavy, way, frame = 'MASCULINE' }: Scene): Promise<Moment[]> {
  const real = way !== undefined;
  const stage = await fightStage({
    ...(real ? { foe: 'enemy.hollowed' } : { health: 50 }),
    fps: FPS,
    weapon: null,
    assist: true,
    foes: [{ ahead, right: 0 }],
    appearance: { ...DEFAULT_APPEARANCE, bodyFrame: frame },
  });
  const button = heavy ? 'attackHeavy' : 'attackLight';
  const moments: Moment[] = [];
  const spot = new Vector3();
  const turn = new Quaternion();
  const ease = new Quaternion();
  let stood = NaN;
  for (let f = real ? -FPS : 0; f < 2.3 * FPS; f++) {
    // (The first press brings the enemy.)
    if (real && f === -FPS) stage.input.touchAction('jump', true);
    if (real && f === 2 - FPS) stage.input.touchAction('jump', false);
    for (const t of taps) {
      if (Math.round(t * FPS) === f) stage.input.touchAction(button, true);
      if (Math.round(t * FPS) + 2 === f) stage.input.touchAction(button, false);
    }
    const walks = real && f >= 0.3 * FPS;
    stage.input.setTouchMove(walks ? Math.sin(way) : 0, walks ? Math.cos(way) : 0, false);
    stage.step();
    const seen = stage.seen();
    const { root, character } = seen.find((s) => s.id === stage.me)!.view;
    const them = seen.find((s) => s.id !== stage.me);
    const hips = root.getObjectByName('Hips')!.getWorldPosition(spot).y - root.position.y;
    const hand = root.getObjectByName(HAND)!.getWorldPosition(spot).y - root.position.y - hips;
    root.getObjectByName('Chest')!.getWorldQuaternion(turn);
    if (Number.isNaN(stood)) {
      if (f < 5) continue;
      stood = hips;
      ease.copy(root.getWorldQuaternion(new Quaternion())).invert().multiply(turn).invert();
    }
    spot.set(0, 0, -1).applyQuaternion(turn.multiply(ease));
    const at = them ? them.view.root.position : root.position;
    const round = Math.atan2(-spot.x, -spot.z);
    const off = round - Math.atan2(root.position.x - at.x, root.position.z - at.z);
    const { swing } = character!;
    moments.push({
      picture: f,
      motion: swing?.motion ?? null,
      phase: swing?.phase ?? 9,
      hips: hips - stood,
      hand,
      off: Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) * DEG,
    });
  }
  stage.dispose();
  return moments;
}

/** From the first blow until the last has gone through. */
const fight = (all: Moment[]) => {
  const blows = all.flatMap((m, i) => (m.motion !== null && m.phase < 2.5 ? [i] : []));
  return all.slice(blows[0]! + 1, blows.at(-1)! + 1);
};
const range = (all: Moment[]) =>
  Math.max(...all.map((m) => m.hips)) - Math.min(...all.map((m) => m.hips));
const drop = (all: Moment[]) => Math.max(...all.slice(1).map((m, i) => all[i]!.hips - m.hips));

const CHAIN = { ahead: 1.2, taps: [0.5, 0.8, 1.1, 1.5] };
const HEAVY = { ahead: 1.2, taps: [0.5], heavy: true };

describe('the stance of bare fists', () => {
  it.each(BODY_FRAMES)('keeps the hips all but level through a chain, %s', async (frame) => {
    const all = fight(await play({ ...CHAIN, frame }));
    expect(new Set(all.map((m) => m.motion)).size, 'three different blows').toBeGreaterThan(2);
    expect(range(all)).toBeLessThan(0.09);
    expect(drop(all)).toBeLessThan(0.03);
  });

  it.each(BODY_FRAMES)('does not drop into a heavy blow at once, %s', async (frame) => {
    const all = fight(await play({ ...HEAVY, frame }));
    expect(range(all)).toBeLessThan(0.12);
    expect(drop(all)).toBeLessThan(0.03);
  });

  it.each([
    ['a chain', CHAIN],
    ['a heavy blow', HEAVY],
    ['walking into them', { ahead: 2.6, taps: [0.8, 1.2], way: 0 }],
    ['walking past them', { ahead: 1.7, taps: [0.65, 1, 1.4], way: 0.5 }],
  ] as [string, Scene][])('faces them as it lands and after it: %s', async (_, scene) => {
    const all = (await play(scene)).filter((m) => m.motion && m.phase >= 1 && m.phase < 2.2);
    expect(all.length).toBeGreaterThan(5);
    for (const m of all)
      expect(m.off, `${m.motion} ${m.phase.toFixed(1)}, picture ${m.picture}`).toBeLessThan(60);
  });

  it('stays up on its legs making off, whichever blow it is', async () => {
    const all = fight(await play({ ahead: 1.5, taps: [0.5, 0.85, 1.25], way: Math.PI }));
    expect(all.some((m) => m.motion === 'uppercut')).toBe(true);
    expect(Math.min(...all.map((m) => m.hips))).toBeGreaterThan(-0.06);
    // A jab: neither from below nor up over the head, as the uppercut of a chain is.
    const hands = (of: Moment[]) => of.map((m) => m.hand);
    const chain = fight(await play(CHAIN));
    expect(Math.max(...hands(all))).toBeLessThan(0.65);
    expect(Math.min(...hands(all.slice(6)))).toBeGreaterThan(0.35);
    expect(Math.max(...hands(chain))).toBeGreaterThan(0.85);
  });
});
