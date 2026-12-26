import { BODY_FRAMES } from '@fch/protocol';
import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* Pressed against somebody, a resting stick does not stand in them (#310). */

/** A drawn body's hips are about this deep (m). */
const BODY = 0.17;
const YAW = 0.9;

describe.each(BODY_FRAMES)('a resting stick, %s body', (frame) => {
  async function stand(distance: number | null, speed = 0, bearing = 0, until?: number) {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    view.setWeaponLength(0.61);
    const holder = new Group();
    holder.rotation.y = YAW;
    holder.add(view.root);
    const way = new Vector3(-Math.sin(YAW + bearing), 0, -Math.cos(YAW + bearing));
    const foe = way.clone().multiplyScalar(distance ?? 9);
    view.bodiesNear = () => [foe];
    const p = new Vector3();
    let gap = Number.POSITIVE_INFINITY;
    let low = Number.POSITIVE_INFINITY;
    let most = 0;
    const last = new Vector3();
    for (let i = 0; i < 90; i++) {
      view.update({ mode: speed ? 'WALK' : 'IDLE', speed, vy: 0 }, 1 / 60);
      // Walking up to it, as far as `until` from it.
      if (until !== undefined)
        holder.position.copy(way).multiplyScalar(Math.min(9 - until, 6.5 + (i * speed) / 60));
      holder.updateMatrixWorld(true);
      view.weaponAt(1, p);
      if (i > 1) most = Math.max(most, p.distanceTo(last));
      last.copy(p);
      if (i < 30) continue;
      for (let k = 0; k <= 10; k++) {
        view.weaponAt(k / 10, p);
        gap = Math.min(gap, Math.hypot(p.x - foe.x, p.z - foe.z) - BODY);
        low = Math.min(low, p.y);
      }
    }
    view.dispose();
    return { gap, low, most, tip: last };
  }

  it.each([
    [0.72, 0],
    [0.85, 0],
    [0.72, 1.4],
    [1, 1.4],
  ])('stays out of a body %s m away, at %s m/s, and off the ground', async (distance, speed) => {
    const { gap, low } = await stand(distance, speed);
    expect(gap, 'to the body (m)').toBeGreaterThan(0);
    expect(low, 'above the ground (m)').toBeGreaterThan(0.02);
  });

  it.each([1.4, 3.6, 5.6])('is down in time when it comes in at %s m/s', async (speed) => {
    const { gap, most } = await stand(null, speed, 0, 0.72);
    expect(gap).toBeGreaterThan(0);
    // A runner's arm may hold it straight up as it starts down: quick, but never flipped over
    // (0.35 m is 33 degrees; a flip is over 0.6).
    expect(most, 'the tip in one frame (m)').toBeLessThan(0.35);
  });

  it('comes down smoothly, and only for someone ahead', async () => {
    const { most, tip } = await stand(0.8);
    expect(most, 'the tip in one frame (m)').toBeLessThan(0.17);
    const alone = (await stand(null)).tip;
    expect(tip.distanceTo(alone)).toBeGreaterThan(0.3);
    expect((await stand(0.8, 0, Math.PI)).tip.distanceTo(alone)).toBeLessThan(0.01);
  });
});
