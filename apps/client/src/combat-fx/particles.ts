/**
 * Pooled particles for combat (#40): blood droplets, sparks and embers. One `InstancedMesh` per
 * pool with a fixed capacity, allocated at load; spawning overwrites the oldest particle when the
 * pool is full. The per-frame update writes instance matrices in place and allocates nothing.
 *
 * Each particle is a camera-facing quad stretched along its motion (a streak, not a square), so
 * fast droplets and sparks read as motion-blurred at any frame rate.
 *
 * A particle can also have a smallest size on the screen (`minPx`, CSS px, #251): at a phone's
 * size and the follow camera's distance a 3 cm droplet is two pixels, so the quad grows to that
 * floor wherever its own size would draw smaller.
 */
import {
  type Camera,
  type PerspectiveCamera,
  type Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  PlaneGeometry,
  Vector3,
} from 'three';

export interface ParticleSpawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds it lives. */
  life: number;
  /** Width of the quad (m). */
  size: number;
  /** Seconds of motion the streak spans. */
  stretch: number;
  /** Linear colour. */
  color: Color;
  /** Its smallest width on the screen (CSS px); 0 or absent: its world size only. */
  minPx?: number;
  /** Seconds before it appears and starts moving (0 or absent: at once). */
  delay?: number;
  /** Its least length as a multiple of its width (a streak that reads at its floor); 1: none. */
  aspect?: number;
  /** Drawn this much nearer to the camera besides the pool's own (`ParticlePoolOptions.nearer`, m). */
  nearer?: number;
}

export interface ParticlePoolOptions {
  capacity: number;
  /** Downward acceleration (m/s²). */
  gravity: number;
  /** Fraction of velocity kept per second (air drag). */
  drag: number;
  /**
   * How a particle fades: `SHRINK` (normal blending: it gets smaller, then is gone), `DIM`
   * (additive: its colour falls to black), `PUFF` (a mist: it swells quickly, then thins away) or
   * `FLASH` (additive: a light that swells a little as it dies away quickly).
   */
  fade: 'SHRINK' | 'DIM' | 'PUFF' | 'FLASH';
  /** Ground height; a particle that reaches it dies (`onLand` sees where), or bounces. */
  groundAt?: (x: number, z: number) => number;
  bounce?: number;
  onLand?: (x: number, y: number, z: number) => void;
  /**
   * Drawn this much nearer to the camera (m), as large as where it is: clear of the skin it is on,
   * and still behind whoever stands in front of that.
   */
  nearer?: number;
}

const FIELDS = 17;
const PX = 0;
const PY = 1;
const PZ = 2;
const VX = 3;
const VY = 4;
const VZ = 5;
const AGE = 6;
const LIFE = 7;
const SIZE = 8;
const STRETCH = 9;
const R = 10;
const G = 11;
const B = 12;
const BOUNCED = 13;
const MIN_PX = 14;
const ASPECT = 15;
const NEARER = 16;

export class ParticlePool {
  readonly mesh: InstancedMesh;
  private readonly data: Float32Array;
  private readonly options: ParticlePoolOptions;
  private live = 0;
  /** Next slot to overwrite once the pool is full (oldest first). */
  private cursor = 0;
  private readonly camPos = new Vector3();
  private readonly camUp = new Vector3();

  constructor(material: Material, options: ParticlePoolOptions) {
    this.options = options;
    this.data = new Float32Array(options.capacity * FIELDS);
    const quad = new PlaneGeometry(1, 1);
    this.mesh = new InstancedMesh(quad, material, options.capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor = new InstancedBufferAttribute(
      new Float32Array(options.capacity * 3),
      3,
    ).setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.count = 0;
  }

  get count(): number {
    return this.live;
  }

  spawn(p: ParticleSpawn): void {
    const cap = this.options.capacity;
    let slot: number;
    if (this.live < cap) {
      slot = this.live++;
    } else {
      slot = this.cursor;
      this.cursor = (this.cursor + 1) % cap;
    }
    const d = this.data;
    const o = slot * FIELDS;
    d[o + PX] = p.x;
    d[o + PY] = p.y;
    d[o + PZ] = p.z;
    d[o + VX] = p.vx;
    d[o + VY] = p.vy;
    d[o + VZ] = p.vz;
    d[o + AGE] = -Math.max(0, p.delay ?? 0);
    d[o + LIFE] = Math.max(0.01, p.life);
    d[o + SIZE] = p.size;
    d[o + STRETCH] = p.stretch;
    d[o + R] = p.color.r;
    d[o + G] = p.color.g;
    d[o + B] = p.color.b;
    d[o + BOUNCED] = 0;
    d[o + MIN_PX] = p.minPx ?? 0;
    d[o + ASPECT] = p.aspect ?? 1;
    d[o + NEARER] = p.nearer ?? 0;
  }

  clear(): void {
    this.live = 0;
    this.cursor = 0;
    this.mesh.count = 0;
  }

  /**
   * Advance and draw. `screenHeight` is the view's height in CSS px, for the particles' smallest
   * on-screen size (0: no floor).
   */
  update(dt: number, camera: Camera, screenHeight = 0): void {
    const { gravity, drag, fade, groundAt, onLand } = this.options;
    const bounce = this.options.bounce ?? 0;
    const nearer = this.options.nearer ?? 0;
    const d = this.data;
    const keep = Math.pow(drag, dt);
    let i = 0;
    while (i < this.live) {
      const o = i * FIELDS;
      d[o + AGE]! += dt;
      if (d[o + AGE]! >= d[o + LIFE]!) {
        this.removeAt(i);
        continue;
      }
      // Not out yet (a delayed spawn): it waits where it was spawned.
      if (d[o + AGE]! < 0) {
        i++;
        continue;
      }
      d[o + VY]! -= gravity * dt;
      d[o + VX]! *= keep;
      d[o + VY]! *= keep;
      d[o + VZ]! *= keep;
      d[o + PX]! += d[o + VX]! * dt;
      d[o + PY]! += d[o + VY]! * dt;
      d[o + PZ]! += d[o + VZ]! * dt;
      if (groundAt && d[o + VY]! < 0) {
        const ground = groundAt(d[o + PX]!, d[o + PZ]!);
        if (d[o + PY]! <= ground) {
          if (bounce > 0 && d[o + BOUNCED] === 0) {
            d[o + BOUNCED] = 1;
            d[o + PY] = ground;
            d[o + VY] = -d[o + VY]! * bounce;
            d[o + VX]! *= 0.5;
            d[o + VZ]! *= 0.5;
          } else {
            onLand?.(d[o + PX]!, ground, d[o + PZ]!);
            this.removeAt(i);
            continue;
          }
        }
      }
      i++;
    }
    this.mesh.count = this.live;
    if (this.live === 0) return;
    camera.getWorldPosition(this.camPos);
    this.camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const c = this.mesh.instanceColor!.array as Float32Array;
    // World size of one CSS pixel per metre from the camera (a perspective view only).
    const persp = camera as PerspectiveCamera;
    const perPx =
      persp.isPerspectiveCamera && screenHeight > 0
        ? (2 * Math.tan((persp.fov * Math.PI) / 360)) / (persp.zoom * screenHeight)
        : 0;
    for (let k = 0; k < this.live; k++) {
      const o = k * FIELDS;
      if (d[o + AGE]! < 0) {
        m.fill(0, k * 16, k * 16 + 16);
        continue;
      }
      const t = d[o + AGE]! / d[o + LIFE]!;
      const px = d[o + PX]!;
      const py = d[o + PY]!;
      const pz = d[o + PZ]!;
      // Towards the camera (the quad's normal).
      let nx = this.camPos.x - px;
      let ny = this.camPos.y - py;
      let nz = this.camPos.z - pz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // Velocity across the view: the streak's long axis.
      const vx = d[o + VX]!;
      const vy = d[o + VY]!;
      const vz = d[o + VZ]!;
      const along = vx * nx + vy * ny + vz * nz;
      let ux = vx - nx * along;
      let uy = vy - ny * along;
      let uz = vz - nz * along;
      let speed = Math.hypot(ux, uy, uz);
      if (speed < 1e-4) {
        ux = this.camUp.x;
        uy = this.camUp.y;
        uz = this.camUp.z;
        speed = 0;
      } else {
        ux /= speed;
        uy /= speed;
        uz /= speed;
      }
      // Side = up × normal.
      const sx = uy * nz - uz * ny;
      const sy = uz * nx - ux * nz;
      const sz = ux * ny - uy * nx;
      const shrink =
        fade === 'SHRINK'
          ? 1 - t * t * t
          : fade === 'PUFF'
            ? (0.45 + 1.1 * Math.sqrt(t)) * (1 - t * t)
            : fade === 'FLASH'
              ? 0.7 + 0.3 * Math.sqrt(t)
              : 1;
      const by = Math.min(nearer + d[o + NEARER]!, nl / 2);
      const w = Math.max(d[o + SIZE]!, d[o + MIN_PX]! * perPx * nl) * shrink * (1 - by / nl);
      const len = Math.max(w * d[o + ASPECT]!, w + speed * d[o + STRETCH]! * shrink);
      const e = k * 16;
      m[e] = sx * w;
      m[e + 1] = sy * w;
      m[e + 2] = sz * w;
      m[e + 3] = 0;
      m[e + 4] = ux * len;
      m[e + 5] = uy * len;
      m[e + 6] = uz * len;
      m[e + 7] = 0;
      m[e + 8] = nx * w;
      m[e + 9] = ny * w;
      m[e + 10] = nz * w;
      m[e + 11] = 0;
      m[e + 12] = px + nx * by;
      m[e + 13] = py + ny * by;
      m[e + 14] = pz + nz * by;
      m[e + 15] = 1;
      const dim = fade === 'DIM' || fade === 'FLASH' ? (1 - t) * (1 - t) : 1;
      c[k * 3] = d[o + R]! * dim;
      c[k * 3 + 1] = d[o + G]! * dim;
      c[k * 3 + 2] = d[o + B]! * dim;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
  }

  private removeAt(i: number): void {
    const last = this.live - 1;
    if (i !== last) this.data.copyWithin(i * FIELDS, last * FIELDS, last * FIELDS + FIELDS);
    this.live = last;
    if (this.cursor > this.live) this.cursor = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
