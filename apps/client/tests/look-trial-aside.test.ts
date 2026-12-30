import { readFileSync } from 'node:fs';
import { type Bone, MeshBasicMaterial, Object3D, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { aimBone, setWorldRotation, solveTwoBone } from '../src/characters/ik';
import { Aside } from '../src/scenes/look-trial/aside';
import { readBody } from '../src/scenes/look-trial/body';
import { Carry } from '../src/scenes/look-trial/carry';
import { type BodyMesh, looseEnds, skinOn } from '../src/scenes/look-trial/player';
import { clearOfTrunk } from './fixtures/clear-of-trunk';
import { loadRealRig } from './fixtures/real-rig';

/**
 * The player at rest, with a flashlight in the left hand as a weapon in the right puts it there, and
 * that fist carried to a place as a blow would: how far the lamp is then clear of the trunk.
 */
async function carried(places: readonly Vector3[], aside: boolean): Promise<number[]> {
  const source = clone((await loadRealRig('FEMININE')).source);
  source.updateMatrixWorld(true);
  looseEnds(source);
  const bin = readFileSync(new URL('../src/scenes/look-trial/body.bin', import.meta.url));
  const body = readBody(new Uint8Array(bin).buffer);
  const mesh: BodyMesh = skinOn(source, body, new MeshBasicMaterial());
  source.add(mesh);
  const bone = (name: string) => source.getObjectByName(name) as Bone;
  const [upper, fore, hand] = [bone('UpperArmL'), bone('LowerArmL'), bone('HandL')];
  const lamp = new Object3D();
  lamp.name = 'flashlight';
  hand.add(lamp);
  if (aside)
    hand.add(
      new Aside(
        {
          hips: bone('Hips'),
          shoulders: [upper, bone('UpperArmR')],
          upper,
          fore,
          hand,
        },
        new Carry({ upper, fore, hand }, 'L'),
      ),
    );
  const at = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);
  lamp.scale.setScalar(1 / new Vector3().setFromMatrixScale(hand.matrixWorld).x);
  // Held by the middle of the barrel, pointing to the right and up, as a drawn-back blow has it.
  const points = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    new Vector3(-0.8, 0.55, 0.1).normalize(),
  );
  return places.map((place) => {
    const [shoulder, elbow, wrist] = [at(upper), at(fore), at(hand)];
    const [elbowTo, wristTo] = [new Vector3(), new Vector3()];
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      place,
      new Vector3(0.8, -0.6, 0).normalize(),
      elbowTo,
      wristTo,
    );
    aimBone(upper, shoulder, elbow, elbowTo);
    upper.updateMatrixWorld(true);
    aimBone(fore, at(fore), at(hand), wristTo);
    hand.updateWorldMatrix(true, false);
    setWorldRotation(lamp, points);
    const grip = new Vector3(0, 0.07, 0).applyQuaternion(points).negate().add(at(hand));
    lamp.position.copy(hand.worldToLocal(grip));
    fore.updateMatrixWorld(true);
    return clearOfTrunk(mesh, lamp);
  });
}

describe('the flashlight in the left hand (#326)', () => {
  const places = [1.02, 1.12, 1.22, 1.32].flatMap((up) =>
    [0.02, 0.1, 0.18].flatMap((left) =>
      [0.12, 0.18, 0.26].map((ahead) => new Vector3(left, up, ahead)),
    ),
  );

  it('stays out of the chest wherever a blow carries the fist', async () => {
    // (It would go in: that is what this is for.)
    expect((await carried(places, false)).filter((v) => v < 0).length).toBeGreaterThan(9);
    expect(Math.min(...(await carried(places, true)))).toBeGreaterThan(0);
  });

  it('leaves the arm alone where the lamp is clear already', async () => {
    const clear = [new Vector3(0.3, 1.15, 0.42), new Vector3(0.45, 1.0, 0.15)];
    expect(await carried(clear, true)).toEqual(await carried(clear, false));
  });
});
