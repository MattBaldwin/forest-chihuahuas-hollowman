import { Vector3 } from 'three';
import type { Baked } from './build-figures';
import { showing } from './showing';

/** What may lie under clothes, and what covers it. */
const SKIN = /^(skin|hands|tee)-low$/;
const CLOTH = /^(jacket|shirt|trousers|cuffs|boots?|collar)-low$/;
/** How near the cloth must be (m), and how far off the skin a look at it starts. */
const NEAR = 0.3;
const OFF = 0.0005;
/** Flatter looks along the skin don't count: they pass between it and the cloth, out of a sleeve. */
const STEEP = 0.35;
/** So many of the rest may get out: through the end of a sleeve, a slit, or a fold that stands open. */
const STRAY = 0.12;
/** The ways out that are tried, all round. */
const WAYS = Array.from({ length: 160 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 160;
  const turn = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - y * y);
  return new Vector3(r * Math.cos(turn), y, r * Math.sin(turn));
});

/**
 * Sets apart the skin that a figure's clothes hide from every side. Cloth and the limb in it don't
 * bend quite alike: a raised arm came out through the front of its sleeve, painted as dark as a
 * place nobody sees (#326). A body is drawn without it. Only a part that is cut off shows it, where
 * the sleeve is open.
 */
export function withoutCovered(baked: Baked): Baked & { under: number[] } {
  const { position, index } = baked;
  const parts = baked.pieces.flatMap(([part, , triangles]) => Array<string>(triangles).fill(part));
  const at = (i: number) => new Vector3().fromArray(position, i * 3);
  const corners = (t: number) => [0, 1, 2].map((k) => at(index[t * 3 + k]!));
  const cloth = parts.flatMap((part, t) => {
    if (!CLOTH.test(part)) return [];
    const [a, b, c] = corners(t) as [Vector3, Vector3, Vector3];
    const middle = a.clone().add(b).add(c).divideScalar(3);
    const size = Math.max(...[a, b, c].map((v) => v.distanceTo(middle)));
    return [{ a, u: b.sub(a), v: c.sub(a), middle, size }];
  });
  const p = new Vector3();
  const q = new Vector3();
  const s = new Vector3();
  const seen = (from: Vector3, way: Vector3, near: typeof cloth) =>
    !near.some(({ a, u, v }) => {
      const det = u.dot(p.crossVectors(way, v));
      if (Math.abs(det) < 1e-12) return false;
      const x = s.subVectors(from, a).dot(p) / det;
      if (x < -1e-4 || x > 1.0001) return false;
      const y = way.dot(q.crossVectors(s, u)) / det;
      const far = v.dot(q) / det;
      return y >= -1e-4 && x + y <= 1.0001 && far > 0 && far < NEAR;
    });
  const covered = (t: number) => {
    const [a, b, c] = corners(t) as [Vector3, Vector3, Vector3];
    const out = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const middle = a.clone().add(b).add(c).divideScalar(3);
    const strays = [a, b, c, middle].map((v) => {
      const from = v.lerp(middle, 0.02).addScaledVector(out, OFF);
      const near = cloth.filter((k) => k.middle.distanceTo(from) < NEAR + k.size);
      const ways = WAYS.filter((way) => way.dot(out) > STEEP);
      return ways.filter((way) => seen(from, way, near)).length / ways.length;
    });
    return strays.reduce((sum, v) => sum + v, 0) / strays.length <= STRAY;
  };
  // And whatever does show, as it was sculpted, stays.
  const shows = new Set<number>();
  for (const pitch of [-0.8, -0.3, 0, 0.3, 0.8])
    for (let i = 0; i < 16; i++)
      for (const t of showing(
        { at: position, index },
        0,
        index.length,
        (i * Math.PI) / 8,
        pitch,
      ).keys())
        shows.add(t);
  const under = parts.map((part, t) => SKIN.test(part) && !shows.has(t) && covered(t));
  let triangle = 0;
  for (const [part, , triangles] of baked.pieces) {
    const n = under.slice(triangle, (triangle += triangles)).filter(Boolean).length;
    if (n) console.log(`${part}: ${n} of ${triangles} triangles covered`);
  }
  const of = (which: boolean) => index.filter((_, k) => under[Math.floor(k / 3)] === which);
  return { ...baked, index: of(false), under: of(true) };
}
