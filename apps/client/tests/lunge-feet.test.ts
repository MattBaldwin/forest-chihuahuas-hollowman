import { BODY_FRAMES, type BodyFrame, DEFAULT_APPEARANCE } from '@fch/protocol';
import { type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { findSoles } from '../src/characters/ground-contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The finisher steps in as a lunge (#310): the sim carries the body `metres` over the wind-up, the
 * left foot comes through, once, and the right one stands meanwhile. No walk cycle: whichever foot is
 * on the ground stays where it is, and both are down, flat and still before the blow lands.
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
  it.each([0, 0.3, 0.6, 1])('%f m: one step through, over a foot that stands', async (metres) => {
    const all = await lunge(frame, metres);
    const blow = all.filter((f) => f.phase > 0.2 && f.phase < 2.4);
    expect(blow.length).toBeGreaterThan(10);
    let changes = 0;
    // How far the middle of the left sole is ahead of the right one's (m). It faces -Z: ahead is less.
    const middle = (f: (typeof blow)[number], foot: 0 | 1) =>
      (f.toes[foot]!.z + f.heels[foot]!.z) / 2;
    const ahead = (f: (typeof blow)[number]) => middle(f, 1) - middle(f, 0);
    blow.forEach((f, i) => {
      const at = `phase ${f.phase.toFixed(2)}`;
      expect.soft(f.hips, `${at}: hips (m)`).toBeGreaterThan(0.44);
      if (i === 0) return;
      const was = blow[i - 1]!;
      // A foot that turns stands: some place on its sole, from heel to toe, stays where it is.
      const slides = (foot: 0 | 1) => {
        let least = Infinity;
        for (let u = 0; u <= 1; u += 0.1) {
          const now = f.heels[foot]!.clone().lerp(f.toes[foot]!, u);
          const then = was.heels[foot]!.clone().lerp(was.toes[foot]!, u);
          least = Math.min(least, Math.hypot(now.x - then.x, now.z - then.z));
        }
        return least;
      };
      const low = (foot: 0 | 1) => Math.min(f.toes[foot]!.y, f.heels[foot]!.y);
      const leftLeads = (g: typeof f) => ahead(g) > 0;
      if (leftLeads(f) !== leftLeads(was)) changes++;
      const stands = ([0, 1] as const).some((foot) => low(foot) < 0.025 && slides(foot) < 0.02);
      expect.soft(stands, `${at}: one foot is on the ground and stays there`).toBe(true);
      if (f.phase < 0.9 || f.phase > 2) return;
      expect.soft(leftLeads(f), `${at}: the left foot is through`).toBe(true);
      expect.soft(slides(0), `${at}: front foot slides (m)`).toBeLessThan(0.02);
      // As far as a leg reaches it stands; past that it is dragged after the body.
      if (metres <= 0.6) expect.soft(slides(1), `${at}: back foot slides (m)`).toBeLessThan(0.02);
      expect.soft(f.heels[0]!.y, `${at}: front heel (m)`).toBeLessThan(0.02);
      expect.soft(low(1), `${at}: back foot off the ground (m)`).toBeLessThan(0.025);
    });
    expect(changes, 'the feet change places').toBe(1);
    // A stance, wider with the way it came, and never the splits. (With no way to go the leg only
    // just reaches past the other foot, which is far out in front from the blow before.)
    const wide = blow.find((f) => f.phase >= 1)!;
    expect(ahead(wide)).toBeGreaterThan(0.05 + metres * 0.45);
    expect(ahead(wide)).toBeLessThan(0.85);
  });
});
