/**
 * The benchmark's scripted camera path (#156). Pure maths over the generated world, so it is the
 * same on every device and in CI, and unit tested without WebGL.
 *
 *   0–10 s   orbit the camp at 14 m, looking at the players and their chihuahuas;
 *   10–50 s  fly out along the first trail at head height through rings 1, 2 and 3 (the fog
 *            thickens and changes hue ring by ring, vegetation streams in);
 *   50–60 s  push in on the Hollowman, standing beside the trail in ring 3.
 *
 * `BENCH_VIEWS` are fixed poses on that path for CI's deterministic counters: the camp and one
 * forest spot in each of rings 1–3.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface CameraPose {
  position: Vec3;
  target: Vec3;
}

export interface BenchWorld {
  /** The trail to fly along, camp first. */
  trail: readonly { x: number; z: number }[];
  heightAt(x: number, z: number): number;
}

export const BENCH_DURATION_S = 60;
/** Seconds round the camp; then the flight along the trail. */
export const ORBIT_END = 10;
const FLIGHT_END = 50;
const ORBIT_RADIUS = 14;
const ORBIT_HEIGHT = 5;
/** Eye height above the ground while flying the trail. */
const EYE_HEIGHT = 2.8;
const LOOK_AHEAD = 25;
/** How far out (from the camp) the flight ends: the middle of ring 3. */
export const FLIGHT_END_RADIUS = 585;
/** Ring radii of the CI forest viewpoints: the middle of rings 1, 2 and 3. */
export const VIEW_RADII = { ring1: 120, ring2: 340, ring3: 585 } as const;

export const BENCH_VIEWS = ['camp', 'ring1', 'ring2', 'ring3'] as const;
export type BenchView = (typeof BENCH_VIEWS)[number];

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** A polyline measured by arc length. */
class Polyline {
  readonly points: readonly { x: number; z: number }[];
  readonly lengths: number[] = [0];

  constructor(points: readonly { x: number; z: number }[]) {
    if (points.length < 2) throw new Error('The benchmark needs a trail of at least 2 points');
    this.points = points;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!;
      const b = points[i]!;
      this.lengths.push(this.lengths[i - 1]! + Math.hypot(b.x - a.x, b.z - a.z));
    }
  }

  get length(): number {
    return this.lengths[this.lengths.length - 1]!;
  }

  /** Point at arc length `s` (clamped to the line). */
  at(s: number): { x: number; z: number } {
    const d = Math.min(Math.max(0, s), this.length);
    let i = 1;
    while (i < this.lengths.length - 1 && this.lengths[i]! < d) i++;
    const a = this.points[i - 1]!;
    const b = this.points[i]!;
    const seg = this.lengths[i]! - this.lengths[i - 1]!;
    const t = seg > 0 ? (d - this.lengths[i - 1]!) / seg : 0;
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) };
  }

  /**
   * Arc length where the line first reaches `radius` from the origin (or its end). A line that
   * starts beyond `radius` (trails start at the camp clearing's edge) reaches it at once.
   */
  distanceAtRadius(radius: number): number {
    const first = this.points[0]!;
    if (Math.hypot(first.x, first.z) >= radius) return 0;
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1]!;
      const b = this.points[i]!;
      const ra = Math.hypot(a.x, a.z);
      const rb = Math.hypot(b.x, b.z);
      if (ra <= radius && rb >= radius) {
        const t = rb > ra ? (radius - ra) / (rb - ra) : 0;
        return lerp(this.lengths[i - 1]!, this.lengths[i]!, t);
      }
    }
    return this.length;
  }
}

export class BenchPath {
  private readonly world: BenchWorld;
  private readonly line: Polyline;
  private readonly flightStart: number;
  private readonly flightEnd: number;
  /** Where the Hollowman stands (on the ground). */
  readonly hollowman: Vec3;
  /** Which way he faces (towards the approaching camera), radians about +y. */
  readonly hollowmanYaw: number;

  constructor(world: BenchWorld) {
    this.world = world;
    this.line = new Polyline(world.trail);
    this.flightStart = Math.min(this.line.distanceAtRadius(22), this.line.length);
    this.flightEnd = this.line.distanceAtRadius(FLIGHT_END_RADIUS);
    // 18 m past the end of the flight, 3 m to the side of the trail.
    const end = this.line.at(this.flightEnd);
    const ahead = this.line.at(this.flightEnd + 18);
    const dx = ahead.x - end.x;
    const dz = ahead.z - end.z;
    const len = Math.hypot(dx, dz) || 1;
    const hx = ahead.x + (-dz / len) * 3;
    const hz = ahead.z + (dx / len) * 3;
    this.hollowman = { x: hx, y: world.heightAt(hx, hz), z: hz };
    this.hollowmanYaw = Math.atan2(end.x - hx, end.z - hz);
  }

  private eye(p: { x: number; z: number }, height: number): Vec3 {
    return { x: p.x, y: this.world.heightAt(p.x, p.z) + height, z: p.z };
  }

  /** The camera at `t` seconds into the benchmark (clamped to its duration). */
  pose(t: number): CameraPose {
    const time = Math.min(Math.max(0, t), BENCH_DURATION_S);
    const h = this.world.heightAt;
    if (time < ORBIT_END) {
      const a = 0.25 * Math.PI + smooth(time / ORBIT_END) * 0.9 * Math.PI;
      const x = Math.cos(a) * ORBIT_RADIUS;
      const z = Math.sin(a) * ORBIT_RADIUS;
      return {
        position: { x, y: h(x, z) + ORBIT_HEIGHT, z },
        target: { x: 0, y: h(0, 0) + 1, z: 0 },
      };
    }
    if (time < FLIGHT_END) {
      const u = (time - ORBIT_END) / (FLIGHT_END - ORBIT_END);
      return this.flightPose(lerp(this.flightStart, this.flightEnd, u));
    }
    // Push in from 16 m to 5 m, looking at his face.
    const u = smooth((time - FLIGHT_END) / (BENCH_DURATION_S - FLIGHT_END));
    const from = this.line.at(this.flightEnd);
    const m = this.hollowman;
    const dx = from.x - m.x;
    const dz = from.z - m.z;
    const len = Math.hypot(dx, dz) || 1;
    const dist = lerp(16, 5, u);
    const p = { x: m.x + (dx / len) * dist, z: m.z + (dz / len) * dist };
    return { position: this.eye(p, 1.8), target: { x: m.x, y: m.y + 2.2, z: m.z } };
  }

  private flightPose(s: number): CameraPose {
    const p = this.line.at(s);
    const ahead = this.line.at(s + LOOK_AHEAD);
    return { position: this.eye(p, EYE_HEIGHT), target: this.eye(ahead, 2) };
  }

  /** A fixed CI viewpoint. */
  view(name: BenchView): CameraPose {
    if (name === 'camp') return this.pose(3);
    return this.flightPose(this.line.distanceAtRadius(VIEW_RADII[name]));
  }
}
