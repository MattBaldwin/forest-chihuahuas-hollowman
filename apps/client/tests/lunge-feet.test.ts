import { BODY_FRAMES, type BodyFrame, DEFAULT_APPEARANCE } from '@fch/protocol';
import { type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { findSoles } from '../src/characters/ground-contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The finisher steps in as a lunge (#310): the sim carries the body `metres` over the wind-up, and
 * the back foot stays where it stood while the front one goes ahead. No walk cycle, no foot swap.
 */
const FPS = 30;
const NAMES = ['FootL', 'FootR'];
const MOVE = { active: 0.1, recovery: 0.35 };
const BLOWS = [
  { motion: 'backhand', windup: 0.15, at: 0 },
  { motion: 'overhead', windup: 0.25, at: 0.35 },
];

async function lunge(frame: BodyFrame, metres: number) {
  const rig = await loadRealRig(frame);
  const view = new CharacterView(
    PLAYER_RIGS[frame],
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
  view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: frame });
  view.setWeaponLength(0.61);
  view.swingAim = () => ({ distance: 1.6, bearing: 0, after: 0 });
  const soles = findSoles(rig.source, NAMES)!;
  const feet = NAMES.map((n) => view.body.getObjectByName(n)!) as Object3D[];
  const frames: { phase: number; body: number; toes: Vector3[]; heels: Vector3[]; hips: number }[] =
    [];
  let z = 0;
  for (let f = 0; f < 1.6 * FPS; f++) {
    const t = f / FPS;
    let swing: SwingDrive | null = null;
    let speed = 0;
    BLOWS.forEach(({ motion, windup, at }, id) => {
      const elapsed = t - at;
      if (elapsed < 0 || elapsed >= windup + MOVE.active + MOVE.recovery) return;
      swing = { motion, windup, ...MOVE, elapsed, id, early: false };
      speed = id === 1 && elapsed > 0 && elapsed <= windup + 1e-6 ? metres / windup : 0;
      // The word that it hits comes as it begins, in the game: here with no delay at all.
      if (elapsed < 1 / FPS) {
        view.confirmSwing();
        view.expectHit();
      }
      if (elapsed >= windup && elapsed < windup + 1 / FPS) view.landSwing();
    });
    z -= speed / FPS;
    view.root.position.set(0, 0, z); // it faces -Z
    view.update(
      { mode: 'WALK', speed, vy: 0, action: swing ? 'LIGHT_ATTACK' : 'NONE', swing },
      1 / FPS,
    );
    view.root.updateMatrixWorld(true);
    const end = (k: 0 | 1) =>
      feet.map((foot, i) => foot.localToWorld(soles.points[i]![k]!.clone()));
    const state = view.swing;
    frames.push({
      phase: state?.motion === 'overhead' ? state.phase : -1,
      body: z,
      heels: end(0),
      toes: end(1),
      hips: view.body.getObjectByName('Hips')!.getWorldPosition(new Vector3()).y,
    });
  }
  view.dispose();
  return frames;
}

describe.each(BODY_FRAMES)('a finisher that steps in, %s body (#310)', (frame) => {
  it.each([0, 0.3, 0.6, 1])('%f m: the feet never change places', async (metres) => {
    const all = await lunge(frame, metres);
    const blow = all.filter((f) => f.phase > 0.2 && f.phase < 2.4);
    expect(blow.length).toBeGreaterThan(10);
    blow.forEach((f, i) => {
      const at = `phase ${f.phase.toFixed(2)}`;
      // It faces -Z: ahead is less.
      expect.soft(f.toes[1]!.z, `${at}: right toe ahead of the left`).toBeLessThan(f.toes[0]!.z);
      expect.soft(f.hips, `${at}: hips (m)`).toBeGreaterThan(0.44);
      expect
        .soft(Math.min(f.toes[0]!.y, f.heels[0]!.y), `${at}: back foot off the ground (m)`)
        .toBeLessThan(0.025);
      if (i === 0) return;
      // A foot that turns on its heel or its ball stands: it slides when both its ends go.
      const slides = (foot: 0 | 1) =>
        Math.min(
          ...(['toes', 'heels'] as const).map((k) =>
            Math.abs(f[k][foot]!.z - blow[i - 1]![k][foot]!.z),
          ),
        );
      const back = slides(0);
      // As far as a leg reaches it stands; past that it is dragged after the body.
      if (metres <= 0.3) expect.soft(back, `${at}: back foot slides (m)`).toBeLessThan(0.02);
      if (f.phase < 0.9) return;
      const front = slides(1);
      expect.soft(front, `${at}: front foot slides (m)`).toBeLessThan(0.02);
      expect.soft(f.heels[1]!.y, `${at}: front heel (m)`).toBeLessThan(0.02);
    });
    // A stance that opens with the way it came, and is a stance: the feet are never in the splits.
    // (Recorded again for a shorter stride, #372: it was `min(0.7, 0.35 + metres)`, with no end to it.)
    const wide = blow.at(-1)!;
    expect(wide.toes[0]!.z - wide.toes[1]!.z).toBeGreaterThan(Math.min(0.45, 0.15 + metres));
    expect(wide.toes[0]!.z - wide.toes[1]!.z).toBeLessThan(0.75);
  });
});
