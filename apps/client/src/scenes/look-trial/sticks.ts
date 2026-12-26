import type { Rng } from '@fch/shared';
import { CatmullRomCurve3, type Color, Vector3 } from 'three';
import { type Builder, tube, type TubeStop } from './builder';

/**
 * Figures someone has bound together out of branches (#315). Seen close up they are what the forest
 * is afraid of, so nothing on them is a pipe: every limb is a crooked branch that thins, swells at
 * its knots and forks, and is lashed on with cord.
 */
const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);

interface Branch {
  color: Color;
  /** Radius at the thick end and at the thin one (m). */
  from: number;
  to: number;
  sides?: number;
  /** How far it wanders off its line, as a share of its length. */
  crooked?: number;
  /** Side twigs, and how long they are (m). */
  forks?: number;
  twig?: number;
}

/** A crooked branch through `points`, thickest at the first. Returns the line it really takes. */
export function branch(
  b: Builder,
  rng: Rng,
  points: readonly Vector3[],
  o: Branch,
): CatmullRomCurve3 {
  const { color, from, to, sides = 6, crooked = 0.035, forks = 0, twig = 0.16 } = o;
  const long = points.reduce((sum, p, i) => sum + (i ? p.distanceTo(points[i - 1]!) : 0), 0);
  // It bends where it was joined, and once more between.
  const bent = points.flatMap((p, i) => {
    const next = points[i + 1];
    if (!next) return [p];
    const off = V(rng.float(-1, 1), rng.float(-0.6, 0.6), rng.float(-1, 1));
    return [
      p,
      p
        .clone()
        .lerp(next, rng.float(0.4, 0.6))
        .addScaledVector(off, crooked * long),
    ];
  });
  const line = new CatmullRomCurve3(bent, false, 'centripetal');
  // Plain ones draw the same numbers from `rng`, so that both versions are the same figure.
  const steps = b.plain
    ? Math.max(2, Math.min(4, Math.round(long / 0.3)))
    : Math.max(4, Math.min(12, Math.round(long / 0.11)));
  const knot = rng.float(0, 6.28);
  const radius = (t: number) =>
    (from + (to - from) * t ** 0.85) * (1 + 0.16 * Math.sin(t * 15 + knot) ** 3);
  const stops: TubeStop[] = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return {
      at: line.getPoint(t),
      radius: radius(t),
      color: color.clone().multiplyScalar(0.86 + 0.24 * t + 0.1 * Math.sin(t * 9 + knot)),
    };
  });
  // Snapped, not sawn: it ends in a splinter.
  const tip = stops.at(-1)!;
  if (!b.plain)
    stops.push({
      at: tip.at.clone().addScaledVector(line.getTangent(1), Math.max(0.012, to * 2.4)),
      radius: to * 0.12,
      color: tip.color.clone().multiplyScalar(1.2),
    });
  tube(b, stops, b.plain ? 3 : sides, (a, k) => 1 + 0.12 * Math.sin(a * 3 + k));
  for (let i = 0; i < forks; i++) {
    const t = 0.35 + (0.55 * (i + rng.float(0.2, 0.8))) / forks;
    const at = line.getPoint(t);
    const along = line.getTangent(t);
    const side = V(rng.float(-1, 1), rng.float(-0.2, 1), rng.float(-1, 1)).cross(along).normalize();
    const end = at
      .clone()
      .addScaledVector(along, twig * rng.float(0.5, 0.9))
      .addScaledVector(side, twig * rng.float(0.45, 0.85));
    if (b.plain && i) continue;
    const mid = at
      .clone()
      .lerp(end, 0.45)
      .addScaledVector(along, twig * 0.16);
    tube(
      b,
      [
        { at, radius: radius(t) * 0.75, color },
        { at: mid, radius: radius(t) * 0.42, color },
        { at: end, radius: radius(t) * 0.1, color: color.clone().multiplyScalar(1.2) },
      ],
      b.plain ? 3 : 4,
    );
  }
  return line;
}

/** Cord wound round a joint at `at`, across `along`, its ends hanging loose. */
export function binding(
  b: Builder,
  rng: Rng,
  at: Vector3,
  along: Vector3,
  r: number,
  color: Color,
  turns = 4,
): void {
  const dir = along.clone().normalize();
  const wide = r * 0.36;
  const stops: TubeStop[] = [];
  for (let i = 0; i <= turns * 2; i++) {
    const deep = i % 2 === 0;
    stops.push({
      at: at.clone().addScaledVector(dir, (i - turns) * wide),
      radius: r * (deep ? 0.98 : 1.2) * (i === 0 || i === turns * 2 ? 0.8 : 1),
      color: color.clone().multiplyScalar(deep ? 0.55 : 1),
    });
  }
  if (b.plain) tube(b, [stops[0]!, stops.at(-1)!], 4);
  else tube(b, stops, 7, (a) => 1 + 0.06 * Math.sin(a * 2 + 1));
  for (let i = 0; i < 2; i++) {
    const a = rng.float(0, 6.28);
    const out = V(Math.cos(a) * r, 0, Math.sin(a) * r).add(at);
    const long = r * rng.float(2.5, 5);
    if (b.plain) continue;
    tube(
      b,
      [
        { at: out, radius: r * 0.13, color },
        {
          at: out.clone().add(V(Math.cos(a) * r * 0.5, -long * 0.5, Math.sin(a) * r * 0.5)),
          radius: r * 0.12,
          color,
        },
        {
          at: out.clone().add(V(Math.cos(a) * r * 0.2, -long, Math.sin(a) * r * 0.3)),
          radius: r * 0.07,
          color,
        },
      ],
      3,
    );
  }
}

/** A torn strip of cloth hanging from `at`, `long` metres, narrowing into rags. */
export function scrap(
  b: Builder,
  rng: Rng,
  at: Vector3,
  long: number,
  wide: number,
  color: Color,
  uv: number,
): void {
  const from = b.count;
  const [cols, rows] = [2, b.plain ? 2 : 5];
  const turn = rng.float(0, 3.14);
  const sway = rng.float(0, 6.28);
  const shorter = [rng.float(0.7, 1), 1, rng.float(0.62, 0.95)];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const v = (j / rows) * shorter[i]!;
      const a = turn + 0.9 * v;
      const w = (i / cols - 0.5) * wide * (0.45 + 0.8 * Math.sin(Math.PI * (0.2 + 0.62 * v)));
      const ripple = 0.16 * wide * Math.sin(v * 6 + sway + i);
      b.vertex(
        V(
          at.x + w * Math.cos(a) - ripple * Math.sin(a),
          at.y - v * long,
          at.z + w * Math.sin(a) + ripple * Math.cos(a),
        ),
        V(0, 0, 1),
        color.clone().multiplyScalar(1.05 - 0.4 * v + 0.12 * Math.sin(i * 2 + j)),
        uv,
        uv,
      );
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const o = from + j * (cols + 1) + i;
      b.quad(o, o + cols + 1, o + cols + 2, o + 1);
    }
  b.smoothNormals(from);
}
