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
  at: { x: number; z: number; start: number; dx: number; dz: number; along: number } | null;
  shown: { steps: number; low: boolean } | null;
}

/**
 * A downed body as drawn, on the ground (#397 rule 2: the ring surrounds the drawn body): the
 * middle of its bones' reach, the unit direction from feet to head, and each bone's place from that
 * middle along it (`u`) and across it (`w`), m.
 */
export interface DrawnBody {
  x: number;
  z: number;
  dx: number;
  dz: number;
  bones: readonly (readonly [u: number, w: number])[];
}

/**
 * Ground inside the ring beyond the last bone at head and feet (the crown and the toes lie past
 * the head and foot bones), and beyond each bone at the sides (hands, shoulders), m.
 */
export const RING_PAST_ENDS = 0.32;
export const RING_PAST_SIDES = 0.22;

/**
 * The ring's two half axes round `body`: along it, past the farthest bone by `RING_PAST_ENDS`;
 * across it, the least that holds every bone with `RING_PAST_SIDES` to spare (an ellipse fitted to
 * the body, not a box round it: the arms flung out widen it only where they are). Never smaller
 * than the round ring was; with no body drawn, that round ring.
 */
export function ringAxes(body: DrawnBody | null): { along: number; across: number } {
  if (!body || body.bones.length === 0)
    return { along: GROUND_RING_RADIUS, across: GROUND_RING_RADIUS };
  let reach = 0;
  for (const [u] of body.bones) reach = Math.max(reach, Math.abs(u));
  const along = Math.max(GROUND_RING_RADIUS, reach + RING_PAST_ENDS);
  let across = GROUND_RING_RADIUS;
  for (const [u, w] of body.bones) {
    const k = Math.abs(u) / along;
    across = Math.max(across, (Math.abs(w) + RING_PAST_SIDES) / Math.sqrt(1 - k * k));
  }
  return { along, across };
}

export interface DownedGroundRingsOptions {
  groundAt: (x: number, z: number) => number;
  /** The downed body as drawn this frame; null: round the spec's centre. */
  bodyOf?: (entityId: number) => DrawnBody | null;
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

  /**
   * Tests only (#397 gate on 1f5dc754): hold every ring at this opacity, and its arc where it is,
   * until released with `null`, so two shots of one frame differ by the ring alone.
   */
  hold: number | null = null;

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
      ring.material.opacity = this.hold ?? spec.opacity;
      this.place(ring, spec, camera);
      if (this.hold === null || !ring.shown) this.paint(ring, spec.left, spec.urgent);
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

  /**
   * Each vertex on the ground, on an ellipse round the drawn body (#397 rule 2), its long axis from
   * feet to head; vertex 0 on the far side of the centre from the camera.
   */
  private place(ring: Ring, spec: GroundRingSpec, camera: Camera): void {
    const body = this.options.bodyOf?.(spec.entityId) ?? null;
    const { along, across } = ringAxes(body);
    const cx = body ? body.x : spec.x;
    const cz = body ? body.z : spec.z;
    const dx = body ? body.dx : 1;
    const dz = body ? body.dz : 0;
    // Across the body: `d` turned a quarter the way increasing angle turns (x to z).
    const nx = -dz;
    const nz = dx;
    const cam = camera.position;
    const vx = cx - cam.x;
    const vz = cz - cam.z;
    const start = Math.atan2((vx * nx + vz * nz) / across, (vx * dx + vz * dz) / along);
    const at = ring.at;
    if (
      at &&
      Math.abs(at.x - cx) < STILL &&
      Math.abs(at.z - cz) < STILL &&
      Math.abs(at.along - along) < STILL &&
      Math.abs(at.dx - dx) < TURN &&
      Math.abs(at.dz - dz) < TURN &&
      Math.abs(angleBetween(at.start, start)) < TURN
    )
      return;
    ring.at = { x: cx, z: cz, start, dx, dz, along };
    const arr = ring.position.array as Float32Array;
    for (let i = 0; i <= SEGMENTS; i++) {
      // Increasing angle from the far side runs clockwise on screen (y is up).
      const a = start + (i / SEGMENTS) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let k = 0; k < K; k++) {
        const off = LOOPS[k]!.at;
        const u = c * (along + off);
        const w = s * (across + off);
        const x = cx + dx * u + nx * w;
        const z = cz + dz * u + nz * w;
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
