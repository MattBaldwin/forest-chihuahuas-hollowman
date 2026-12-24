/**
 * The player bodies' proportions (#257, ADR 0059): both rigs, as the client loads them, stay
 * within tolerance of adult anthropometric ratios. Lengths are fractions of the standing height,
 * sole to crown without hair, in the bind pose at the rig's scale.
 */
import { type Object3D, PropertyBinding, type SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/** [target, tolerance] per measure. Sources and reasoning: ADR 0059. */
const RATIOS: Record<BodyFrame, Record<string, readonly [number, number]>> = {
  MASCULINE: {
    hipHeight: [0.52, 0.01],
    kneeHeight: [0.285, 0.01],
    shoulderHeight: [0.81, 0.015],
    torso: [0.29, 0.015],
    upperArm: [0.172, 0.01],
    forearm: [0.148, 0.01],
    shoulderWidth: [0.206, 0.01],
    headHeight: [0.135, 0.01],
  },
  FEMININE: {
    hipHeight: [0.515, 0.01],
    kneeHeight: [0.285, 0.01],
    shoulderHeight: [0.802, 0.01],
    torso: [0.286, 0.01],
    upperArm: [0.171, 0.01],
    forearm: [0.147, 0.01],
    shoulderWidth: [0.175, 0.01],
    headHeight: [0.13, 0.01],
  },
};

const findBone = (root: Object3D, name: string) =>
  root.getObjectByName(PropertyBinding.sanitizeNodeName(name));

async function measure(frame: BodyFrame): Promise<Record<string, number>> {
  const { source } = await loadRealRig(frame);
  source.updateMatrixWorld(true);
  const { scale } = PLAYER_RIGS[frame];
  const at = (name: string) =>
    findBone(source, name)!.getWorldPosition(new Vector3()).multiplyScalar(scale);
  let sole = Infinity;
  let crown = -Infinity;
  let chin = Infinity;
  const nose = at('Head').z + 0.1;
  source.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.skeleton.update();
    const isHead = mesh.parent?.name.endsWith('_Head');
    const v = new Vector3();
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).multiplyScalar(scale);
      sole = Math.min(sole, v.y);
      crown = Math.max(crown, v.y);
      // The chin: the lowest of the head's skin well in front of the neck.
      if (isHead && v.z > nose) chin = Math.min(chin, v.y);
    }
  });
  const H = crown - sole;
  const between = (a: string, b: string) => at(a).distanceTo(at(b)) / H;
  const height = (name: string) => (at(name).y - sole) / H;
  return {
    hipHeight: height('UpperLeg.L'),
    kneeHeight: height('LowerLeg.L'),
    shoulderHeight: height('UpperArm.L'),
    torso: height('UpperArm.L') - height('UpperLeg.L'),
    upperArm: between('UpperArm.L', 'LowerArm.L'),
    forearm: between('LowerArm.L', 'Hand.L'),
    shoulderWidth: between('UpperArm.L', 'UpperArm.R'),
    hipWidth: between('UpperLeg.L', 'UpperLeg.R'),
    headHeight: (crown - chin) / H,
  };
}

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it('keeps adult proportions', async () => {
    const m = await measure(frame);
    for (const [name, [target, tolerance]] of Object.entries(RATIOS[frame])) {
      expect(
        Math.abs(m[name]! - target),
        `${name} ${m[name]!.toFixed(3)} vs ${target}`,
      ).toBeLessThan(tolerance);
    }
    // A real forearm is shorter than its upper arm.
    expect(m.forearm! / m.upperArm!).toBeGreaterThan(0.8);
    expect(m.forearm! / m.upperArm!).toBeLessThan(0.95);
  });
});

it('gives the masculine body the broader shoulders for its hips', async () => {
  const [m, f] = await Promise.all([measure('MASCULINE'), measure('FEMININE')]);
  expect(m.shoulderWidth! / m.hipWidth!).toBeGreaterThan((f.shoulderWidth! / f.hipWidth!) * 1.02);
});
