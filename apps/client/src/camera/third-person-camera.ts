import { type Object3D, PerspectiveCamera } from 'three';
import { damp } from '@fch/shared';
import { setActiveCamera } from './active-camera';
import { type CameraCollider, MeshCameraCollider } from './camera-collider';
import { smoothDistance, type Vec3 } from './camera-rig';

/** Camera tunables (agent-chosen starting values). */
export interface CameraConfig {
  /** Height of the orbit pivot above the character's feet. */
  pivotHeight: number;
  distance: number;
  shoulder: number;
  fov: number;
  aimDistance: number;
  aimShoulder: number;
  aimFov: number;
  /** Camera "sphere" radius kept clear of geometry. */
  collisionRadius: number;
  minDistance: number;
  /** Smoothing rates (1/s). */
  pullInRate: number;
  pushOutRate: number;
  aimRate: number;
  shoulderRate: number;
  /** Minimum clearance above the ground under the camera. */
  groundClearance: number;
}

export const DEFAULT_CAMERA: CameraConfig = {
  pivotHeight: 1.6,
  distance: 3.4,
  shoulder: 0.6,
  fov: 65,
  aimDistance: 1.7,
  aimShoulder: 0.5,
  aimFov: 42,
  collisionRadius: 0.25,
  minDistance: 0.35,
  pullInRate: 30,
  pushOutRate: 4,
  aimRate: 12,
  shoulderRate: 10,
  groundClearance: 0.2,
};

export interface CameraInput {
  /** Character feet position (interpolated). */
  focus: Vec3;
  yaw: number;
  pitch: number;
  aiming: boolean;
  /** +1 right shoulder, -1 left shoulder. */
  side: 1 | -1;
}

/**
 * Over-the-shoulder camera with smoothing, aim mode, shoulder swap and collision. Collision is a
 * sphere swept through a `CameraCollider`: in game, the local predictor's Rapier world
 * (`PhysicsCameraCollider`). The math follows `camera-rig.ts` but works on scalars, so a frame
 * allocates nothing.
 */
export class ThirdPersonCamera {
  readonly camera: PerspectiveCamera;
  readonly config: CameraConfig;
  private collider: CameraCollider | null = null;
  private currentDistance: number;
  private aimBlend = 0;
  private shoulderBlend = 1;
  /** The position `update` returns; reused every frame (copy it to keep it). */
  private readonly result: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(config: CameraConfig = DEFAULT_CAMERA, far = 300) {
    this.config = config;
    this.camera = new PerspectiveCamera(config.fov, 1, 0.05, far);
    // Yaw, then pitch, no roll: what lookAt along the view direction gives, set directly.
    this.camera.rotation.order = 'YXZ';
    this.currentDistance = config.distance;
  }

  /** Collide with this (null: nothing). */
  setCollider(collider: CameraCollider | null): void {
    this.collider = collider;
  }

  /**
   * Collide with these meshes through Three.js raycasts (`MeshCameraCollider`). For scenes
   * without a physics world; in game use `setCollider` with the predictor's world.
   */
  setCollidables(objects: Object3D[]): void {
    this.collider = objects.length ? new MeshCameraCollider(objects) : null;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Update the camera for this frame. Returns the final camera position (an object reused every
   * frame).
   */
  update(input: CameraInput, dt: number): Readonly<Vec3> {
    setActiveCamera(this.camera);
    const c = this.config;
    const collider = this.collider;
    this.aimBlend = damp(this.aimBlend, input.aiming ? 1 : 0, c.aimRate, dt);
    this.shoulderBlend = damp(this.shoulderBlend, input.side, c.shoulderRate, dt);
    const distance = c.distance + (c.aimDistance - c.distance) * this.aimBlend;
    const shoulderMag = c.shoulder + (c.aimShoulder - c.shoulder) * this.aimBlend;
    const fov = c.fov + (c.aimFov - c.fov) * this.aimBlend;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Pivot above the feet; right vector and look direction (see camera-rig.ts).
    const px = input.focus.x;
    const py = input.focus.y + c.pivotHeight;
    const pz = input.focus.z;
    const sinYaw = Math.sin(input.yaw);
    const cosYaw = Math.cos(input.yaw);
    const cosPitch = Math.cos(input.pitch);
    const rx = cosYaw;
    const rz = -sinYaw;
    const lx = -sinYaw * cosPitch;
    const ly = Math.sin(input.pitch);
    const lz = -cosYaw * cosPitch;

    // Sweep from the pivot (inside the character, always clear) out to the shoulder first, then
    // back along the boom, so walls beside the player also pull the camera in.
    const shoulder = shoulderMag * this.shoulderBlend;
    const side = Math.sign(shoulder);
    const sideLen = Math.abs(shoulder);
    let sideAllowed = sideLen;
    if (collider && sideLen > 1e-6) {
      const hit = collider.sweepSphere(
        px,
        py,
        pz,
        rx * side,
        0,
        rz * side,
        sideLen,
        c.collisionRadius,
      );
      if (hit !== null) sideAllowed = Math.min(sideLen, Math.max(0, hit));
    }
    const sx = px + rx * side * sideAllowed;
    const sz = pz + rz * side * sideAllowed;

    let allowed = distance;
    if (distance < 1e-6) {
      allowed = 0;
    } else if (collider) {
      const hit = collider.sweepSphere(sx, py, sz, -lx, -ly, -lz, distance, c.collisionRadius);
      if (hit !== null) allowed = Math.min(distance, Math.max(c.minDistance, hit));
    }
    this.currentDistance = Math.min(
      allowed,
      smoothDistance(this.currentDistance, allowed, dt, c.pullInRate, c.pushOutRate),
    );
    const pos = this.result;
    pos.x = sx - lx * this.currentDistance;
    pos.y = py - ly * this.currentDistance;
    pos.z = sz - lz * this.currentDistance;

    // Keep clear of the ground under the camera. Cast down from pivot height so
    // canopies above the player never count as "ground".
    if (collider) {
      const topY = Math.max(pos.y, py);
      const reach = topY - pos.y + c.groundClearance;
      const down = collider.castRay(pos.x, topY, pos.z, 0, -1, 0, reach);
      if (down !== null) pos.y = Math.max(pos.y, topY - down + c.groundClearance);
    }

    this.camera.position.set(pos.x, pos.y, pos.z);
    // Looking along (lx, ly, lz): the same orientation as lookAt(pos + look), without its
    // matrix → quaternion → Euler round trip each frame.
    this.camera.rotation.set(input.pitch, input.yaw, 0);
    return pos;
  }

  /**
   * Current distance from the shoulder point back to the camera. At `minDistance` the boom is
   * fully blocked: the camera holds there rather than entering the character's head.
   */
  get boomLength(): number {
    return this.currentDistance;
  }

  get aimAmount(): number {
    return this.aimBlend;
  }
}
