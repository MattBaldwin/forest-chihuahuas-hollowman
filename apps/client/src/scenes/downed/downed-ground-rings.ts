import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Mesh,
  MeshBasicMaterial,
  type Camera,
  type Object3D,
} from 'three';
import type { GroundRingSpec } from '../../comms/ping-markers';
import { GROUND_RING_RADIUS } from '../../comms/ping-markers';
import { layUnderBodies, ON_GROUND_ORDER } from '../gathering/target-marker';

/**
 * The ring on the ground round a downed teammate close by (#296 round 12 review): the gather
 * ring's shape (`target-marker.ts`: a band with a dark edge each side, every vertex on the
 * ground) in the downed pink, round their chest. Its arc is what is left of their time: from the
 * far side of the body round clockwise on screen, the rest a faint track. Drawn in the world
 * and depth-tested, so the characters standing in front of it hide it. One unlit vertex-coloured
 * material, the gather ring's own, so no new shader program.
 *
 * Which rings to draw, and where, the marker layer decides each frame (`PingMarkerLayer.grounds`).
 */

/** Segments round a ring: the arc moves in steps of 1/64 of their time. */
const SEGMENTS = 64;
/** The band's half width, its dark edges and their soft fade, m. */
const HALF_WIDTH = 0.045;
const EDGE_WIDTH = 0.03;
/** Lift off the ground against z-fighting, m. */
const LIFT = 0.03;
/** Moves smaller than this (m), and turns of the start smaller than this (rad), keep the ring. */
const STILL = 0.01;
const TURN = 0.03;
/** The faint track where the time has gone, as a share of the arc's alpha. */
const TRACK = 0.32;
/** At or under this much time left the arc turns red, as the disc's does. */
const LOW_COLOR = '#ff5f52';
/** Across the band, inner to outer: offset from its middle line (m), band or dark edge, alpha. */
const LOOPS: readonly { at: number; band: boolean; a: number }[] = [
  { at: -HALF_WIDTH - 2 * EDGE_WIDTH, band: false, a: 0 },
  { at: -HALF_WIDTH - EDGE_WIDTH, band: false, a: 0.7 },
  { at: -HALF_WIDTH, band: true, a: 1 },
  { at: HALF_WIDTH, band: true, a: 1 },
  { at: HALF_WIDTH + EDGE_WIDTH, band: false, a: 0.7 },
  { at: HALF_WIDTH + 2 * EDGE_WIDTH, band: false, a: 0 },
];
const K = LOOPS.length;
const DARK: readonly [number, number, number] = [0.04, 0.05, 0.06];

interface Ring {
  mesh: Mesh;
  geometry: BufferGeometry;
  material: MeshBasicMaterial;
  position: BufferAttribute;
  color: BufferAttribute;
  at: { x: number; z: number; start: number } | null;
  shown: { steps: number; low: boolean } | null;
}

export interface DownedGroundRingsOptions {
  groundAt: (x: number, z: number) => number;
  /** The scene colour that shows `hex` on the screen (through the post stack); default as is. */
  paint?: (hex: string) => Color;
  /** The downed pink. */
  color: string;
}

export class DownedGroundRings {
  private readonly parent: Object3D;
  private readonly options: DownedGroundRingsOptions;
  private readonly rings = new Map<number, Ring>();
  private readonly pool: Ring[] = [];
  private readonly pink: Color;
  private readonly red: Color;

  constructor(parent: Object3D, options: DownedGroundRingsOptions) {
    this.parent = parent;
    this.options = options;
    const paint = options.paint ?? ((hex: string) => new Color(hex));
    this.pink = paint(options.color);
    this.red = paint(LOW_COLOR);
    // One hidden ring from the start, so the shader warm-up (which compiles hidden objects too)
    // compiles its program behind the loading screen, not when a teammate first goes down.
    this.pool.push(this.make());
  }

  /**
   * Show the spare ring for the shader warm-up's drawn frame (as `SceneLighting` does for its
   * beams): `compileAsync` compiles a hidden ring only for the canvas, and the game draws it into
   * the post stack's linear target, another program. Returns the undo.
   */
  revealForWarmUp(): () => void {
    const ring = this.pool[0];
    if (!ring) return () => {};
    ring.mesh.visible = true;
    return () => {
      ring.mesh.visible = false;
    };
  }

  /** The rings shown, by entity (tests and debug handles). */
  get shown(): readonly number[] {
    return [...this.rings.keys()];
  }

  /** Draw this frame's rings; any not in `specs` goes. */
  update(specs: readonly GroundRingSpec[], camera: Camera): void {
    for (const [id, ring] of this.rings) {
      if (!specs.some((s) => s.entityId === id)) {
        ring.mesh.visible = false;
        ring.at = null;
        ring.shown = null;
        this.rings.delete(id);
        this.pool.push(ring);
      }
    }
    for (const spec of specs) {
      let ring = this.rings.get(spec.entityId);
      if (!ring) {
        ring = this.pool.pop() ?? this.make();
        this.rings.set(spec.entityId, ring);
      }
      ring.mesh.visible = true;
      ring.material.opacity = spec.opacity;
      this.place(ring, spec, camera);
      this.paint(ring, spec.left, spec.urgent);
    }
  }

  dispose(): void {
    for (const ring of [...this.rings.values(), ...this.pool]) {
      ring.mesh.removeFromParent();
      ring.geometry.dispose();
      ring.material.dispose();
    }
    this.rings.clear();
    this.pool.length = 0;
  }

  private make(): Ring {
    // `SEGMENTS + 1` loops round: the first and last lie together at the arc's start, apart in
    // colour, so the arc ends cleanly where it began.
    const count = (SEGMENTS + 1) * K;
    const position = new BufferAttribute(new Float32Array(count * 3), 3);
    const color = new BufferAttribute(new Float32Array(count * 4), 4);
    const index: number[] = [];
    for (let i = 0; i < SEGMENTS; i++) {
      const j = i + 1;
      for (let k = 0; k < K - 1; k++) {
        const a = i * K + k;
        const b = j * K + k;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', position);
    geometry.setAttribute('color', color);
    geometry.setIndex(index);
    // The gather ring's material settings exactly, so the two share one program.
    const material = new MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      fog: false,
    });
    // Under whoever stands on it, the one reviving them included (#397).
    layUnderBodies(material);
    const mesh = new Mesh(geometry, material);
    mesh.name = 'downed-ground-ring';
    mesh.frustumCulled = false;
    mesh.renderOrder = ON_GROUND_ORDER;
    mesh.visible = false;
    this.parent.add(mesh);
    return { mesh, geometry, material, position, color, at: null, shown: null };
  }

  /** Each vertex on the ground; vertex 0 on the far side of the centre from the camera. */
  private place(ring: Ring, spec: GroundRingSpec, camera: Camera): void {
    const cam = camera.position;
    const start = Math.atan2(spec.z - cam.z, spec.x - cam.x);
    const at = ring.at;
    if (
      at &&
      Math.abs(at.x - spec.x) < STILL &&
      Math.abs(at.z - spec.z) < STILL &&
      Math.abs(angleBetween(at.start, start)) < TURN
    )
      return;
    ring.at = { x: spec.x, z: spec.z, start };
    const arr = ring.position.array as Float32Array;
    for (let i = 0; i <= SEGMENTS; i++) {
      // Increasing angle from the far side runs clockwise on screen (y is up).
      const a = start + (i / SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let k = 0; k < K; k++) {
        const r = GROUND_RING_RADIUS + LOOPS[k]!.at;
        const x = spec.x + c * r;
        const z = spec.z + s * r;
        const y = this.options.groundAt(x, z);
        const v = (i * K + k) * 3;
        arr[v] = x;
        arr[v + 1] = (Number.isFinite(y) ? y : spec.y) + LIFT;
        arr[v + 2] = z;
      }
    }
    ring.position.needsUpdate = true;
  }

  /** The arc (`left` of the ring from the start) full, the rest a faint track. */
  private paint(ring: Ring, left: number, low: boolean): void {
    const steps = Math.round(Math.min(1, Math.max(0, left)) * SEGMENTS);
    if (ring.shown && ring.shown.steps === steps && ring.shown.low === low) return;
    ring.shown = { steps, low };
    const tint = low ? this.red : this.pink;
    const arr = ring.color.array as Float32Array;
    for (let i = 0; i <= SEGMENTS; i++) {
      // Segment i runs from loop i to i + 1: both ends of each segment inside the arc are lit.
      const lit = steps > 0 && i <= steps;
      for (let k = 0; k < K; k++) {
        const loop = LOOPS[k]!;
        const v = (i * K + k) * 4;
        if (loop.band) {
          arr[v] = tint.r;
          arr[v + 1] = tint.g;
          arr[v + 2] = tint.b;
          arr[v + 3] = loop.a * (lit ? 1 : TRACK);
        } else {
          arr[v] = DARK[0];
          arr[v + 1] = DARK[1];
          arr[v + 2] = DARK[2];
          arr[v + 3] = loop.a * (lit ? 0.8 : TRACK);
        }
      }
    }
    ring.color.needsUpdate = true;
  }
}

/** `b − a`, wrapped to (−π, π]. */
function angleBetween(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d <= -Math.PI) d += Math.PI * 2;
  return d;
}
