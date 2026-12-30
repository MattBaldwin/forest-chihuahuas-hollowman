import { BoxGeometry, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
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
import { MAX_PITCH } from '@fch/protocol';
import { DEFAULT_LOCOMOTION_TUNING } from '../src/characters/locomotion';
import {
  DEFAULT_CAMERA,
  PORTRAIT_CAMERA,
  portraitAmount,
  ThirdPersonCamera,
} from '../src/camera/third-person-camera';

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

  it('moves the player aside in a fight so the one struck shows past them, both ways up (#310)', () => {
    for (const aspect of [844 / 390, 390 / 844]) {
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      // On screen (NDC): the player's chest, and a target's 1.4 m ahead of it.
      const gap = () => {
        cam.camera.updateMatrixWorld();
        const chest = 1.3;
        const player = new Vector3(0, chest, 0).project(cam.camera);
        const foe = new Vector3(0, chest, -1.4).project(cam.camera);
        return { apart: Math.hypot((foe.x - player.x) * aspect, foe.y - player.y), foe };
      };
      const walking = (settle(cam, base), gap());
      const fighting = (settle(cam, { ...base, fighting: true }), gap());
      expect(fighting.apart).toBeGreaterThan(walking.apart * 1.3);
      expect(Math.abs(fighting.foe.x)).toBeLessThan(0.5);
      const after = (settle(cam, base), gap());
      expect(after.apart).toBeCloseTo(walking.apart, 3);
    }
  });

  it('takes about a second to move aside, and never hurries (#310)', () => {
    for (const aspect of [844 / 390, 390 / 844]) {
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      const from = { ...settle(cam, base) };
      const at = (seconds: number) => {
        for (let t = 0; t < seconds; t += 1 / 60) cam.update({ ...base, fighting: true }, 1 / 60);
        return cam.camera.position.clone();
      };
      const first = at(0.4);
      const second = at(0.6);
      const end = at(3);
      const whole = Math.hypot(end.x - from.x, end.y - from.y, end.z - from.z);
      expect(first.distanceTo(end)).toBeGreaterThan(whole * 0.15);
      expect(second.distanceTo(end)).toBeLessThan(whole * 0.05);
    }
  });

  it('starts and stops moving aside gently, at any frame rate (#310)', () => {
    for (const fps of [30, 60, 120]) {
      const cam = new ThirdPersonCamera();
      cam.setAspect(390 / 844);
      settle(cam, base);
      const steps: number[] = [];
      let last = cam.camera.position.clone();
      for (let i = 0; i < fps * 2; i++) {
        cam.update({ ...base, fighting: true }, 1 / fps);
        steps.push(cam.camera.position.distanceTo(last) * fps);
        last = cam.camera.position.clone();
      }
      const top = Math.max(...steps);
      // From rest: the first 60th of a second goes at well under the pace it reaches.
      if (fps >= 60) expect(steps[0]!).toBeLessThan(top * 0.6);
      expect(steps.at(-1)!).toBeLessThan(top * 0.01);
      // Spread out: at most this share of the way a second, and there in a second, at any rate.
      const whole = steps.reduce((a, b) => a + b, 0);
      const before = steps.slice(0, Math.round(fps)).reduce((a, b) => a + b, 0);
      expect(before / whole).toBeGreaterThan(0.95);
      expect(top).toBeLessThan((whole / fps) * 2.4);
    }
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

describe('ThirdPersonCamera on a portrait screen (#211)', () => {
  const base = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };
  /** Where a world point lands on screen: 0..1 from the top, and from the left. */
  const screen = (cam: ThirdPersonCamera, x: number, y: number, z: number) => {
    cam.camera.updateMatrixWorld();
    const v = new Vector3(x, y, z).project(cam.camera);
    return { top: (1 - v.y) / 2, left: (v.x + 1) / 2 };
  };

  it('keeps the landscape rig on desktop and on a phone turned sideways', () => {
    for (const aspect of [16 / 9, 844 / 390, 1]) {
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      expect(cam.portraitAmount).toBe(0);
      const p = settle(cam, base);
      expect(p.z).toBeCloseTo(DEFAULT_CAMERA.distance, 3);
      expect(p.y).toBeCloseTo(DEFAULT_CAMERA.pivotHeight, 3);
      expect(cam.camera.fov).toBeCloseTo(DEFAULT_CAMERA.fov, 3);
    }
  });

  it('uses the portrait rig on an upright phone, and blends in between', () => {
    expect(portraitAmount(390 / 844)).toBe(1);
    expect(portraitAmount(0.8)).toBeGreaterThan(0);
    expect(portraitAmount(0.8)).toBeLessThan(1);
    expect(portraitAmount(Number.NaN)).toBe(0);
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    const p = settle(cam, base);
    // On a boom raised by the rig's tilt; the view itself dips only by `aimTilt` (#273), and a
    // lens shift puts the optical centre (the crosshair) above the middle of the screen.
    const tilt = -PORTRAIT_CAMERA.viewPitch;
    expect(tilt).toBeGreaterThan(0);
    expect(p.z).toBeCloseTo(PORTRAIT_CAMERA.distance * Math.cos(tilt), 3);
    expect(p.y).toBeCloseTo(
      PORTRAIT_CAMERA.pivotHeight + PORTRAIT_CAMERA.distance * Math.sin(tilt),
      3,
    );
    expect(cam.camera.rotation.x).toBeCloseTo(PORTRAIT_CAMERA.aimTilt, 6);
    expect(PORTRAIT_CAMERA.aimTilt).toBeGreaterThan(PORTRAIT_CAMERA.viewPitch);
    expect(cam.crosshairNdcY).toBeCloseTo(
      Math.tan(PORTRAIT_CAMERA.aimTilt + tilt) /
        Math.tan(((PORTRAIT_CAMERA.fov / 2) * Math.PI) / 180),
      6,
    );
    expect(cam.camera.fov).toBeCloseTo(PORTRAIT_CAMERA.fov, 3);
    // Back to landscape restores the landscape rig.
    cam.setAspect(16 / 9);
    const q = settle(cam, base);
    expect(q.z).toBeCloseTo(DEFAULT_CAMERA.distance, 3);
    expect(q.y).toBeCloseTo(DEFAULT_CAMERA.pivotHeight, 3);
    expect(cam.camera.rotation.x).toBe(0);
    expect(cam.crosshairNdcY).toBe(0);
    expect(cam.camera.view?.enabled ?? false).toBe(false);
  });

  it('frames the ground ahead on an iPhone held upright, the player near the centre and low (#254)', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    settle(cam, base);
    // The horizon (a point far ahead at eye level with the ground) at about the upper third,
    // not the middle: most of the screen is the ground ahead, where threats come from.
    const horizon = screen(cam, 0, 0, -5000);
    expect(horizon.top).toBeGreaterThan(0.27);
    expect(horizon.top).toBeLessThan(0.38);
    // The player: about a quarter of the height, the head just below the middle (and the
    // crosshair) and the feet three quarters down, clear of the stick and buttons below.
    const head = screen(cam, 0, 1.8, 0);
    const feet = screen(cam, 0, 0, 0);
    expect(feet.top - head.top).toBeGreaterThan(0.2);
    expect(feet.top - head.top).toBeLessThan(0.3);
    expect(head.top).toBeGreaterThan(0.51);
    expect(feet.top).toBeLessThan(0.77);
    // Near the centre: the body's middle within 12% of the width left of the centre line, just
    // far enough that the crosshair and the beam's pool (on the centre line) are beside the
    // head and body, not behind them (a centred body hid the pool and wore it as a halo).
    const middle = screen(cam, 0, 1, 0).left;
    expect(middle).toBeGreaterThan(0.38);
    expect(middle).toBeLessThan(0.47);
    expect(screen(cam, 0.12, 1.75, 0).left).toBeLessThan(0.5);
    expect(screen(cam, -0.3, 1.4, 0).left).toBeGreaterThan(0.2);
    expect(screen(cam, 0.3, 1.4, 0).left).toBeLessThan(0.7);
    // The crosshair (#273): at the optical centre, where the view points, just under the
    // horizon and clear above the head; its line meets the ground far ahead, not at the feet.
    const eye = cam.camera.position;
    const forward = cam.camera.getWorldDirection(new Vector3());
    const ahead = screen(
      cam,
      eye.x + forward.x * 50,
      eye.y + forward.y * 50,
      eye.z + forward.z * 50,
    );
    expect(ahead.top).toBeCloseTo((1 - cam.crosshairNdcY) / 2, 6);
    expect(ahead.top).toBeGreaterThan(horizon.top);
    expect(ahead.top - horizon.top).toBeLessThan(0.15);
    expect(head.top - ahead.top).toBeGreaterThan(0.08);
    const ground = eye.y / -forward.y;
    expect(-(eye.z + forward.z * ground)).toBeGreaterThan(15);
  });

  it('keeps the landscape framing on a phone turned sideways (#219, #223)', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(844 / 390);
    settle(cam, base);
    expect(screen(cam, 0, 0, -5000).top).toBeCloseTo(0.5, 3);
    // Looking where the player looks, the crosshair in the middle: no lens shift (#273).
    expect(cam.crosshairNdcY).toBe(0);
    expect(cam.camera.view?.enabled ?? false).toBe(false);
    expect(cam.camera.rotation.x).toBe(0);
    const p = cam.camera.position;
    expect(p.x).toBeCloseTo(DEFAULT_CAMERA.shoulder, 6);
    expect(p.y).toBeCloseTo(DEFAULT_CAMERA.pivotHeight, 6);
    expect(p.z).toBeCloseTo(DEFAULT_CAMERA.distance, 6);
    cam.update({ ...base, pitch: 0.3 }, 1 / 60);
    expect(cam.camera.rotation.x).toBe(0.3);
  });

  it('eases between the rigs as the phone turns, and never past the look limits', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(844 / 390);
    expect(cam.portraitAmount).toBe(0);
    settle(cam, base);
    cam.setAspect(390 / 844);
    // The projection follows the new shape at once; the rig eases over about half a second.
    expect(cam.camera.aspect).toBeCloseTo(390 / 844, 6);
    let last = cam.portraitAmount;
    expect(last).toBe(0);
    let lastY = cam.camera.position.y;
    for (let i = 0; i < 6; i++) {
      cam.update(base, 1 / 60);
      expect(cam.portraitAmount).toBeGreaterThan(last);
      expect(cam.camera.position.y).toBeGreaterThan(lastY);
      last = cam.portraitAmount;
      lastY = cam.camera.position.y;
    }
    expect(last).toBeLessThan(0.6);
    for (let i = 0; i < 54; i++) cam.update(base, 1 / 60);
    expect(cam.portraitAmount).toBeGreaterThan(0.99);
    settle(cam, base);
    expect(cam.portraitAmount).toBe(1);
    // Looking all the way down or up, the view stays inside the protocol's limit.
    settle(cam, { ...base, pitch: -MAX_PITCH });
    expect(cam.camera.rotation.x).toBe(-MAX_PITCH);
    settle(cam, { ...base, pitch: MAX_PITCH });
    expect(cam.camera.rotation.x).toBeCloseTo(MAX_PITCH + PORTRAIT_CAMERA.aimTilt, 6);
  });

  it('keeps the player on screen when a tree behind pulls the camera in', () => {
    // A trunk 1.2 m behind the shoulder point: the boom stops there (no ground under the camera).
    const tree = {
      sweepSphere: (_x: number, _y: number, _z: number, dx: number) => (dx === 0 ? 1.2 : null),
      castRay: () => null,
    };
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    cam.setCollider(tree);
    settle(cam, base);
    expect(cam.boomLength).toBeCloseTo(1.2, 3);
    // The whole head on screen, not cut by the left edge as the full shoulder offset would, and
    // the near shoulder too (the far one may leave the frame, as over any shoulder this close).
    const head = screen(cam, 0, 1.75, 0);
    expect(head.top).toBeGreaterThan(0.05);
    expect(head.left).toBeGreaterThan(0.2);
    expect(screen(cam, -0.12, 1.65, 0).left).toBeGreaterThan(0.02);
    expect(screen(cam, 0.25, 1.4, 0).left).toBeLessThan(0.98);
    // A landscape screen keeps its framing when pulled in.
    const wide = new ThirdPersonCamera();
    wide.setAspect(16 / 9);
    wide.setCollider(tree);
    const p = settle(wide, base);
    expect(p.y).toBeCloseTo(DEFAULT_CAMERA.pivotHeight, 3);
    expect(p.x).toBeCloseTo(DEFAULT_CAMERA.shoulder, 3);
  });

  it('keeps the aim mode wider and further back upright than sideways', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    const p = settle(cam, { ...base, aiming: true });
    expect(p.z).toBeCloseTo(PORTRAIT_CAMERA.aimDistance * Math.cos(PORTRAIT_CAMERA.viewPitch), 2);
    expect(cam.camera.fov).toBeCloseTo(PORTRAIT_CAMERA.aimFov, 2);
    expect(PORTRAIT_CAMERA.aimDistance).toBeGreaterThan(DEFAULT_CAMERA.aimDistance);
    // The crosshair holds still on screen as the view zooms in to aim (#273).
    const rest = new ThirdPersonCamera();
    rest.setAspect(390 / 844);
    settle(rest, base);
    expect(cam.crosshairNdcY).toBeCloseTo(rest.crosshairNdcY, 9);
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

describe('ThirdPersonCamera going down into a crouch and up again (#326)', () => {
  /** Camera heights at 30 pictures a second, crouching from the first to the last given frame. */
  function heights(aspect: number): number[] {
    const cam = new ThirdPersonCamera();
    cam.setAspect(aspect);
    const at = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: -0.1,
      aiming: false,
      side: 1,
    } as const;
    for (let i = 0; i < 120; i++) cam.update(at, 1 / 30);
    return Array.from(
      { length: 75 },
      (_, i) => cam.update({ ...at, low: i > 4 && i < 35 ? 8 : 0 }, 1 / 30).y,
    );
  }

  it.each([390 / 844, 844 / 390])('sets off gently and is there as soon (aspect %f)', (aspect) => {
    const y = heights(aspect);
    const [up, down] = [y[4]!, y[34]!];
    const steps = y.slice(1).map((v, i) => Math.abs(v - y[i]!) / (up - down));
    // The first picture of it took 37 % of the way down, and the last few hardly any.
    expect(steps[4]).toBeLessThan(0.2);
    expect(Math.max(...steps)).toBeLessThan(0.28);
    // Down within half a second, as the body is, up within two thirds, and never past either.
    expect(y[20]! - down).toBeLessThan(0.04 * (up - down));
    expect(up - y[54]!).toBeLessThan(0.04 * (up - down));
    expect(Math.min(...y)).toBeGreaterThan(down - 1e-3);
    expect(Math.max(...y)).toBeLessThan(up + 1e-3);
  });

  it.each([
    [390 / 844, 844],
    [844 / 390, 390],
  ])(
    'goes down with the body: the head never goes up the screen on the way (aspect %f)',
    (aspect, tall) => {
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      const at = {
        focus: { x: 0, y: 0, z: 0 },
        yaw: 0,
        pitch: -0.1,
        aiming: false,
        side: 1,
      } as const;
      for (let i = 0; i < 120; i++) cam.update(at, 1 / 30);
      const seen = Array.from({ length: 45 }, (_, i) => {
        cam.update({ ...at, low: Math.min(8, i) }, 1 / 30);
        cam.camera.updateMatrixWorld(true);
        // The blend into the crouch (`crouchInRate`), a picture after the rules have it.
        const down =
          1 - Math.exp((-DEFAULT_LOCOMOTION_TUNING.crouchInRate * Math.max(0, i - 1)) / 30);
        const y = 1.64 - 0.41 * down;
        return ((1 - new Vector3(0, y, -0.2).project(cam.camera).y) / 2) * tall;
      });
      expect(Math.min(...seen)).toBeGreaterThan(Math.min(seen[0]!, seen.at(-1)!) - 0.012 * tall);
    },
  );

  it.each([
    [390 / 844, 844],
    [844 / 390, 390],
  ])(
    'comes up with the body: the head never goes far up the screen first (aspect %f)',
    (aspect, tall) => {
      // The drawn head over the ground, 30 pictures a second, from the film of #438.
      const head = [
        0.92, 0.92, 1.05, 1.14, 1.22, 1.31, 1.36, 1.35, 1.33, 1.32, 1.32, 1.32, 1.32, 1.32, 1.33,
        1.36,
      ];
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      const at = {
        focus: { x: 0, y: 0, z: 0 },
        yaw: 0,
        pitch: -0.1,
        aiming: false,
        side: 1,
      } as const;
      for (let i = 0; i < 120; i++) cam.update({ ...at, low: 8 }, 1 / 30);
      const seen = Array.from({ length: 45 }, (_, i) => {
        // The rules raise them over a quarter of a second, and the body shows it a picture later.
        cam.update({ ...at, low: Math.max(0, 8 - i) }, 1 / 30);
        cam.camera.updateMatrixWorld(true);
        const y = head[Math.min(i, head.length - 1)]!;
        return ((1 - new Vector3(0, y, -0.2).project(cam.camera).y) / 2) * tall;
      });
      // It ends further down the screen. It went 41 px (sideways 36) the other way first.
      expect(seen.at(-1)!).toBeGreaterThan(seen[0]!);
      expect(seen[0]! - Math.min(...seen)).toBeLessThan(10);
    },
  );
});
