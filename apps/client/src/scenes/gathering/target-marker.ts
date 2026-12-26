import {
  BufferAttribute,
  BufferGeometry,
  Mesh,
  MeshBasicMaterial,
  type ColorRepresentation,
} from 'three';

/**
 * The mark on the object the interact tag names (#296 round 3): a soft amber ring on the ground
 * round its base. It follows the slope (each vertex sits on the ground), and it is depth-tested
 * like the world, so the object hides the part of the ring behind it and it reads as lying round
 * the object, not as a hoop dropped in front of it. One unlit material, no new lighting variant.
 *
 * A rim on the object itself was tried too (its solid parts drawn again 7% larger, back faces
 * only): on thin parts (sticks, reeds, bones) the hull covers the whole part, so it repaints the
 * object amber instead of outlining it, and a true outline needs a screen-space pass or a new
 * shader variant, which LOW (38 of 40 programs) can't take. Comparison in the PR.
 */
export interface TargetMarker {
  readonly mesh: Mesh;
  /** Ring `target` (its drawn body's radius), or hide with null. */
  /** Per frame. With no target the ring fades out where it was (`MARKER_FADE_MS`). */
  update(target: { x: number; z: number; radius: number } | null, now?: number): void;
  dispose(): void;
}

/** Segments round the ring. */
const SEGMENTS = 40;
/** The ring's band: this far out from the body's edge to its middle, and half its width, m. */
const OUT = 0.1;
/** The ring's middle line lies this far outside the target's radius, m (for the tag's tail). */
export const RING_OUT = OUT;
const HALF_WIDTH = 0.07;
/** Lift off the ground against z-fighting, m. */
const LIFT = 0.03;
/** Moves smaller than this (m) keep the ring where it is. */
const STILL = 0.01;
/** The ring's opacity while shown. */
const OPACITY = 0.7;
/**
 * When its object stops being the target, the ring fades out over this long, ms, together with
 * the tag and the name on Use (#296 round 6 review: they vanished in one frame).
 */
export const MARKER_FADE_MS = 120;

export function createTargetMarker(
  groundAt: (x: number, z: number) => number,
  color: ColorRepresentation = 0xffb45c,
): TargetMarker {
  // Three loops (inner, middle, outer): alpha 0, 1, 0, so both edges are soft.
  const count = SEGMENTS * 3;
  const position = new BufferAttribute(new Float32Array(count * 3), 3);
  const colors = new Float32Array(count * 4);
  const index: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    for (let k = 0; k < 3; k++) {
      const v = i * 3 + k;
      colors[v * 4] = 1;
      colors[v * 4 + 1] = 1;
      colors[v * 4 + 2] = 1;
      colors[v * 4 + 3] = k === 1 ? 1 : 0;
    }
    const j = (i + 1) % SEGMENTS;
    for (let k = 0; k < 2; k++) {
      const a = i * 3 + k;
      const b = j * 3 + k;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', new BufferAttribute(colors, 4));
  geometry.setIndex(index);
  const material = new MeshBasicMaterial({
    color,
    vertexColors: true,
    transparent: true,
    opacity: OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'interact-target-marker';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 1;
  let last: { x: number; z: number; radius: number } | null = null;
  let fadeFrom: number | null = null;

  return {
    mesh,
    update(target, now = performance.now()) {
      if (!target) {
        if (!last || !mesh.visible) return;
        fadeFrom ??= now;
        const left = 1 - (now - fadeFrom) / MARKER_FADE_MS;
        if (left <= 0) {
          mesh.visible = false;
          last = null;
          fadeFrom = null;
          material.opacity = OPACITY;
        } else {
          material.opacity = OPACITY * left;
        }
        return;
      }
      fadeFrom = null;
      material.opacity = OPACITY;
      mesh.visible = true;
      if (
        last &&
        Math.abs(last.x - target.x) < STILL &&
        Math.abs(last.z - target.z) < STILL &&
        Math.abs(last.radius - target.radius) < STILL
      )
        return;
      last = { x: target.x, z: target.z, radius: target.radius };
      const mid = target.radius + OUT;
      const radii = [mid - HALF_WIDTH, mid, mid + HALF_WIDTH];
      const arr = position.array as Float32Array;
      for (let i = 0; i < SEGMENTS; i++) {
        const a = (i / SEGMENTS) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (let k = 0; k < 3; k++) {
          const x = target.x + c * radii[k]!;
          const z = target.z + s * radii[k]!;
          const y = groundAt(x, z);
          const v = (i * 3 + k) * 3;
          arr[v] = x;
          arr[v + 1] = (Number.isFinite(y) ? y : 0) + LIFT;
          arr[v + 2] = z;
        }
      }
      position.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
