import { createRng } from '@fch/shared';
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Points,
  PointsMaterial,
  type SpotLight,
  Vector3,
} from 'three';

/**
 * Dust motes drifting in a spot light's beam. Particles live in the light's
 * cone (in a local frame along the beam) and are re-seeded when they drift out.
 */
export class DustMotes {
  readonly points: Points;
  private readonly local: Float32Array;
  private readonly world: Float32Array;
  private readonly material: PointsMaterial;
  private readonly rng = createRng('dust');
  private readonly count: number;

  constructor(count = 220) {
    this.count = count;
    this.local = new Float32Array(count * 3);
    this.world = new Float32Array(count * 3);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(this.world, 3));
    this.material = new PointsMaterial({
      color: 0xfff1dd,
      size: 0.025,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    this.points = new Points(geo, this.material);
    this.points.frustumCulled = false;
    for (let i = 0; i < count; i++) this.seed(i, 1, 0.3, true);
  }

  /** Place particle i somewhere in a cone of `range` metres and half-angle `angle`. */
  private seed(i: number, range: number, angle: number, anywhere: boolean): void {
    const d = anywhere ? this.rng.float(0.4, range) : this.rng.float(0.4, range * 0.3);
    const r = Math.tan(angle) * d * Math.sqrt(this.rng.float(0, 1));
    const a = this.rng.float(0, Math.PI * 2);
    this.local.set([Math.cos(a) * r, Math.sin(a) * r, d], i * 3);
  }

  update(light: SpotLight, density: number, dt: number, time: number): void {
    this.points.visible = light.visible && density > 0;
    if (!this.points.visible) return;
    this.material.opacity = 0.6 * Math.min(1, density);
    const range = Math.min(light.distance || 10, 10);
    const origin = light.getWorldPosition(new Vector3());
    const forward = light.target.getWorldPosition(new Vector3()).sub(origin).normalize();
    const right = new Vector3().crossVectors(forward, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(right, forward);
    const shown = Math.floor(this.count * Math.min(1, density));
    for (let i = 0; i < this.count; i++) {
      const o = i * 3;
      // Slow Brownian-ish drift.
      this.local[o]! += Math.sin(time * 0.7 + i) * 0.02 * dt;
      this.local[o + 1]! += (Math.cos(time * 0.5 + i * 1.3) * 0.02 - 0.01) * dt;
      const x = this.local[o]!;
      const y = this.local[o + 1]!;
      const z = this.local[o + 2]!;
      if (z > range || Math.hypot(x, y) > Math.tan(light.angle) * z)
        this.seed(i, range, light.angle, false);
      const p = i < shown ? 1 : 0;
      this.world[o] = (origin.x + right.x * x + up.x * y + forward.x * z) * p;
      this.world[o + 1] = (origin.y + right.y * x + up.y * y + forward.y * z) * p - (1 - p) * 1000;
      this.world[o + 2] = (origin.z + right.z * x + up.z * y + forward.z * z) * p;
    }
    this.points.geometry.attributes.position!.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
