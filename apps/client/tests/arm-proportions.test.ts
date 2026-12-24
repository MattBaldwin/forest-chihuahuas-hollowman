/**
 * The player bodies' arms (#40, for #211): the forearm is shorter than the upper arm, as a real
 * arm's is (about 0.85 to 0.9 of it), and rebalancing it kept shoulder-to-wrist reach.
 */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { findBone } from '../src/characters/proportions';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/** Shoulder to wrist (m) before the rebalance, per body. */
const REACH = { MASCULINE: 0.451, FEMININE: 0.519 } as const;

describe.each(BODY_FRAMES)('%s arms', (frame) => {
  it.each(['L', 'R'])('side %s: forearm 0.85–0.9 of the upper arm, reach kept', async (side) => {
    const rig = await loadRealRig(frame);
    rig.source.updateMatrixWorld(true);
    const scale = PLAYER_RIGS[frame].scale;
    const at = (bone: string) =>
      findBone(rig.source, `${bone}.${side}`)!
        .getWorldPosition(new Vector3())
        .multiplyScalar(scale);
    const upper = at('UpperArm').distanceTo(at('LowerArm'));
    const fore = at('LowerArm').distanceTo(at('Hand'));
    expect(fore / upper).toBeGreaterThanOrEqual(0.85);
    expect(fore / upper).toBeLessThanOrEqual(0.9);
    expect(Math.abs(upper + fore - REACH[frame])).toBeLessThan(0.01);
  });
});
