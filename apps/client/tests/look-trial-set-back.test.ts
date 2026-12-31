import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { setBack } from '../src/scenes/look-trial/scatter';

it('sets a shadow back behind what throws it, and keeps its outline', () => {
  const light = new PerspectiveCamera(70, 1, 0.1, 18);
  light.position.set(1, 1.2, 3);
  light.lookAt(0, 1, -2);
  light.updateMatrixWorld();
  const place = new Matrix4().setPosition(0, 0, -2);
  const mv = light.matrixWorldInverse.clone();
  setBack(mv, 2, place.elements, light);
  for (const at of [
    [0, 1.9, 0.5],
    [-1.4, 0, -4],
    [1.2, 0.3, -1],
  ] as const) {
    const [was, is] = [light.matrixWorldInverse, mv].map((m) => new Vector3(...at).applyMatrix4(m));
    expect(is!.length() - was!.length()).toBeGreaterThan(0.8);
    for (const p of [was!, is!]) p.applyMatrix4(light.projectionMatrix);
    expect(is!.x).toBeCloseTo(was!.x, 6);
    expect(is!.y).toBeCloseTo(was!.y, 6);
    expect(is!.z).toBeGreaterThan(was!.z);
  }
});
