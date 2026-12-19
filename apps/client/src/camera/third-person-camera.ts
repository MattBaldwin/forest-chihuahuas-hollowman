import { type Object3D, PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { damp } from '@fch/shared';
import {
  collideDistance,
  desiredCameraPosition,
  lookDirection,
  probeRing,
  shoulderPoint,
  smoothDistance,
  type Vec3,
} from './camera-rig';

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
 * Over-the-shoulder camera with smoothing, aim mode, shoulder swap and
 * collision against `collidables` (sphere-cast approximated by a ray bundle).
 */
export class ThirdPersonCamera {
  readonly camera: PerspectiveCamera;
  readonly config: CameraConfig;
  private readonly raycaster = new Raycaster();
  private collidables: Object3D[] = [];
  private currentDistance: number;
  private aimBlend = 0;
  private shoulderBlend = 1;
  private readonly tmpOrigin = new Vector3();
  private readonly tmpDir = new Vector3();

  constructor(config: CameraConfig = DEFAULT_CAMERA, far = 300) {
    this.config = config;
    this.camera = new PerspectiveCamera(config.fov, 1, 0.05, far);
    this.currentDistance = config.distance;
  }

  setCollidables(objects: Object3D[]): void {
    this.collidables = objects;
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /** Nearest hit distance along a ray against the collidables, or null. */
  castRay = (origin: Vec3, dir: Vec3, maxDist: number): number | null => {
    this.raycaster.set(
      this.tmpOrigin.set(origin.x, origin.y, origin.z),
      this.tmpDir.set(dir.x, dir.y, dir.z),
    );
    this.raycaster.far = maxDist;
    const hit = this.raycaster.intersectObjects(this.collidables, true)[0];
    return hit ? hit.distance : null;
  };

  /** Update the camera for this frame. Returns the final camera position. */
  update(input: CameraInput, dt: number): Vec3 {
    const c = this.config;
    this.aimBlend = damp(this.aimBlend, input.aiming ? 1 : 0, c.aimRate, dt);
    this.shoulderBlend = damp(this.shoulderBlend, input.side, c.shoulderRate, dt);
    const distance = c.distance + (c.aimDistance - c.distance) * this.aimBlend;
    const shoulderMag = c.shoulder + (c.aimShoulder - c.shoulder) * this.aimBlend;
    const fov = c.fov + (c.aimFov - c.fov) * this.aimBlend;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    const pivot = { x: input.focus.x, y: input.focus.y + c.pivotHeight, z: input.focus.z };
    const shoulder = shoulderMag * this.shoulderBlend;
    const desired = desiredCameraPosition(pivot, input.yaw, input.pitch, { distance, shoulder });

    // Cast from the pivot (inside the character, always clear) to the desired position.
    // First the shoulder offset, then the boom, so walls beside the player also pull the camera in.
    const sp = shoulderPoint(pivot, input.yaw, shoulder);
    const sideAllowed = collideDistance(pivot, sp, this.castRay, c.collisionRadius, 0);
    const sideLen = Math.abs(shoulder);
    const sideT = sideLen > 1e-6 ? sideAllowed / sideLen : 0;
    const start = {
      x: pivot.x + (sp.x - pivot.x) * sideT,
      y: pivot.y,
      z: pivot.z + (sp.z - pivot.z) * sideT,
    };
    const boomDir = { x: desired.x - sp.x, y: desired.y - sp.y, z: desired.z - sp.z };
    const end = { x: start.x + boomDir.x, y: start.y + boomDir.y, z: start.z + boomDir.z };
    const dir = lookDirection(input.yaw, input.pitch);
    const allowed = collideDistance(
      start,
      end,
      this.castRay,
      c.collisionRadius,
      c.minDistance,
      probeRing({ x: -dir.x, y: -dir.y, z: -dir.z }, c.collisionRadius * 0.8),
    );
    this.currentDistance = Math.min(
      allowed,
      smoothDistance(this.currentDistance, allowed, dt, c.pullInRate, c.pushOutRate),
    );
    const t = distance > 1e-6 ? this.currentDistance / distance : 0;
    const pos = {
      x: start.x + boomDir.x * t,
      y: start.y + boomDir.y * t,
      z: start.z + boomDir.z * t,
    };

    // Keep clear of the ground under the camera. Cast down from pivot height so
    // canopies above the player never count as "ground".
    const topY = Math.max(pos.y, pivot.y);
    const reach = topY - pos.y + c.groundClearance;
    const down = this.castRay({ x: pos.x, y: topY, z: pos.z }, { x: 0, y: -1, z: 0 }, reach);
    if (down !== null) pos.y = Math.max(pos.y, topY - down + c.groundClearance);

    this.camera.position.set(pos.x, pos.y, pos.z);
    this.camera.lookAt(pos.x + dir.x, pos.y + dir.y, pos.z + dir.z);
    return pos;
  }

  get aimAmount(): number {
    return this.aimBlend;
  }
}
