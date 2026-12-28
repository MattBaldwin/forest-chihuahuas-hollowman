import {
  BufferAttribute,
  BufferGeometry,
  MeshBasicMaterial,
  PerspectiveCamera,
  Skeleton,
  SkinnedMesh,
} from 'three';
import { describe, expect, it } from 'vitest';
import { makeHull } from '../src/characters/outline-hull';

/**
 * The combat lane's find (#310): a hull copied the body without its level-of-detail hook, so on a
 * frame the body was not drawn first it drew whatever part of the shared shape was set last.
 */
describe('an outline hull', () => {
  it('runs the body’s own hook before it is drawn, on the body', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    const body = new SkinnedMesh(geometry, new MeshBasicMaterial());
    body.bind(new Skeleton([]));
    const seen: unknown[] = [];
    body.onBeforeRender = function (this: SkinnedMesh) {
      seen.push(this);
      geometry.setDrawRange(0, 3);
    };
    const hull = makeHull(body, new MeshBasicMaterial());
    geometry.setDrawRange(0, Infinity);
    const camera = new PerspectiveCamera();
    hull.onBeforeRender(
      null as never,
      null as never,
      camera,
      geometry,
      hull.material as never,
      null as never,
    );
    expect(seen).toEqual([body]);
    expect(geometry.drawRange.count).toBe(3);
  });
});
