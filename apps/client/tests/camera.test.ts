import { BoxGeometry, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import {
  collideDistance,
  desiredCameraPosition,
  lookDirection,
  probeRing,
  rightVector,
  smoothDistance,
  type Vec3,
} from '../src/camera/camera-rig';
import { DEFAULT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';

const close = (a: Vec3, b: Vec3) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
  expect(a.z).toBeCloseTo(b.z, 6);
};

describe('camera rig math', () => {
  it('follows the sim yaw convention (yaw 0 looks along -Z, positive yaw turns left)', () => {
    close(lookDirection(0, 0), { x: 0, y: 0, z: -1 });
    close(lookDirection(Math.PI / 2, 0), { x: -1, y: 0, z: 0 });
    close(rightVector(0), { x: 1, y: 0, z: 0 });
    expect(lookDirection(0, 0.5).y).toBeGreaterThan(0);
  });

  it('places the camera behind and to the right of the pivot', () => {
    const p = desiredCameraPosition({ x: 0, y: 1.6, z: 0 }, 0, 0, { distance: 3, shoulder: 0.5 });
    close(p, { x: 0.5, y: 1.6, z: 3 });
    const left = desiredCameraPosition({ x: 0, y: 1.6, z: 0 }, 0, 0, {
      distance: 3,
      shoulder: -0.5,
    });
    expect(left.x).toBeCloseTo(-0.5);
  });

  it('pulls in to the nearest hit minus the radius, clamped to the minimum', () => {
    const from = { x: 0, y: 0, z: 0 };
    const to = { x: 0, y: 0, z: 4 };
    expect(collideDistance(from, to, () => null, 0.2, 0.3)).toBe(4);
    expect(collideDistance(from, to, () => 2, 0.2, 0.3)).toBeCloseTo(1.8);
    expect(collideDistance(from, to, () => 0.1, 0.2, 0.3)).toBe(0.3);
    expect(collideDistance(from, from, () => 1, 0.2, 0.3)).toBe(0);
  });

  it('uses the nearest hit across the probe ring', () => {
    const offsets = probeRing({ x: 0, y: 0, z: 1 }, 0.2);
    expect(offsets).toHaveLength(4);
    for (const o of offsets) expect(Math.hypot(o.x, o.y, o.z)).toBeCloseTo(0.2);
    // Only the ray offset to +X hits (a thin post off-axis).
    const hit = (origin: Vec3) => (origin.x > 0.1 ? 1.5 : null);
    expect(
      collideDistance({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 4 }, hit, 0.2, 0.3, offsets),
    ).toBeCloseTo(1.3);
    // Vertical direction picks a different reference axis.
    expect(probeRing({ x: 0, y: 1, z: 0 }, 1)).toHaveLength(4);
  });

  it('smooths pull-in faster than push-out', () => {
    const pullIn = 3 - smoothDistance(3, 1, 0.016, 30, 4);
    const pushOut = smoothDistance(1, 3, 0.016, 30, 4) - 1;
    expect(pullIn).toBeGreaterThan(pushOut);
    expect(smoothDistance(2, 2, 1, 30, 4)).toBe(2);
  });
});

function wallBehindPlayer(z: number) {
  const wall = new Mesh(new BoxGeometry(10, 10, 0.2), new MeshBasicMaterial());
  wall.position.set(0, 0, z);
  wall.updateMatrixWorld();
  return wall;
}

function ground() {
  const g = new Mesh(new PlaneGeometry(100, 100), new MeshBasicMaterial());
  g.rotation.x = -Math.PI / 2;
  g.updateMatrixWorld();
  return g;
}

const settle = (cam: ThirdPersonCamera, input: Parameters<ThirdPersonCamera['update']>[0]) => {
  let p = cam.update(input, 0.016);
  for (let i = 0; i < 300; i++) p = cam.update(input, 0.016);
  return p;
};

describe('ThirdPersonCamera', () => {
  const base = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };

  it('sits behind the shoulder when unobstructed', () => {
    const cam = new ThirdPersonCamera();
    const p = settle(cam, base);
    expect(p.z).toBeCloseTo(DEFAULT_CAMERA.distance, 3);
    expect(p.x).toBeCloseTo(DEFAULT_CAMERA.shoulder, 3);
    expect(cam.camera.fov).toBeCloseTo(DEFAULT_CAMERA.fov, 3);
  });

  it('pulls in in front of a wall between it and the player', () => {
    const cam = new ThirdPersonCamera();
    cam.setCollidables([wallBehindPlayer(1.5)]);
    // One frame is enough: pull-in never lags behind the obstruction.
    const p = cam.update(base, 0.016);
    expect(p.z).toBeLessThan(1.5 - 0.1 - DEFAULT_CAMERA.collisionRadius + 0.01);
    expect(p.z).toBeGreaterThan(0);
  });

  it('eases back out when the obstruction is gone', () => {
    const cam = new ThirdPersonCamera();
    cam.setCollidables([wallBehindPlayer(1.5)]);
    const blocked = cam.update(base, 0.016).z;
    cam.setCollidables([]);
    const next = cam.update(base, 0.016).z;
    expect(next).toBeGreaterThan(blocked);
    expect(next).toBeLessThan(DEFAULT_CAMERA.distance);
  });

  it('never goes below the ground when looking up from low down', () => {
    const cam = new ThirdPersonCamera();
    cam.setCollidables([ground()]);
    const p = settle(cam, { ...base, pitch: 1.4 });
    expect(p.y).toBeGreaterThanOrEqual(DEFAULT_CAMERA.groundClearance - 1e-6);
  });

  it('aim mode tightens FOV, distance and shoulder offset', () => {
    const cam = new ThirdPersonCamera();
    const p = settle(cam, { ...base, aiming: true });
    expect(cam.camera.fov).toBeCloseTo(DEFAULT_CAMERA.aimFov, 2);
    expect(p.z).toBeCloseTo(DEFAULT_CAMERA.aimDistance, 2);
    expect(p.x).toBeCloseTo(DEFAULT_CAMERA.aimShoulder, 2);
    expect(cam.aimAmount).toBeCloseTo(1, 3);
  });

  it('swaps shoulders smoothly', () => {
    const cam = new ThirdPersonCamera();
    settle(cam, base);
    const mid = cam.update({ ...base, side: -1 }, 0.016);
    expect(mid.x).toBeGreaterThan(-DEFAULT_CAMERA.shoulder);
    expect(mid.x).toBeLessThan(DEFAULT_CAMERA.shoulder);
    expect(settle(cam, { ...base, side: -1 }).x).toBeCloseTo(-DEFAULT_CAMERA.shoulder, 3);
  });

  it('pulls the shoulder in against a wall beside the player', () => {
    const cam = new ThirdPersonCamera();
    const side = new Mesh(new BoxGeometry(0.2, 10, 10), new MeshBasicMaterial());
    side.position.set(0.5, 0, 0);
    side.updateMatrixWorld();
    cam.setCollidables([side]);
    expect(settle(cam, base).x).toBeLessThan(0.4);
  });

  it('updates the aspect ratio', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(2);
    expect(cam.camera.aspect).toBe(2);
  });
});

describe('ThirdPersonCamera orientation', () => {
  it('matches lookAt along the view direction (yaw, then pitch, no roll)', () => {
    const cam = new ThirdPersonCamera();
    const ref = new ThirdPersonCamera().camera;
    for (const [yaw, pitch] of [
      [0, 0],
      [1.2, 0.4],
      [-2.7, -1.1],
      [4, 1.3],
    ] as const) {
      const p = cam.update(
        { focus: { x: 1, y: 2, z: 3 }, yaw, pitch, aiming: false, side: 1 },
        0.016,
      );
      const d = lookDirection(yaw, pitch);
      ref.position.set(p.x, p.y, p.z);
      ref.lookAt(p.x + d.x, p.y + d.y, p.z + d.z);
      expect(cam.camera.quaternion.angleTo(ref.quaternion)).toBeLessThan(1e-6);
    }
  });
});
