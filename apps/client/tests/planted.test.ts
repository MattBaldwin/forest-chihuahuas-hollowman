/**
 * Which drawn frames have a foot planted (#253), on the real player bodies. A jog and a run have
 * a flight phase (ADR 0053): one frame can show both feet well off the ground. The e2e probe
 * (`figures-grounded.spec.ts`) skips those frames and holds every other one to its 8 cm limit,
 * so a frame the view calls planted must have a sole on the ground, and a figure that does not
 * reach the ground must still read as hovering in them.
 */
import { BODY_FRAMES } from '@fch/protocol';
import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { GAITS } from '../src/characters/gait';
import { GROUND_REACH } from '../src/characters/ground-contact';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/** The e2e spec's limit for a grounded figure (#198). */
const LIMIT = 0.08;
/** A planted sole this close to the ground is on it. */
const ON_GROUND = 0.03;

const GAIT_INPUTS: Record<string, LocomotionInput> = {
  run: { mode: 'SPRINT', speed: GAITS.run.speed, vy: 0 },
  jog: { mode: 'WALK', speed: GAITS.jog.speed, vy: 0 },
  walk: { mode: 'WALK', speed: GAITS.walk.speed, vy: 0 },
  sneak: { mode: 'CROUCH', speed: GAITS.sneak.speed, vy: 0 },
};

interface Frame {
  clearance: number;
  planted: boolean;
  mode: string | null;
}

/** Drive `view` forward at `fps` for `seconds`, returning every frame after the first `warm` s. */
function drive(
  view: CharacterView,
  input: LocomotionInput,
  fps: number,
  seconds: number,
  warm = 2,
): Frame[] {
  const parent = new Group();
  parent.add(view.root);
  const dt = 1 / fps;
  const frames: Frame[] = [];
  for (let f = 0; f < Math.round((warm + seconds) * fps); f++) {
    view.root.position.z -= input.speed * dt;
    view.update(input, dt);
    parent.updateMatrixWorld(true);
    if (f >= warm * fps)
      frames.push({ clearance: view.groundClearance(), planted: view.planted, mode: view.mode });
  }
  view.root.removeFromParent();
  return frames;
}

describe.each(BODY_FRAMES)('%s planted frames', (frame) => {
  it.each(Object.keys(GAIT_INPUTS))('%s: a planted frame stands on the ground', async (gait) => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    const input = GAIT_INPUTS[gait]!;
    const frames = drive(view, input, 120, 3);
    const planted = frames.filter((f) => f.planted);
    // Most of a stride is planted or close to it: the check is not vacuous.
    expect(planted.length).toBeGreaterThan(frames.length / 3);
    for (const f of planted) expect(Math.abs(f.clearance)).toBeLessThan(ON_GROUND);
    expect(frames.every((f) => f.mode === input.mode)).toBe(true);
    view.dispose();
  });

  it('a run in flight is off the ground by more than the limit, and not planted', async () => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    const frames = drive(view, GAIT_INPUTS.run!, 120, 3);
    const high = frames.filter((f) => f.clearance > LIMIT);
    // Why #253 failed: these frames are real, and drawn on purpose.
    expect(high.length).toBeGreaterThan(0);
    for (const f of high) expect(f.planted).toBe(false);
    view.dispose();
  });

  // Headless WebGL draws about 4–5 frames a second: a run then lands on a few phases only.
  it.each([5, 4, 3.2])('at %d fps, no planted run frame is off the ground', async (fps) => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    for (const f of drive(view, GAIT_INPUTS.run!, fps, 20).filter((f) => f.planted))
      expect(Math.abs(f.clearance)).toBeLessThan(ON_GROUND);
    view.dispose();
  });

  it('a runner who cannot reach the ground hovers in its planted frames', async () => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    // Ground under its middle, and under its feet further down than the contact may move the body: it
    // runs on air. (Were it down there under the middle too, the body would stand on something, #483.)
    view.groundAt = (x, z) =>
      Math.hypot(x, z - view.root.position.z) < 0.02 ? 0 : -(GROUND_REACH.down + 0.2);
    const planted = drive(view, GAIT_INPUTS.run!, 120, 2).filter((f) => f.planted);
    expect(planted.length).toBeGreaterThan(0);
    for (const f of planted) expect(f.clearance).toBeGreaterThan(LIMIT);
    view.dispose();
  });

  it('poses without a gait cycle are planted in every frame', async () => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    for (const input of [
      { mode: 'IDLE', speed: 0, vy: 0 },
      { mode: 'CROUCH', speed: 0, vy: 0 },
    ] satisfies LocomotionInput[]) {
      const frames = drive(view, input, 30, 1);
      expect(frames.every((f) => f.planted && f.mode === input.mode)).toBe(true);
    }
    view.dispose();
  });
});
