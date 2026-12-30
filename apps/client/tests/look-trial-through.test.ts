import { BoxGeometry, type InstancedMesh, Matrix4, MeshBasicMaterial } from 'three';
import { expect, it } from 'vitest';
import { GONE_SWAP, OPEN_STEPS } from '../src/scenes/look-trial/material';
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

it('a bush says how far it is open and how much of it is gone in one number, clear of whole steps', () => {
  const geometry = new BoxGeometry();
  const material = new MeshBasicMaterial();
  material.userData.whole = () => new MeshBasicMaterial();
  const matrix = new Float32Array(new Matrix4().elements);
  const plants = { standing: () => [{ geometry, material, matrix, color: new Float32Array(3) }] };
  const through = new Through(plants as unknown as Scatter);
  const read = (keep: number, open?: number) => {
    through.update([{ x: 0, z: 0, keep, open }], { x: 0, z: 5 });
    const leaves = through.root.children[1] as InstancedMesh;
    const both = (leaves.geometry.getAttribute('aSwap').getX(0) - GONE_SWAP) * OPEN_STEPS;
    return [Math.floor(both) / (OPEN_STEPS - 1), both - Math.floor(both)];
  };
  for (const open of [0, 0.4, 1]) {
    const [wide, rest] = read(1, open);
    expect(wide).toBeCloseTo(open, 1);
    expect(rest).toBeCloseTo(0.25, 2);
  }
  expect(read(0.45, 1)[1]).toBeGreaterThan(0.4);
  // A tree's leaves share one number for all of them, as before.
  through.update([{ x: 0, z: 0, keep: 0.5 }], { x: 0, z: 5 });
  const leaves = through.root.children[1] as InstancedMesh;
  expect(leaves.geometry.getAttribute('aSwap').getX(0)).toBe(0);
});
