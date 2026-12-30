import { BoxGeometry, type InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { expect, it } from 'vitest';
import type { Scatter } from '../src/scenes/look-trial/scatter';
import { Through } from '../src/scenes/look-trial/through';

it('leaves with no share left do not draw: three.js would not send a share of 0', () => {
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  material.userData.whole = () => new MeshBasicMaterial();
  const matrix = new Float32Array(new Matrix4().elements);
  const color = new Float32Array(3);
  const plants = { standing: () => [{ geometry, material, matrix, color }] };
  const through = new Through(plants as unknown as Scatter);
  let [drew, hid] = [0, 0];
  for (let keep = 1; keep >= 0; keep -= 0.05) {
    through.update([{ x: 0, z: 0, keep }], { x: 0, z: 5 });
    const leaves = through.root.children[1] as InstancedMesh;
    expect(leaves.visible).toBe((leaves.userData.keep as number) > 0);
    if (leaves.visible) drew++;
    else hid++;
  }
  expect(drew).toBeGreaterThan(5);
  // They are gone a little before the wood is.
  expect(hid).toBeGreaterThan(3);
});
