/**
 * The smear a fast weapon leaves behind it (#310): a ribbon between the paths of the weapon's tip
 * and a little below it, brightest where the tip is now, gone in a sixth of a second. It is what lets the
 * eye follow a strike that crosses the body in a few frames.
 *
 * Drawn as an instanced mesh of one with the particles' material settings and vertex attributes, so
 * it needs no shader program of its own (Low has none to spare). Its fade comes from the soft round texture the mist uses: the ribbon reads it
 * from the middle (newest, at the tip) out to the edge. Allocates nothing per frame.
 */
import {
  BufferAttribute,
  BufferGeometry,
  type Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  type Texture,
  Vector3,
} from 'three';

/** How long the smear lasts (s), how many frames of it are kept, and points drawn between two. */
const LIFE = 0.17;
const SAMPLES = 14;
const BETWEEN = 6;
const ROWS = (SAMPLES - 1) * BETWEEN + 1;
/** `travel` looks back this far (s): past the moment the weapon stopped on the target. */
const TRAVEL = 0.08;
/** Slower than this (m/s, the tip) a weapon leaves none; from `FULL` on, all of it. */
const SLOW = 4;
const FULL = 11;
/** tip xyz, base xyz, age, strength. */
const FIELDS = 8;

const tipNow = new Vector3();
const baseNow = new Vector3();

export function trailMaterial(map: Texture): MeshBasicMaterial {
  return new MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    // Always paler than the flash of a hit.
    opacity: 0.32,
  });
}

/** Field `f` at `u` between rows `b` and `c`, on a curve that also minds rows `a` and `d`. */
function curve(
  rows: Float32Array,
  a: number,
  b: number,
  c: number,
  d: number,
  f: number,
  u: number,
): number {
  const p0 = rows[a + f]!;
  const p1 = rows[b + f]!;
  const p2 = rows[c + f]!;
  const p3 = rows[d + f]!;
  return (
    p1 + 0.5 * u * (p2 - p0 + u * (2 * p0 - 5 * p1 + 4 * p2 - p3 + u * (3 * (p1 - p2) + p3 - p0)))
  );
}

function line(rows: Float32Array, b: number, c: number, f: number, u: number): number {
  return rows[b + f]! + (rows[c + f]! - rows[b + f]!) * u;
}

export class SwingTrail {
  readonly mesh: InstancedMesh;
  /** This swing's rush of air has been heard. */
  heard = false;
  /** The swing (`CharacterView.swingsBegun`) whose weapon last brushed past somebody. */
  brushed = -1;
  private readonly rows = new Float32Array(SAMPLES * FIELDS);
  private count = 0;
  private readonly positions: BufferAttribute;
  private readonly uvs: BufferAttribute;

  constructor(material: MeshBasicMaterial, color: Color) {
    const geometry = new BufferGeometry();
    this.positions = new BufferAttribute(new Float32Array(ROWS * 2 * 3), 3);
    this.uvs = new BufferAttribute(new Float32Array(ROWS * 2 * 2), 2);
    this.positions.setUsage(DynamicDrawUsage);
    this.uvs.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('uv', this.uvs);
    // Unlit, so never read; but three builds another program for a geometry without them.
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(ROWS * 2 * 3), 3));
    const index: number[] = [];
    for (let i = 0; i + 1 < ROWS; i++) {
      const a = i * 2;
      // Seen from both sides without a two-sided material (that would be another program).
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    geometry.setIndex(index);
    this.mesh = new InstancedMesh(geometry, material, 1);
    this.mesh.setMatrixAt(0, new Matrix4());
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(3), 3);
    color.toArray(this.mesh.instanceColor.array as Float32Array);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.name = 'swing-trail';
    this.mesh.visible = false;
  }

  get active(): boolean {
    return this.count > 0;
  }

  /** The weapon this frame (world space): where its middle and its tip are. */
  add(base: Vector3, tip: Vector3, dt: number): void {
    const { rows } = this;
    if (dt <= 0) return;
    let speed = FULL;
    if (this.count > 0) speed = tip.distanceTo(tipNow.fromArray(rows, 0)) / dt;
    if (this.count === SAMPLES) this.count--;
    rows.copyWithin(FIELDS, 0, this.count * FIELDS);
    tip.toArray(rows, 0);
    base.toArray(rows, 3);
    rows[6] = 0;
    // The first point only marks where the smear starts from.
    rows[7] = this.count === 0 ? 0 : Math.min(1, Math.max(0, (speed - SLOW) / (FULL - SLOW)));
    this.count++;
  }

  /** The way the weapon's tip has been going lately (into `out`, not normalized); false if unknown. */
  travel(out: Vector3): boolean {
    let i = 0;
    while (i + 1 < this.count && this.rows[i * FIELDS + 6]! < TRAVEL) i++;
    if (i === 0) return false;
    out.fromArray(this.rows, 0).sub(tipNow.fromArray(this.rows, i * FIELDS));
    return true;
  }

  update(dt: number): void {
    const { rows } = this;
    for (let i = 0; i < this.count; i++) rows[i * FIELDS + 6]! += dt;
    while (this.count > 0 && rows[(this.count - 1) * FIELDS + 6]! > LIFE) this.count--;
    this.mesh.visible = this.count > 1;
    if (!this.mesh.visible) return;
    let row = 0;
    const last = this.count - 1;
    for (let i = 0; i < last; i++)
      for (let k = 0; k < BETWEEN; k++) this.write(row++, i, k / BETWEEN);
    this.write(row++, last - 1, 1);
    this.mesh.geometry.setDrawRange(0, (row - 1) * 12);
    this.positions.needsUpdate = true;
    this.uvs.needsUpdate = true;
  }

  /** Row `row`: `u` of the way from sample `i` to the next, on a curve through its neighbours. */
  private write(row: number, i: number, u: number): void {
    const { rows, count } = this;
    const last = count - 1;
    const a = Math.max(0, i - 1) * FIELDS;
    const b = i * FIELDS;
    const c = Math.min(last, i + 1) * FIELDS;
    const d = Math.min(last, i + 2) * FIELDS;
    // From the texture's middle to its edge: with age, and wherever the weapon was slow.
    const gone = Math.min(1, 1 - (1 - line(rows, b, c, 6, u) / LIFE) * line(rows, b, c, 7, u));
    const v = row * 2;
    this.positions.setXYZ(
      v,
      curve(rows, a, b, c, d, 0, u),
      curve(rows, a, b, c, d, 1, u),
      curve(rows, a, b, c, d, 2, u),
    );
    this.positions.setXYZ(
      v + 1,
      curve(rows, a, b, c, d, 3, u),
      curve(rows, a, b, c, d, 4, u),
      curve(rows, a, b, c, d, 5, u),
    );
    this.uvs.setXY(v, 0.5 + gone * 0.5, 0.5);
    this.uvs.setXY(v + 1, 0.5 + gone * 0.5, 1);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

/** The weapon of a fighter now: false when it holds none. */
export interface TrailSource {
  weaponAt(along: number, out: Vector3): boolean;
}

/** Add this frame's weapon to a trail. */
export function sampleTrail(trail: SwingTrail, from: TrailSource, dt: number): void {
  if (from.weaponAt(0.65, baseNow) && from.weaponAt(1, tipScratch))
    trail.add(baseNow, tipScratch, dt);
}
const tipScratch = new Vector3();
