import { BufferAttribute, BufferGeometry } from 'three';

/** Skin this near to what is worn over it is under it (metres)... */
const UNDER = 0.02;
/** ...unless it is this near to an opening: there it can be seen from outside. */
const OPENING = 0.025;

type Point = readonly [number, number, number];

/** Points by where they are, to ask for those near by. */
class Near {
  private readonly cells = new Map<string, Point[]>();
  private readonly size: number;
  constructor(size: number, points: Iterable<Point>) {
    this.size = size;
    for (const p of points) {
      const key = p.map((v) => Math.floor(v / size)).join();
      const cell = this.cells.get(key);
      if (cell) cell.push(p);
      else this.cells.set(key, [p]);
    }
  }
  /** Whether any is within `size` of `p`. */
  has(p: Point): boolean {
    const [x, y, z] = p.map((v) => Math.floor(v / this.size)) as [number, number, number];
    for (let i = x - 1; i <= x + 1; i++)
      for (let j = y - 1; j <= y + 1; j++)
        for (let k = z - 1; k <= z + 1; k++)
          for (const q of this.cells.get(`${i},${j},${k}`) ?? [])
            if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < this.size) return true;
    return false;
  }
}

const pointOf = (geometry: BufferGeometry, i: number): Point => {
  const at = geometry.getAttribute('position');
  return [at.getX(i), at.getY(i), at.getZ(i)];
};

/** Where what is worn ends: the corners of every edge that only one of its triangles has. */
function openings(geometry: BufferGeometry): Point[] {
  const index = geometry.getIndex()!;
  const edges = new Map<string, readonly [Point, Point] | null>();
  for (let t = 0; t < (geometry.userData.full as number); t += 3)
    for (const [a, b] of [
      [0, 1],
      [1, 2],
      [2, 0],
    ] as const) {
      // (By place: where its texture has a seam, a point is there twice.)
      const ends = [index.getX(t + a), index.getX(t + b)].map((i) => pointOf(geometry, i));
      const key = ends
        .map((p) => p.join())
        .sort()
        .join('|');
      edges.set(key, edges.has(key) ? null : [ends[0]!, ends[1]!]);
    }
  return [...edges.values()].flatMap((edge) => edge ?? []);
}

/**
 * `body` without the skin that `worn` covers, over the same points: two skins 3 mm apart, each
 * simplified for itself, come through each other wherever a triangle cuts a corner. The copy for
 * shadows keeps all of it, so what is worn need not cast one of its own, and what is taken out goes
 * with a part that is cut off (`severed-parts.ts`), as the skin under the clothes does.
 */
export function withoutCovered(body: BufferGeometry, worn: BufferGeometry): BufferGeometry {
  const { full, far, least } = body.userData as Record<'full' | 'far' | 'least', number>;
  const over = new Near(
    UNDER,
    Array.from({ length: worn.getAttribute('position').count }, (_, i) => pointOf(worn, i)),
  );
  const open = new Near(OPENING, openings(worn));
  // Only in the part it lies on: a sleeve or a pocket that a hand hangs beside is no skin under it.
  const from = { at: 0 };
  const skin = new Set(
    (body.userData.parts as readonly (readonly [string, number])[]).flatMap(([part, points]) => {
      const first = from.at;
      from.at += points;
      return part === 'hands' ? Array.from({ length: points }, (_, i) => first + i) : [];
    }),
  );
  const hidden = new Set<number>();
  for (const i of skin) {
    const p = pointOf(body, i);
    if (over.has(p) && !open.has(p)) hidden.add(i);
  }
  const index = body.getIndex()!.array;
  const kept = [0, full, full + far].map((start, k) => {
    const out: number[] = [];
    for (let t = start; t < start + [full, far, least][k]!; t += 3)
      if (![0, 1, 2].every((c) => hidden.has(index[t + c]!)))
        out.push(index[t]!, index[t + 1]!, index[t + 2]!);
    return out;
  }) as [number[], number[], number[]];
  const gone: number[] = [];
  for (let t = 0; t < full; t += 3)
    if ([0, 1, 2].every((c) => hidden.has(index[t + c]!)))
      gone.push(index[t]!, index[t + 1]!, index[t + 2]!);
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(body.attributes))
    out.setAttribute(name, attribute);
  out.setIndex(
    new BufferAttribute(Uint16Array.from([...kept.flat(), ...index.slice(full + far + least)]), 1),
  );
  out.boundingSphere = body.boundingSphere?.clone() ?? null;
  out.boundingBox = body.boundingBox?.clone() ?? null;
  Object.assign(out.userData, body.userData, {
    full: kept[0].length,
    far: kept[1].length,
    least: kept[2].length,
    under: Uint16Array.from([...((body.userData.under as Uint16Array | undefined) ?? []), ...gone]),
  });
  out.setDrawRange(0, kept[0].length);
  return out;
}
