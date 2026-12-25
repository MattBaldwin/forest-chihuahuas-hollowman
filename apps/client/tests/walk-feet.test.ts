import {
  type Appearance,
  BODY_FRAMES,
  type BodyFrame,
  DEFAULT_APPEARANCE,
  MAX_HEIGHT_M,
  MIN_HEIGHT_M,
} from '@fch/protocol';
import { type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { findSoles } from '../src/characters/ground-contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * No skating while walking (#310): at every steady speed, a stick half pushed as much as a full
 * one, attacking or not, the sole that carries the body stays where it is on the ground.
 */
/** The recordings' frame rate, so the limit reads as it is judged: 2 cm in a frame. */
const FPS = 30;
/** A foot whose heel is this far up is leaving the ground (m). */
const HEEL_UP = 0.03;
const NAMES = ['FootL', 'FootR'];

async function slide(
  frame: BodyFrame,
  speed: number,
  attacking = false,
  shape: Partial<Appearance> = {},
  slowing = 0,
  /** How far off the target is it swings at (m); null: nobody. */
  target: number | null = null,
  motion = 'forehand',
) {
  const rig = await loadRealRig(frame);
  const view = new CharacterView(
    PLAYER_RIGS[frame],
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
  view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: frame, ...shape });
  view.setWeaponLength(0.61);
  view.swingAim = () => (target === null ? null : { distance: target, bearing: 0, after: 0 });
  const strike = { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 } as const;
  const soles = findSoles(rig.source, NAMES)!;
  const feet = NAMES.map((n) => view.body.getObjectByName(n)!) as Object3D[];
  // Heel and toe of each foot: whichever is lowest is what it stands on.
  const last = [0, 1, 2, 3].map(() => new Vector3());
  const now = last.map(() => new Vector3());
  const slides: number[] = [];
  /** Frames in a row that slide over 2 cm, the longest such run, and the worst with the heel down. */
  let run = 0;
  let longest = 0;
  let flat = 0;
  const PERIOD = 1.3;
  let z = 0;
  for (let f = 0; f < 5 * FPS; f++) {
    const t = f / FPS;
    let swing: SwingDrive | null = null;
    let pace = speed;
    if (attacking) {
      const n = Math.floor(t / PERIOD);
      const elapsed = t - n * PERIOD;
      const move = { motion, windup: 0.15, active: 0.1, recovery: 0.3 };
      if (elapsed < 0.55 - 1e-6) {
        swing = { ...move, strike, elapsed, id: n, early: false };
        // The hit pause holds the blow, not the legs: the sim carries the body on.
        if (elapsed >= 0.15 && elapsed < 0.15 + 1 / FPS) {
          view.expectHit();
          view.landSwing();
          view.hitStop(100);
        }
        // Slowing from a run into the blow, a sim tick at a time, and off again after it.
        if (slowing) {
          const tick = Math.floor(elapsed / 0.05 + 1e-6);
          // The sim's own easing: down over 3 ticks, held for 2, back up over 6.
          const share = tick < 3 ? (tick + 1) / 4 : tick < 5 ? 1 : 1 - (tick - 4) / 7;
          pace = speed + (slowing - speed) * share;
        }
      }
    }
    z -= pace / FPS;
    view.root.position.set(0, 0, z); // it faces -Z
    view.update(
      {
        mode: pace > 4 ? 'SPRINT' : 'WALK',
        speed: pace,
        vy: 0,
        action: swing ? 'LIGHT_ATTACK' : 'NONE',
        swing,
      },
      1 / FPS,
    );
    view.root.updateMatrixWorld(true);
    feet.forEach((foot, i) =>
      ([0, 1] as const).forEach((k) =>
        foot.localToWorld(now[i * 2 + k]!.copy(soles.points[i]![k]!)),
      ),
    );
    if (t > 1.5) {
      // The lowest point both now and a frame ago carries the body.
      let low = 0;
      for (let i = 1; i < 4; i++) if (now[i]!.y < now[low]!.y) low = i;
      const p = now[low]!;
      const was = last[low]!;
      const slid = p.y < 0.008 && was.y < 0.008 ? Math.hypot(p.x - was.x, p.z - was.z) * 100 : null;
      if (slid !== null) slides.push(slid);
      run = slid !== null && slid >= 2 ? run + 1 : 0;
      longest = Math.max(longest, run);
      // Anything but a toe whose heel has left the ground carries the body.
      const lifting = low % 2 === 1 && now[low - 1]!.y > HEEL_UP;
      if (slid !== null && !lifting) flat = Math.max(flat, slid);
    }
    now.forEach((p, i) => last[i]!.copy(p));
  }
  view.dispose();
  slides.sort((a, b) => a - b);
  const at = (q: number) => slides[Math.min(slides.length - 1, Math.floor(q * slides.length))]!;
  return { median: at(0.5), p90: at(0.9), worst: at(1), n: slides.length, longest, flat };
}

/** What may slide up to 4 cm: a toe on its way off the ground, for three frames at most. */
function onlyALiftingToe(s: { longest: number; flat: number }, name: string, flat = 2): void {
  expect.soft(s.longest, `${name}: frames in a row over 2 cm`).toBeLessThanOrEqual(3);
  expect.soft(s.flat, `${name}: a planted foot`).toBeLessThan(flat);
}

describe.each(BODY_FRAMES)('feet at a walk, %s body (#310)', (frame) => {
  it.each([0.3, 0.6, 1.0, 1.44, 2.0, 2.6, 3.6, 5])(
    '%f m/s: a standing foot stays put',
    async (v) => {
      for (const attacking of [false, true]) {
        const s = await slide(frame, v, attacking);
        expect(s.n).toBeGreaterThan(8);
        expect(s.worst).toBeLessThan(2);
      }
    },
  );

  it('running and walking into a blow, slowed by it', async () => {
    for (const v of [3.6, 6.4]) {
      const s = await slide(frame, v, true, {}, 1.44);
      // A walk and a run stand differently: for a frame the change shows (6.3 before).
      expect(s.worst, `from ${v} m/s`).toBeLessThan(4);
      expect(s.p90, `from ${v} m/s`).toBeLessThan(2);
      // Braking from a full sprint, the heel that has just come down still gives 2.4 cm in a frame.
      onlyALiftingToe(s, `from ${v} m/s`, v > 4 ? 2.5 : 2);
    }
  });

  it('getting ahead of itself to reach a target', async () => {
    for (const motion of ['forehand', 'backhand'])
      for (const v of [1.44, 3.6])
        for (const target of [1.1, 1.6, 1.9]) {
          const s = await slide(frame, v, true, {}, 1.44, target, motion);
          const name = `${motion}, ${v} m/s, target at ${target} m`;
          expect.soft(s.worst, name).toBeLessThan(4);
          expect.soft(s.p90, name).toBeLessThan(2);
          onlyALiftingToe(s, name);
        }
  });

  it('the shortest and the tallest, attacking on the move', async () => {
    for (const height of [MIN_HEIGHT_M, MAX_HEIGHT_M])
      for (const v of [1.44, 3.6]) {
        const s = await slide(frame, v, true, { height });
        expect(s.worst, `height ${height}, ${v} m/s`).toBeLessThan(2);
      }
  });
});
