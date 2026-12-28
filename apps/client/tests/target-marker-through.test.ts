import type { Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createTargetMarker, THROUGH_MAX_RADIUS } from '../src/scenes/gathering/target-marker';

const through = (mesh: Mesh) => mesh.getObjectByName('interact-target-marker-through') as Mesh;

describe('the target ring over ferns (#397 review: the pale band round the fire)', () => {
  it('draws the copy over ferns and grass for a small target only, by its size', () => {
    const marker = createTargetMarker(() => 0);
    for (const [radius, over] of [
      [0.08, true], // a reed or a stick
      [0.35, true], // a crate
      [THROUGH_MAX_RADIUS, true],
      [THROUGH_MAX_RADIUS + 0.01, false],
      [1.1, false], // the camp fire's ring
    ] as const) {
      marker.update({ x: 0, z: 0, radius }, 0);
      expect(marker.mesh.visible, `radius ${radius}`).toBe(true);
      expect(through(marker.mesh).visible, `radius ${radius}`).toBe(over);
    }
    marker.dispose();
  });

  it('a target that shrinks gets the copy back', () => {
    const marker = createTargetMarker(() => 0);
    marker.update({ x: 0, z: 0, radius: 1.2 }, 0);
    expect(through(marker.mesh).visible).toBe(false);
    marker.update({ x: 3, z: 1, radius: 0.1 }, 16);
    expect(through(marker.mesh).visible).toBe(true);
    marker.dispose();
  });

  it('divides its colour by the exposure, so the tone mapping draws the same amber at any hour', () => {
    let exposure = 2.2;
    const marker = createTargetMarker(
      () => 0,
      0xffffff,
      () => exposure,
    );
    marker.update({ x: 0, z: 0, radius: 0.3 }, 0);
    const material = marker.mesh.material as MeshBasicMaterial;
    expect(material.color.r).toBeCloseTo(1 / 2.2, 5);
    expect((through(marker.mesh).material as MeshBasicMaterial).color.g).toBeCloseTo(1 / 2.2, 5);
    exposure = 1.4;
    marker.update({ x: 0, z: 0, radius: 0.3 }, 16);
    expect(material.color.b).toBeCloseTo(1 / 1.4, 5);
    // Tone mapped like the rest of the frame (the renderer's, where there is no post stack).
    expect(material.toneMapped).toBe(true);
    marker.dispose();
  });
});
