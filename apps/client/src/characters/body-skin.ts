/**
 * Where a drawn body's skin is (#378). A claw was put on "the skin" at one radius for any chest and
 * another for any leg: fingers went up to 6 cm in, or stopped as far short of a slim shin.
 *
 * Each part is read once per model, from the mesh in its bind pose: round the part's own bone, how
 * far out the surface is, by height and direction. On any frame a point is then inside or not by a
 * look-up in the bone's frame. Nothing is allocated per frame.
 */
import { Matrix4, type Object3D, PropertyBinding, type SkinnedMesh, Vector3 } from 'three';

const fingers = (side: string): string[] =>
  ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].flatMap((f) =>
    [2, 3, 4].map((joint) => `${f}${joint}.${side}`),
  );

/** Each part: the bone it goes round, and the bones whose skin it also is. */
const PARTS: readonly (readonly [axis: string, ...also: string[]])[] = [
  ['Hips'],
  ['Abdomen'],
  ['Torso'],
  ['Chest'],
  // (What is carried on the back, where a body has a bone for it.)
  ['Pack'],
  // (On their own: they turn with a raised arm.)
  ['Shoulder.L'],
  ['Shoulder.R'],
  ['Neck'],
  ['Head'],
  ['UpperLeg.L'],
  ['UpperLeg.R'],
  ['LowerLeg.L'],
  ['LowerLeg.R'],
  ['UpperArm.L'],
  ['UpperArm.R'],
  ['LowerArm.L'],
  ['LowerArm.R'],
  ['Hand.L', ...fingers('L')],
  ['Hand.R', ...fingers('R')],
];
/** Height bands and the distance between samples of a triangle (m), and directions. */
const BAND = 0.02;
const APART = 0.012;
const TURNS = 48;
/** Steps a line is followed in, then halved this often (m). */
const STEP = 0.01;
const HALVES = 4;
const NOWHERE = new Vector3();

interface Shape {
  readonly axis: string;
  readonly leg: boolean;
  readonly arm: boolean;
  /** Its ends are not rounded off. */
  readonly open: boolean;
  /** Lowest band, count, and a band's height in the bone's own units. */
  readonly first: number;
  readonly bands: number;
  readonly band: number;
  /** `bands × TURNS` radii, in the bone's own units; 0: no surface there. */
  readonly radius: Float32Array;
  /** The largest of them. */
  readonly widest: number;
  /** The vertex each radius was read next to: its mesh, its number, and where it is in the bone. */
  readonly mesh: readonly (string | undefined)[];
  readonly vertex: Int32Array;
  readonly place: Float32Array;
}

interface Sample {
  r: number;
  mesh: string;
  vertex: number;
}

const shapes = new WeakMap<Object3D, readonly Shape[]>();
const nameOf = (n: string) => PropertyBinding.sanitizeNodeName(n);

function read(source: Object3D): readonly Shape[] {
  const cached = shapes.get(source);
  if (cached) return cached;
  source.updateMatrixWorld(true);
  const parts = PARTS.flatMap(([axis, ...also]) => {
    const bone = source.getObjectByName(nameOf(axis));
    if (!bone) return [];
    const unit = new Vector3().setFromMatrixScale(bone.matrixWorld).y;
    return [
      {
        bone,
        names: new Set([axis, ...also].map(nameOf)),
        into: bone.matrixWorld.clone().invert(),
        band: BAND / unit,
        at: new Map<number, Sample>(),
      },
    ];
  });
  const corner = [new Vector3(), new Vector3(), new Vector3()] as const;
  const p = new Vector3();
  const ids = [0, 0, 0];
  source.traverse((o) => {
    const mesh = o as SkinnedMesh;
    // (A body may keep its old one, put away, under what is drawn: that is nobody's skin.)
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    const index = mesh.geometry.index;
    if (!skinIndex || !skinWeight || !position) return;
    const partOf = (v: number) => {
      let most = 0;
      for (let k = 1; k < 4; k++)
        if (skinWeight.getComponent(v, k) > skinWeight.getComponent(v, most)) most = k;
      const name = mesh.skeleton.bones[skinIndex.getComponent(v, most)]?.name ?? '';
      return parts.find((x) => x.names.has(name));
    };
    // Each vertex once: where it is, and whose.
    const places = new Float32Array(position.count * 3);
    const owners = new Int8Array(position.count);
    for (let v = 0; v < position.count; v++) {
      mesh
        .getVertexPosition(v, p)
        .applyMatrix4(mesh.matrixWorld)
        .toArray(places, v * 3);
      owners[v] = parts.indexOf(partOf(v)!);
    }
    const count = index ? index.count : position.count;
    for (let t = 0; t + 2 < count; t += 3) {
      for (let k = 0; k < 3; k++) {
        ids[k] = index ? index.getX(t + k) : t + k;
        corner[k]!.fromArray(places, ids[k]! * 3);
      }
      const [a, b, c] = corner;
      const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
      const n = Math.max(1, Math.ceil(longest / APART));
      for (let i = 0; i <= n; i++)
        for (let j = 0; i + j <= n; j++) {
          const u = i / n;
          const v = j / n;
          const w = 1 - u - v;
          const near = u >= v && u >= w ? 0 : v >= w ? 1 : 2;
          const part = parts[owners[ids[near]!]!];
          if (!part) continue;
          p.set(0, 0, 0).addScaledVector(a, u).addScaledVector(b, v).addScaledVector(c, w);
          p.applyMatrix4(part.into);
          const turn = Math.floor(((Math.atan2(p.z, p.x) + Math.PI) / (2 * Math.PI)) * TURNS);
          const key = Math.floor(p.y / part.band) * TURNS + (turn % TURNS);
          const r = Math.sqrt(p.x * p.x + p.z * p.z);
          const had = part.at.get(key);
          if (!had) part.at.set(key, { r, mesh: mesh.name, vertex: ids[near]! });
          else if (r > had.r) {
            had.r = r;
            had.mesh = mesh.name;
            had.vertex = ids[near]!;
          }
        }
    }
  });
  const out = parts.flatMap(({ bone, into, band, at }): Shape[] => {
    // The ragged edge where the next part begins is that part's: it goes where that one does.
    const filled = new Map<number, number>();
    for (const k of at.keys()) {
      const row = Math.floor(k / TURNS);
      filled.set(row, (filled.get(row) ?? 0) + 1);
    }
    for (const k of [...at.keys()])
      if (filled.get(Math.floor(k / TURNS))! < TURNS / 4) at.delete(k);
    if (at.size === 0) return [];
    const heights = [...at.keys()].map((k) => Math.floor(k / TURNS));
    const first = Math.min(...heights);
    const bands = Math.max(...heights) - first + 1;
    const radius = new Float32Array(bands * TURNS);
    const vertex = new Int32Array(bands * TURNS);
    const place = new Float32Array(bands * TURNS * 3);
    const mesh = new Array<string | undefined>(bands * TURNS).fill(undefined);
    for (const [key, sample] of at) {
      const k = key - first * TURNS;
      radius[k] = sample.r;
      vertex[k] = sample.vertex;
      mesh[k] = sample.mesh;
      const own = source.getObjectByName(sample.mesh) as SkinnedMesh;
      own.getVertexPosition(sample.vertex, p).applyMatrix4(own.matrixWorld).applyMatrix4(into);
      p.toArray(place, k * 3);
    }
    return [
      {
        axis: bone.name,
        leg: /^(Upper|Lower)Leg/.test(bone.name),
        arm: /^(Upper|Lower)Arm/.test(bone.name),
        open: bone.name.startsWith('Shoulder'),
        first,
        bands,
        band,
        radius,
        widest: radius.reduce((a, b) => Math.max(a, b), 0),
        mesh,
        vertex,
        place,
      },
    ];
  });
  shapes.set(source, out);
  return out;
}

export class BodySkin {
  private readonly shapes: readonly Shape[];
  private readonly bones: readonly Object3D[];
  private readonly into: readonly Matrix4[];
  private readonly p = new Vector3();
  private readonly q = new Vector3();
  private readonly meshes = new Map<string, SkinnedMesh>();
  /** The part, and the place on it, that the last point inside was in. */
  private part = 0;
  private row = 0;
  private turn = 0;
  /** The parts near the line looked along, how many, and the line in each one's frame. */
  private readonly near: Uint8Array;
  private readonly lines: Float64Array;
  private count = 0;
  /** Only the legs count. */
  legsOnly = false;
  /** …or all but its arms: they are swept aside. */
  noArms = false;

  private readonly model: Object3D;

  private constructor(model: Object3D, shapes: readonly Shape[], bones: readonly Object3D[]) {
    model.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) this.meshes.set(o.name, o as SkinnedMesh);
    });
    this.model = model;
    this.shapes = shapes;
    this.bones = bones;
    this.into = bones.map(() => new Matrix4());
    this.near = new Uint8Array(bones.length);
    this.lines = new Float64Array(bones.length * 6);
  }

  /** The skin of `model`, a clone of `source`; `source` stands in its bind pose. */
  static create(source: Object3D, model: Object3D): BodySkin | null {
    const own = read(source);
    const bones = own.map((s) => model.getObjectByName(s.axis));
    return own.length > 0 && bones.every(Boolean)
      ? new BodySkin(model, own, bones as Object3D[])
      : null;
  }

  /** Take the body as it is posed now; the look-ups below are against that. */
  pose(): void {
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i]!;
      bone.updateWorldMatrix(true, false);
      this.into[i]!.copy(bone.matrixWorld).invert();
    }
  }

  /** Whether a ball `thick` in radius (m) at a point (world) goes into the skin. */
  holds(at: Vector3, thick = 0): boolean {
    this.along(at, NOWHERE, 0, thick);
    return this.inside(0, thick);
  }

  /**
   * Take the line from `at` along `out` (world, unit), `far` (m) both ways: which parts a ball may
   * meet on it, and the line in the frame of each. Every step along it is then a few sums.
   */
  private along(at: Vector3, out: Vector3, far: number, thick: number): void {
    const { near, lines, p } = this;
    let n = 0;
    for (let i = 0; i < this.shapes.length; i++) {
      const s = this.shapes[i]!;
      if ((this.legsOnly && !s.leg) || (this.noArms && s.arm)) continue;
      const into = this.into[i]!;
      const e = into.elements;
      p.copy(at).applyMatrix4(into);
      const dx = e[0]! * out.x + e[4]! * out.y + e[8]! * out.z;
      const dy = e[1]! * out.x + e[5]! * out.y + e[9]! * out.z;
      const dz = e[2]! * out.x + e[6]! * out.y + e[10]! * out.z;
      const unit = s.band / BAND;
      const half = (s.bands * s.band) / 2;
      const y = p.y - (s.first * s.band + half);
      // From the part's middle to the nearest place on the line, against a ball round all of it.
      const length = dx * dx + dy * dy + dz * dz;
      const t =
        length > 0 ? Math.max(-far, Math.min(far, -(p.x * dx + y * dy + p.z * dz) / length)) : 0;
      const round = Math.sqrt(s.widest * s.widest + half * half) + thick * unit;
      const x0 = p.x + dx * t;
      const y0 = y + dy * t;
      const z0 = p.z + dz * t;
      if (x0 * x0 + y0 * y0 + z0 * z0 > round * round) continue;
      const k = n * 6;
      near[n++] = i;
      lines[k] = p.x;
      lines[k + 1] = p.y;
      lines[k + 2] = p.z;
      lines[k + 3] = dx;
      lines[k + 4] = dy;
      lines[k + 5] = dz;
    }
    this.count = n;
  }

  /** Whether the ball `d` (m) along that line goes into the skin. */
  private inside(d: number, thick: number): boolean {
    const { near, lines } = this;
    for (let n = 0; n < this.count; n++) {
      const i = near[n]!;
      const s = this.shapes[i]!;
      const k = n * 6;
      const y = lines[k + 1]! + lines[k + 4]! * d;
      const height = y / s.band - s.first;
      // Past an end it is rounded off within the ball's own size: elbows have no gap. (A shoulder's
      // far end is the arm's, and goes where that does.)
      const past = Math.max(0, -height, height - s.bands) * BAND;
      if (past > 0 && (s.open || past >= thick)) continue;
      const x = lines[k]! + lines[k + 3]! * d;
      const z = lines[k + 2]! + lines[k + 5]! * d;
      const more = (thick * s.band) / BAND;
      const off = x * x + z * z;
      if (off >= (s.widest + more) ** 2) continue;
      const end = past > 0 ? Math.sqrt(1 - (past / thick) ** 2) : 1;
      const turn = ((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * TURNS - 0.5;
      const from = Math.floor(turn);
      // Between the middles of two bands: a shoulder slopes, and one step down is centimetres.
      const row = Math.min(s.bands - 1, Math.max(0, height - 0.5));
      const under = Math.floor(row);
      const a = this.radius(s, under, from, turn - from);
      const b = under + 1 < s.bands ? this.radius(s, under + 1, from, turn - from) : a;
      const skin = a > 0 && b > 0 ? a + (b - a) * (row - under) : row - under < 0.5 ? a : b;
      if (skin <= 0) continue;
      const limit = (skin + more) * end;
      if (off >= limit * limit) continue;
      this.part = i;
      this.row = row;
      this.turn = turn;
      return true;
    }
    return false;
  }

  /** The nearest place to there that a radius was read at. */
  private read(s: Shape, row: number, turn: number): number {
    const under = Math.round(row);
    const from = Math.round(turn);
    let found = 0;
    let least = Infinity;
    for (let i = -1; i <= 1; i++)
      for (let k = -1; k <= 1; k++) {
        if (under + i < 0 || under + i >= s.bands) continue;
        const bin = (under + i) * TURNS + ((from + k + TURNS) % TURNS);
        const d = Math.abs(under + i - row) + Math.abs(from + k - turn);
        if (d >= least || s.radius[bin]! <= 0) continue;
        least = d;
        found = bin;
      }
    return found;
  }

  private radius(s: Shape, row: number, from: number, share: number): number {
    const a = s.radius[row * TURNS + ((from + TURNS) % TURNS)]!;
    const b = s.radius[row * TURNS + ((from + 1) % TURNS)]!;
    return a > 0 && b > 0 ? a + (b - a) * share : Math.max(a, b);
  }

  /**
   * How far along `out` (world, unit) from `at` a ball has to be to be clear of the skin (m): from
   * `least` on in steps of a centimetre, and no further than `most`.
   */
  clears(at: Vector3, out: Vector3, least: number, most: number, thick: number): number {
    this.along(at, out, Math.max(Math.abs(least), Math.abs(most)), thick);
    let d = least;
    while (d < most && this.inside(d, thick)) d += STEP;
    return d;
  }

  /**
   * How far a ball at `at` has to go along `out` (world, unit) to touch the skin (m): more than 0 from inside,
   * less from outside. NaN: it does not meet the body within `far`.
   */
  toSkin(at: Vector3, out: Vector3, far: number, thick = 0): number {
    this.along(at, out, far + STEP, thick);
    if (this.count === 0) return Number.NaN;
    const within = this.inside(0, thick);
    const step = within ? STEP : -STEP;
    let d = 0;
    do {
      d += step;
      if (Math.abs(d) > far) return Number.NaN;
    } while (this.inside(d, thick) === within);
    let back = d - step;
    for (let i = 0; i < HALVES; i++) {
      const mid = (d + back) / 2;
      if (this.inside(mid, thick) === within) back = mid;
      else d = mid;
    }
    return (d + back) / 2 + this.gives(out);
  }

  /**
   * How much further out (m) the skin is, where the last point inside was, than its bone alone
   * carries it: by a shoulder it goes along with the arm too, some centimetres.
   */
  private gives(out: Vector3): number {
    const s = this.shapes[this.part]!;
    const bin = this.read(s, this.row, this.turn);
    const name = s.mesh[bin];
    const mesh = name === undefined ? undefined : this.meshes.get(name);
    if (!mesh) return 0;
    const { p, q } = this;
    mesh.getVertexPosition(s.vertex[bin]!, p).applyMatrix4(mesh.matrixWorld);
    q.fromArray(s.place, bin * 3).applyMatrix4(this.bones[this.part]!.matrixWorld);
    return p.sub(q).dot(out);
  }

  /** Bring a point that is further than `most` (m) from the skin, as drawn, to the nearest of it. */
  bring(at: Vector3, most: number): void {
    const { p, q } = this;
    // (Three brings bones and skin up to date only as it draws: until then this is the last frame's.)
    // (`updateWorldMatrix` alone leaves a skinned mesh's own inverse as it was.)
    this.model.updateWorldMatrix(true, false);
    this.model.updateMatrixWorld(true);
    let least = Infinity;
    for (let i = 0; i < this.shapes.length; i++) {
      const s = this.shapes[i]!;
      const bone = this.bones[i]!.matrixWorld;
      for (let bin = 0; bin < s.radius.length; bin++) {
        if (s.radius[bin]! <= 0) continue;
        const d = q
          .fromArray(s.place, bin * 3)
          .applyMatrix4(bone)
          .distanceToSquared(at);
        // (Near a joint the skin goes along with two bones: only the vertex itself will tell.)
        if (d >= (Math.sqrt(least) + BAND) ** 2) continue;
        const mesh = this.meshes.get(s.mesh[bin]!);
        if (!mesh) continue;
        mesh.getVertexPosition(s.vertex[bin]!, q).applyMatrix4(mesh.matrixWorld);
        const real = q.distanceToSquared(at);
        if (real >= least) continue;
        least = real;
        p.copy(q);
      }
    }
    if (least < Infinity && least > most * most) at.copy(p);
  }
}
