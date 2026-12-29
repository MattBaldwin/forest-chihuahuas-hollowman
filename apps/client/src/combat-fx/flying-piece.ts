/**
 * A severed part in the air and on the ground (#40, #310). It flies, turning, and touches down
 * with whatever point of it is lowest. A limb then tips over on to its long side and lies there;
 * only a round part springs back.
 * (It stopped as it came down before, on its cut end: an arm stood up out of the grass like a
 * stake until it was cleared away.)
 *
 * It comes to lie across the view: an arm that pointed away from the camera was drawn so short that it
 * seemed to stand on its blood, though it lay flat. And it has a shade of its own underneath.
 *
 * A few outermost points stand for its shape, found once as it comes off. Allocates nothing
 * while it moves.
 */
import { type Group, type Mesh, Quaternion, Vector3 } from 'three';
import type { Footprint } from '../engine/contact-shadows';

const GRAVITY = 9.8;
/** Slower than this (m/s, down) it stays down; else it springs back by these shares. */
const STAYS = 1.2;
const SPRINGS = 0.25;
const DRAGS = 0.45;
const SPINS_ON = 0.3;
/** A part this much longer than it is wide has a side to lie on (a booted leg: 1.39; a head: 1.29). */
const LONG = 1.35;
/** How fast one on its end topples (rad/s²), and how fast at most (rad/s). */
const TOPPLES = 90;
const TOPPLES_AT_MOST = 12;
/** One that slides on as it lies down loses this share of its pace a second (1/s). */
const GRIPS = 14;
/** It may lie this far off square to the look (rad), and swings there this fast as it topples (rad/s). */
const OFF_SQUARE = 0.6;
const SWINGS = 9;

/** The directions its outermost points are taken in: evenly over the faces of a cube. */
const STEPS = [-2, -1, 0, 1, 2];
const OUTWARDS: readonly Vector3[] = STEPS.flatMap((x) =>
  STEPS.flatMap((y) => STEPS.map((z) => new Vector3(x, y, z))),
)
  .filter((d) => Math.max(Math.abs(d.x), Math.abs(d.y), Math.abs(d.z)) === 2)
  .map((d) => d.normalize());

const p = new Vector3();
const axis = new Vector3();
const long = new Vector3();
const q = new Quaternion();
/** The lie of the ground is taken this far to either side (m). */
const ASIDE = 0.15;

export class FlyingPiece {
  readonly group: Group;
  age = 0;
  resting = false;
  private readonly v: Vector3;
  private readonly spin: Vector3;
  /** Its outermost points (in the group's space). */
  private readonly hull: Vector3[] = [];
  /** Of a long part, the ways it is longest and next longest: both lie over the ground. */
  private readonly length: Vector3 | null = null;
  private readonly width = new Vector3();
  /** Straight out of the ground under it. */
  private readonly out = new Vector3(0, 1, 0);
  /** Half its length and half its width as it lies (m). */
  private readonly half = [0.1, 0.1];
  private down = false;
  private topples = 0;

  constructor(group: Group, v: Vector3, spin: Vector3) {
    this.group = group;
    this.v = v;
    this.spin = spin;
    const most = OUTWARDS.map(() => -Infinity);
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = new Vector3(-Infinity, -Infinity, -Infinity);
    for (const child of group.children) {
      const mesh = child as Mesh;
      const at = mesh.isMesh ? mesh.geometry.getAttribute('position') : undefined;
      if (!at) continue;
      if (mesh.matrixAutoUpdate) mesh.updateMatrix();
      for (let i = 0; i < at.count; i++) {
        p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrix);
        low.min(p);
        high.max(p);
        OUTWARDS.forEach((d, k) => {
          const out = p.dot(d);
          if (out <= most[k]!) return;
          most[k] = out;
          (this.hull[k] ??= new Vector3()).copy(p);
        });
      }
    }
    const size = high.sub(low);
    const [a, b, c] = [size.x, size.y, size.z];
    const longest = Math.max(a, b, c);
    const next = a + b + c - longest - Math.min(a, b, c);
    if (Number.isFinite(longest)) {
      this.half[0] = longest / 2;
      this.half[1] = next / 2;
    }
    if (this.hull.length > 0 && longest > next * LONG) {
      const only = (n: number) => new Vector3(+(a === n), +(b === n), +(c === n));
      this.length = only(longest);
      this.width.copy(only(next));
    }
  }

  /** How the ground under it slopes. */
  private feel(groundAt: (x: number, z: number) => number): void {
    const { x, z } = this.group.position;
    const dx = groundAt(x - ASIDE, z) - groundAt(x + ASIDE, z);
    const dz = groundAt(x, z - ASIDE) - groundAt(x, z + ASIDE);
    if (Number.isFinite(dx) && Number.isFinite(dz)) this.out.set(dx, 2 * ASIDE, dz).normalize();
  }

  /** How far its lowest point over the slope is above its origin (m; negative: below it). */
  private lowest(): number {
    const { group, hull, out } = this;
    let low = hull.length > 0 ? Infinity : 0;
    for (const h of hull) {
      p.copy(h).multiply(group.scale).applyQuaternion(group.quaternion);
      low = Math.min(low, p.dot(out) / out.y);
    }
    return low;
  }

  /** Where its shade lies on the ground under it. */
  footprint(out: Footprint, groundAt: (x: number, z: number) => number): Footprint {
    const { group, half } = this;
    // (Its origin is the joint it came off at: the middle of it is what has a shade.)
    p.set(0, 0, 0);
    for (const h of this.hull) p.add(h);
    p.multiplyScalar(1 / Math.max(1, this.hull.length)).multiply(group.scale);
    p.applyQuaternion(group.quaternion).add(group.position);
    const ground = groundAt(p.x, p.z);
    long.copy(this.length ?? this.width).applyQuaternion(group.quaternion);
    const flat = Math.hypot(long.x, long.z);
    const size = Math.abs(group.scale.x);
    out.x = p.x;
    out.z = p.z;
    out.ground = ground;
    out.radius = Math.max(0.05, half[1]! * size);
    out.long = this.length ? 1 + (half[0]! / half[1]! - 1) * flat : 1;
    out.alongX = flat > 1e-3 ? long.x / flat : 0;
    out.alongZ = flat > 1e-3 ? long.z / flat : 1;
    out.height = Math.max(0, group.position.y + this.lowest() - ground);
    out.shown = 1;
    return out;
  }

  /** One frame on, seen from `eye`. True as it strikes the ground and springs back. */
  update(dt: number, groundAt: (x: number, z: number) => number, eye?: Vector3): boolean {
    this.age += dt;
    if (this.resting) return false;
    const { group, v, spin } = this;
    const at = group.position;
    if (this.down) {
      const slows = Math.exp(-GRIPS * dt);
      v.x *= slows;
      v.z *= slows;
      at.x += v.x * dt;
      at.z += v.z * dt;
      this.feel(groundAt);
      const square = !eye || this.square(eye, dt);
      const lies = this.topple(dt) && square;
      const ground = groundAt(at.x, at.z);
      if (Number.isFinite(ground)) at.y = ground - this.lowest();
      this.resting = lies && Math.hypot(v.x, v.z) < 0.05;
      return false;
    }
    v.y -= GRAVITY * dt;
    at.addScaledVector(v, dt);
    group.rotation.x += spin.x * dt;
    group.rotation.y += spin.y * dt;
    group.rotation.z += spin.z * dt;
    const ground = groundAt(at.x, at.z);
    if (!Number.isFinite(ground)) return false;
    this.feel(groundAt);
    const low = this.lowest();
    if (at.y + low >= ground) return false;
    at.y = ground - low;
    // On its way up again, an end that turns down only pushes it off.
    if (v.y >= 0) return false;
    // A limb that springs up hangs there upright, and looks as if it stood (#372).
    if (this.length) {
      this.down = true;
      v.x *= DRAGS;
      v.z *= DRAGS;
      return true;
    }
    if (-v.y < STAYS) {
      this.down = true;
      return false;
    }
    v.y *= -SPRINGS;
    v.x *= DRAGS;
    v.z *= DRAGS;
    spin.multiplyScalar(SPINS_ON);
    return true;
  }

  /** Swing it round towards square to the look from `eye`. True once it is near enough. */
  private square(eye: Vector3, dt: number): boolean {
    if (!this.length) return true;
    const { position, quaternion } = this.group;
    const lx = position.x - eye.x;
    const lz = position.z - eye.z;
    long.copy(this.length).applyQuaternion(quaternion);
    // The angle between its length and the look on the ground, either end first: a quarter turn is square.
    let along = Math.atan2(long.x * lz - long.z * lx, long.x * lx + long.z * lz);
    if (along > Math.PI / 2) along -= Math.PI;
    if (along < -Math.PI / 2) along += Math.PI;
    const short = Math.PI / 2 - OFF_SQUARE - Math.abs(along);
    if (short <= 1e-3) return true;
    const by = Math.min(short, SWINGS * dt);
    quaternion.premultiply(q.setFromAxisAngle(this.out, along < 0 ? -by : by));
    return short <= by;
  }

  /** Turn it down on to its long, flat side, faster as it goes. True once it lies. */
  private topple(dt: number): boolean {
    if (!this.length) return true;
    const { out } = this;
    const { quaternion } = this.group;
    this.topples = Math.min(TOPPLES_AT_MOST, this.topples + TOPPLES * dt);
    const most = this.topples * dt;
    long.copy(this.length).applyQuaternion(quaternion);
    if (long.dot(out) < 0) long.negate();
    const falls = Math.asin(Math.min(1, long.dot(out)));
    if (falls > 1e-3) {
      axis.crossVectors(out, long);
      // Bolt upright, it may fall any way.
      if (axis.lengthSq() < 1e-6) axis.set(1, 0, 0);
      quaternion.premultiply(q.setFromAxisAngle(axis.normalize(), Math.min(falls, most)));
      long.copy(this.length).applyQuaternion(quaternion);
    }
    // ... and rolls about its length, off its edge: a leg on its heel turns on its side.
    axis.copy(this.width).applyQuaternion(quaternion);
    if (axis.dot(out) < 0) axis.negate();
    const rolls = Math.asin(Math.min(1, axis.dot(out)));
    if (rolls > 1e-3) {
      if (axis.crossVectors(out, axis).dot(long) < 0) long.negate();
      quaternion.premultiply(q.setFromAxisAngle(long.normalize(), Math.min(rolls, most)));
    }
    return falls <= 1e-3 && rolls <= 2e-2;
  }
}
