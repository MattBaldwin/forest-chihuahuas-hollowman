import { Group, type Mesh, type MeshBasicMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_RING_RADIUS, type GroundRingSpec } from '../src/comms/ping-markers';
import { DownedGroundRings } from '../src/scenes/downed/downed-ground-rings';
import { createTargetMarker } from '../src/scenes/gathering/target-marker';

/**
 * #296 round 12 review: the ring round a downed teammate close by is drawn on the ground in the
 * world (behind whoever stands in front of it), round their chest, the size of a person.
 */
describe('the ground ring round a downed teammate', () => {
  const setup = () => {
    const parent = new Group();
    const rings = new DownedGroundRings(parent, { groundAt: () => 0.2, color: '#e98b8b' });
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 2.4, 4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const spec = (left: number, urgent = false): GroundRingSpec => ({
      entityId: 5,
      x: 0,
      y: 0,
      z: 0,
      left,
      opacity: 0.9,
      urgent,
    });
    const mesh = () => parent.children.find((c) => c.visible) as Mesh | undefined;
    return { parent, rings, camera, spec, mesh };
  };

  /** Alpha of the band's middle loop at each step round the ring. */
  const bandAlpha = (m: Mesh): number[] => {
    const c = m.geometry.getAttribute('color');
    const out: number[] = [];
    for (let v = 2; v < c.count; v += 6) out.push(c.getW(v));
    return out;
  };

  it('lies on the ground round the chest, at a person-sized radius, under what stands on it', () => {
    const { rings, camera, spec, mesh } = setup();
    rings.update([spec(1)], camera);
    const m = mesh()!;
    expect(rings.shown).toEqual([5]);
    const p = m.geometry.getAttribute('position');
    for (let v = 0; v < p.count; v++) {
      expect(p.getY(v)).toBeCloseTo(0.23, 5); // the ground, lifted a little
      const r = Math.hypot(p.getX(v), p.getZ(v));
      expect(Math.abs(r - GROUND_RING_RADIUS)).toBeLessThan(0.12);
    }
    const mat = m.material as MeshBasicMaterial;
    // Depth-tested: the characters standing in front of it hide it.
    expect(mat.depthTest).toBe(true);
    expect(mat.opacity).toBe(0.9);
    // The gather ring's material settings exactly, so the two share one shader program.
    const gather = createTargetMarker(() => 0).mesh.material as MeshBasicMaterial;
    for (const key of [
      'vertexColors',
      'transparent',
      'blending',
      'depthWrite',
      'polygonOffset',
      'fog',
    ] as const)
      expect(mat[key]).toBe(gather[key]);
  });

  it('shows what is left as an arc from the far side, the rest a faint track, red when urgent', () => {
    const { rings, camera, spec, mesh } = setup();
    rings.update([spec(1)], camera);
    expect(bandAlpha(mesh()!).every((a) => a === 1)).toBe(true);
    rings.update([spec(0.5)], camera);
    const half = bandAlpha(mesh()!);
    const lit = half.filter((a) => a === 1).length;
    expect(lit).toBeGreaterThanOrEqual(32);
    expect(lit).toBeLessThanOrEqual(34);
    // The arc starts at the first loop, on the far side of the chest from the camera.
    const p = mesh()!.geometry.getAttribute('position');
    expect(p.getZ(2)).toBeLessThan(-0.4);
    expect(Math.abs(p.getX(2))).toBeLessThan(0.01);
    expect(half[0]).toBe(1);
    expect(half.at(-1)).toBeLessThan(1);
    // Clockwise on screen from there: the next loops step to the camera's right (+x).
    expect(p.getX(2 + 6 * 4)).toBeGreaterThan(0.1);
    // Red when their time is short (`URGENT_SECONDS`, with the row and the marker), whatever
    // share of it is left: not by the arc's length.
    const c = mesh()!.geometry.getAttribute('color');
    const pink = c.getX(2);
    rings.update([spec(0.2)], camera);
    expect(c.getX(2)).toBe(pink);
    rings.update([spec(0.2, true)], camera);
    expect(c.getX(2)).toBeGreaterThan(pink);
  });

  it('goes when its teammate is no longer close by, and is reused', () => {
    const { parent, rings, camera, spec, mesh } = setup();
    rings.update([spec(1)], camera);
    rings.update([], camera);
    expect(mesh()).toBeUndefined();
    expect(rings.shown).toEqual([]);
    rings.update([{ ...spec(1), entityId: 9 }], camera);
    expect(parent.children).toHaveLength(1);
    expect(rings.shown).toEqual([9]);
  });
});
