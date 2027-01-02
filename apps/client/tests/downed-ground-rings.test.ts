import { Group, type Mesh, type MeshBasicMaterial, PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { GROUND_RING_RADIUS, type GroundRingSpec } from '../src/comms/ping-markers';
import {
  DownedGroundRings,
  type DrawnBody,
  RING_PAST_ENDS,
} from '../src/scenes/downed/downed-ground-rings';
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

  it('surrounds the drawn body, head and feet inside, its arc still from the far side (#397 rule 2)', () => {
    const parent = new Group();
    // A body 1.7 m long, lying at 35° off the x axis, its middle off the chest.
    const t = (35 * Math.PI) / 180;
    // Its bones: head and feet at the ends, hands flung out at the shoulders.
    const bones: [number, number][] = [
      [0.75, 0],
      [-0.75, 0.08],
      [-0.75, -0.08],
      [0.45, 0.62],
      [0.45, -0.62],
      [0, 0],
      [0.3, 0.12],
      [0.3, -0.12],
    ];
    const body: DrawnBody = { x: 0.3, z: -0.2, dx: Math.cos(t), dz: Math.sin(t), bones };
    const rings = new DownedGroundRings(parent, {
      groundAt: () => 0,
      color: '#e98b8b',
      bodyOf: (id) => (id === 5 ? body : null),
    });
    const camera = new PerspectiveCamera(60, 1, 0.1, 100);
    camera.position.set(0, 2.4, 4);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const spec: GroundRingSpec = {
      entityId: 5,
      x: 0,
      y: 0,
      z: 0,
      left: 1,
      opacity: 1,
      urgent: false,
    };
    rings.update([spec], camera);
    const m = parent.children.find((c) => c.visible) as Mesh;
    const p = m.geometry.getAttribute('position');
    // Each point of the band's inner edge, in the body's own frame (along, across).
    const inner: { u: number; w: number }[] = [];
    for (let v = 2; v < p.count; v += 6) {
      const x = p.getX(v) - body.x;
      const z = p.getZ(v) - body.z;
      inner.push({ u: x * body.dx + z * body.dz, w: -x * body.dz + z * body.dx });
    }
    // Head and feet, and the shoulders' width either side, lie inside the ring.
    const inside = (u: number, w: number) => {
      const a = Math.atan2(w, u);
      // The ring's inner edge in that direction (nearest sample by angle).
      let best = inner[0]!;
      for (const q of inner)
        if (Math.abs(Math.atan2(q.w, q.u) - a) < Math.abs(Math.atan2(best.w, best.u) - a)) best = q;
      return Math.hypot(u, w) < Math.hypot(best.u, best.w);
    };
    // Every bone, and the room past it (the crown, the toes, the fingers), lies inside.
    for (const [u, w] of bones) {
      expect(inside(u, w)).toBe(true);
      expect(inside(u + Math.sign(u) * 0.2, w)).toBe(true);
      expect(inside(u, w + Math.sign(w) * 0.15)).toBe(true);
    }
    // Fitted, not round and not a box's: along past the head and feet, no longer.
    const along = Math.max(...inner.map((q) => Math.abs(q.u)));
    const across = Math.max(...inner.map((q) => Math.abs(q.w)));
    expect(along).toBeGreaterThan(0.75 + RING_PAST_ENDS - 0.1);
    expect(along).toBeLessThan(0.75 + RING_PAST_ENDS + 0.05);
    expect(across).toBeLessThan(1.1);
    // Vertex 0 (the arc's start) on the side of the body away from the camera.
    const v0 = { x: p.getX(2), z: p.getZ(2) };
    const toCam = { x: camera.position.x - body.x, z: camera.position.z - body.z };
    expect((v0.x - body.x) * toCam.x + (v0.z - body.z) * toCam.z).toBeLessThan(0);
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
