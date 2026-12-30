import { readFileSync } from 'node:fs';
import { MeshBasicMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { readBody } from '../src/scenes/look-trial/body';
import { PlacedBody } from '../src/scenes/look-trial/one-joint';

describe('figures that stand where they were put (#326)', () => {
  it.each(['hollowed-standing', 'hollowed-sitting', 'guardian'])(
    '%s: drawn as if with joints, every point stays where the sculpt has it',
    (name) => {
      const file = readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url));
      const { geometry } = readBody(new Uint8Array(file).buffer);
      const body = new PlacedBody(geometry, new MeshBasicMaterial());
      body.position.set(3, 1, -7);
      body.scale.set(-1.1, 1.1, 1.1);
      body.updateMatrixWorld(true);
      const position = geometry.getAttribute('position');
      const [is, was] = [new Vector3(), new Vector3()];
      let off = 0;
      // One entry stands for all points, so the first is asked for each of them.
      for (let i = 0; i < position.count; i++) {
        was.fromBufferAttribute(position, i);
        off = Math.max(off, body.applyBoneTransform(0, is.copy(was)).distanceTo(was));
      }
      expect(off).toBe(0);
      expect(body.geometry.getAttribute('position')).toBe(position);
      expect(body.geometry.getAttribute('skinWeight').count).toBe(1);
    },
  );

  it('sends its joints to the graphics chip once, not every picture', () => {
    const file = readFileSync(new URL('../src/scenes/look-trial/guardian.bin', import.meta.url));
    const { geometry } = readBody(new Uint8Array(file).buffer);
    const [a, b] = [0, 1].map(() => new PlacedBody(geometry, new MeshBasicMaterial()));
    expect(a!.skeleton).toBe(b!.skeleton);
    a!.skeleton.computeBoneTexture();
    const { version } = a!.skeleton.boneTexture!;
    a!.skeleton.update();
    expect(a!.skeleton.boneTexture!.version).toBe(version);
  });
});
