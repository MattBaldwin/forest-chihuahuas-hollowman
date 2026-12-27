import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { PlayerView } from '../src/characters/player-view';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The first swing at somebody small and off to a side (#310). As the sim starts it the body turns to
 * them, and the blow lands sooner than it looked. In the reviewed fight the drawn swing stood still
 * at a fifth of its way and then went from upright to a deep lunge in one frame.
 */
const FRAME = 1 / 30;
const WINDUP = 0.1;
/** The furthest the head goes in one frame (m; it was 0.35 to 0.39), and the swing's phase until its arm is back. */
const HEAD = 0.29;
const PHASE = 0.17;
/** Which way the body faces, frame by frame, from the one the sim starts it in. */
const TURNS = [-0.22, -0.77, -0.81];

it.each([1, 2, 3, 4])('goes evenly into the blow, %i frames after the tap', async (wait) => {
  const view = new PlayerView({
    MASCULINE: await loadRealRig('MASCULINE'),
    FEMININE: await loadRealRig('FEMININE'),
  });
  view.setAppearance(DEFAULT_APPEARANCE);
  view.character!.setWeaponLength(0.61);
  view.groundAt = () => 0;
  let after = 0.05;
  view.swingAim = () => ({
    distance: 1.35,
    bearing: -0.8 - view.root.rotation.y,
    after,
    height: 0.45,
    radius: 0.25,
  });
  const still = { mode: 'IDLE', speed: 0, vy: 0 } as const;
  for (let i = 0; i < 60; i++) view.update({ ...still, action: 'NONE' }, FRAME);
  const head = view.character!.body.getObjectByName('Head')!;
  const last = head.getWorldPosition(new Vector3());
  const now = new Vector3();
  let phase = 0;
  for (let i = 0; i < wait + 3; i++) {
    const k = i - wait;
    if (k >= 0) view.root.rotation.y = TURNS[k]!;
    if (k >= 1) after = 0;
    const swing: SwingDrive = {
      motion: 'forehand',
      windup: WINDUP,
      active: 0.1,
      recovery: 0.3,
      elapsed: Math.max(0, 0.009 + k * FRAME),
      id: 1,
      early: k < 0,
      strike: { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 },
    };
    view.update({ ...still, action: k < 1 ? 'NONE' : 'LIGHT_ATTACK', swing }, FRAME);
    view.root.updateMatrixWorld(true);
    head.getWorldPosition(now);
    expect(now.distanceTo(last), `head, frame ${i}`).toBeLessThan(HEAD);
    last.copy(now);
    const at = view.character!.swing!.phase;
    if (phase < 0.45) expect(at - phase, `phase, frame ${i}`).toBeLessThan(PHASE);
    phase = at;
  }
  view.dispose();
});
