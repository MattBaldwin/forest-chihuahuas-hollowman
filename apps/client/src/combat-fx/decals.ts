/**
 * Pooled ground decals (#40): blood splats under a hit and pools spreading under a body. One
 * `InstancedMesh`, a fixed ring of slots allocated at load; the oldest splat gives way to a new
 * one. Each lies on the terrain's slope, grows in, stays a while and shrinks away. A wet, glossy
 * PBR surface (normal-mapped rim, low roughness) so the flashlight and moon catch it.
 */
import {
  type Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from 'three';

export interface DecalPoolOptions {
  capacity: number;
  groundAt: (x: number, z: number) => number;
  /** Seconds a decal stays at full size before it shrinks away. */
  lifeSeconds: number;
}

const FADE_SECONDS = 3;
const FIELDS = 10;
const X = 0;
const Y = 1;
const Z = 2;
const YAW = 3;
const RADIUS = 4;
const AGE = 5;
const GROW = 6;
const DELAY = 7;
const ACTIVE = 8;
const LONG = 9;

export class DecalPool {
  readonly mesh: InstancedMesh;
  private readonly data: Float32Array;
  private readonly normals: Float32Array;
  private readonly options: DecalPoolOptions;
  private cursor = 0;
  private active = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly qYaw = new Quaternion();
  private readonly up = new Vector3(0, 1, 0);
  private readonly n = new Vector3();
  private readonly p = new Vector3();
  private readonly s = new Vector3();

  constructor(material: Material, options: DecalPoolOptions) {
    this.options = options;
    this.data = new Float32Array(options.capacity * FIELDS);
    this.normals = new Float32Array(options.capacity * 3);
    const plane = new PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    this.mesh = new InstancedMesh(plane, material, options.capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = new InstancedBufferAttribute(
      new Float32Array(options.capacity * 3),
      3,
    ).setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    // Lying on the ground, first in the see-through pass: before a faded body's depth twin
    // (character-view.ts), so blood under a ghost still shows through it.
    this.mesh.renderOrder = -2;
    this.mesh.count = options.capacity;
    for (let i = 0; i < options.capacity; i++) this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
  }

  /** Decals showing now. */
  get count(): number {
    return this.active;
  }

  /**
   * Lay a decal of `radius` m at (x, z), growing in over `growSeconds` after `delay` seconds
   * (a pool spreads; a splat lands at once). `long`: so many times as long along `yaw` as across it.
   * Its number, for `moveUnseen`; -1 without one.
   */
  add(
    x: number,
    z: number,
    radius: number,
    color: Color,
    yaw: number,
    growSeconds = 0.12,
    delay = 0,
    long = 1,
  ): number {
    if (!(radius > 0)) return -1;
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.options.capacity;
    const d = this.data;
    const o = i * FIELDS;
    if (d[o + ACTIVE] === 0) this.active++;
    this.lay(i, x, z);
    d[o + YAW] = yaw;
    d[o + RADIUS] = radius;
    d[o + AGE] = 0;
    d[o + GROW] = Math.max(0.01, growSeconds);
    d[o + DELAY] = delay;
    d[o + ACTIVE] = 1;
    d[o + LONG] = long;
    this.mesh.setColorAt(i, color);
    this.mesh.instanceColor!.needsUpdate = true;
    return i;
  }

  /** Moves the decal `add` gave this number, as long as it is not to be seen yet. */
  moveUnseen(i: number, x: number, z: number): void {
    const o = i * FIELDS;
    if (this.data[o + ACTIVE] === 1 && this.data[o + AGE]! < this.data[o + DELAY]!)
      this.lay(i, x, z);
  }

  private lay(i: number, x: number, z: number): void {
    const d = this.data;
    const o = i * FIELDS;
    d[o + X] = x;
    d[o + Y] = this.options.groundAt(x, z);
    d[o + Z] = z;
    // The slope's normal, from the ground either side.
    const e = 0.3;
    const hx = this.options.groundAt(x + e, z) - this.options.groundAt(x - e, z);
    const hz = this.options.groundAt(x, z + e) - this.options.groundAt(x, z - e);
    this.n.set(-hx, 2 * e, -hz).normalize();
    this.normals[i * 3] = this.n.x;
    this.normals[i * 3 + 1] = this.n.y;
    this.normals[i * 3 + 2] = this.n.z;
  }

  clear(): void {
    this.data.fill(0);
    this.active = 0;
    for (let i = 0; i < this.options.capacity; i++)
      this.mesh.setMatrixAt(i, this.m.makeScale(0, 0, 0));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt: number): void {
    const d = this.data;
    const life = this.options.lifeSeconds;
    let changed = false;
    for (let i = 0; i < this.options.capacity; i++) {
      const o = i * FIELDS;
      if (d[o + ACTIVE] === 0) continue;
      const before = d[o + AGE]!;
      d[o + AGE] = before + dt;
      const age = d[o + AGE]! - d[o + DELAY]!;
      const grow = d[o + GROW]!;
      let k: number;
      if (age < 0) k = 0;
      else if (age < grow) k = 1 - (1 - age / grow) ** 3;
      else if (age < grow + life) {
        // Settled: nothing to write after the frame it finished growing.
        if (before - d[o + DELAY]! >= grow) continue;
        k = 1;
      } else if (age < grow + life + FADE_SECONDS) k = 1 - (age - grow - life) / FADE_SECONDS;
      else {
        d[o + ACTIVE] = 0;
        this.active--;
        k = 0;
      }
      const r = d[o + RADIUS]! * 2 * k;
      this.n.set(this.normals[i * 3]!, this.normals[i * 3 + 1]!, this.normals[i * 3 + 2]!);
      this.q.setFromUnitVectors(this.up, this.n);
      this.qYaw.setFromAxisAngle(this.up, d[o + YAW]!);
      this.q.multiply(this.qYaw);
      this.p.set(d[o + X]!, d[o + Y]! + 0.012, d[o + Z]!);
      this.s.set(r, 1, r * d[o + LONG]!);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      changed = true;
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
