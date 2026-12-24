import { LightType } from '@fch/content';
import { Raycaster, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  crosshairCssY,
  crosshairPoint,
  LEVEL_AIM_DISTANCE,
  pitchTo,
} from '../src/camera/crosshair';
import { PORTRAIT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';
import { gameContent } from '../src/content';

/**
 * #273: upright, the flashlight reaches ahead (it landed about 3 m past the player with #264's
 * tilted view), and the crosshair, the local beam and the aim sent to the authority still meet
 * at one point. The scene's steps, done here the same way: the camera at rest at a level look,
 * the crosshair's point (`crosshairPoint`), and the pitch it sends (the look, moved by the
 * upright share of the way to that point).
 */
const flashlight = gameContent().get(LightType, 'light.flashlight')!;

function atRest(width: number, height: number) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(width / height);
  const input = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };
  for (let i = 0; i < 300; i++) cam.update(input, 1 / 60);
  cam.camera.updateMatrixWorld();
  const eye = cam.camera.position.clone();
  const forward = cam.camera.getWorldDirection(new Vector3());
  const point = crosshairPoint(eye, forward, 0, cam.portraitAmount, new Vector3());
  // The light's origin as the authority has it: the player's feet plus the light's height.
  const origin = new Vector3(0, flashlight.height, 0);
  const look = input.pitch;
  const sent = look + cam.portraitAmount * (pitchTo(origin.x, origin.y, origin.z, point) - look);
  return { cam, eye, forward, point, origin, sent };
}

/** Where a beam from `origin` at `pitch` (yaw 0, so along −Z) meets level ground, metres ahead. */
function groundReach(origin: Vector3, pitch: number): number {
  return pitch < 0 ? origin.y / Math.tan(-pitch) : Number.POSITIVE_INFINITY;
}

describe('the flashlight reaches ahead upright, and meets the crosshair (#273)', () => {
  for (const [name, width, height] of [
    ['iPhone 13 portrait', 390, 844],
    ['iPhone 13 landscape', 844, 390],
  ] as const) {
    it(`${name}: the crosshair, the beam and the aim meet at one point`, () => {
      const { cam, eye, forward, point, origin, sent } = atRest(width, height);
      // The point is on the crosshair: on screen at the reticle's place (the HUD draws it at
      // `--crosshair-y`), and on the line through it.
      const ndc = point.clone().project(cam.camera);
      expect(ndc.x).toBeCloseTo(0, 6);
      expect(ndc.y).toBeCloseTo(cam.crosshairNdcY, 6);
      expect(Number.parseFloat(crosshairCssY(cam.crosshairNdcY)) / 100).toBeCloseTo(
        (1 - ndc.y) / 2,
        4,
      );
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(0, cam.crosshairNdcY), cam.camera);
      expect(ray.ray.direction.angleTo(forward)).toBeLessThan(1e-6);
      expect(ray.ray.distanceToPoint(point)).toBeLessThan(1e-6);
      // The local beam is aimed from the lens at the point (the scene does exactly that).
      // The authority's beam: from the light's origin at the sent pitch, along the yaw.
      const axis = new Vector3(0, Math.sin(sent), -Math.cos(sent));
      const toPoint = point.clone().sub(origin);
      if (cam.portraitAmount === 1) {
        // It rises or falls to the point exactly; across, it runs along the player's yaw, so it
        // passes the point by the camera's shoulder offset (0.3 m at about 18 m, as sideways
        // it always has by 0.6 m), not the whole height between the camera and the hand.
        expect(Math.atan2(axis.y, -axis.z)).toBeCloseTo(
          Math.atan2(toPoint.y, Math.hypot(toPoint.x, toPoint.z)),
          6,
        );
        expect(Math.abs(point.x - origin.x)).toBeCloseTo(PORTRAIT_CAMERA.shoulder, 2);
      } else {
        // Landscape is unchanged: the aim is the look, and the point 20 m out along the view.
        expect(sent).toBe(0);
        expect(point.distanceTo(eye)).toBeCloseTo(LEVEL_AIM_DISTANCE, 6);
      }
    });
  }

  it('reaches as far ahead upright as on a phone turned sideways, not to the feet', () => {
    const upright = atRest(390, 844);
    const sideways = atRest(844, 390);
    // Sideways the beam is level: it lights the ground out to the light's radius.
    expect(sideways.sent).toBe(0);
    expect(groundReach(sideways.origin, sideways.sent)).toBe(Number.POSITIVE_INFINITY);
    // Upright, its axis meets the ground close to the light's radius, not a few metres out.
    const reach = groundReach(upright.origin, upright.sent);
    expect(reach).toBeGreaterThan(0.8 * flashlight.radius);
    expect(reach).toBeLessThan(1.2 * flashlight.radius);
    // The light still reaches the ground it is aimed at, and it points down only slightly.
    expect(upright.point.distanceTo(upright.origin)).toBeLessThan(flashlight.radius);
    expect(upright.sent).toBeLessThan(0);
    expect(upright.sent).toBeGreaterThan(-0.1);
    // #264 aimed along a view tilted by the rig's 14°: the beam landed about 5 m out.
    expect(groundReach(upright.origin, PORTRAIT_CAMERA.viewPitch)).toBeLessThan(6);
  });
});

describe('the lens shift keeps the picture in proportion (#276 review)', () => {
  /** Pixel lengths of a 1 m wide and a 1 m tall segment, facing the camera 8 m out on its axis. */
  function squareOnScreen(cam: ThirdPersonCamera, width: number, height: number) {
    cam.camera.updateMatrixWorld();
    const eye = cam.camera.position;
    const forward = cam.camera.getWorldDirection(new Vector3());
    const up = new Vector3(0, 1, 0).applyQuaternion(cam.camera.quaternion);
    const right = new Vector3(1, 0, 0).applyQuaternion(cam.camera.quaternion);
    const centre = eye.clone().addScaledVector(forward, 8);
    const px = (p: Vector3) => {
      const n = p.clone().project(cam.camera);
      return new Vector2(((n.x + 1) / 2) * width, ((1 - n.y) / 2) * height);
    };
    const across = px(centre.clone().addScaledVector(right, 0.5)).distanceTo(
      px(centre.clone().addScaledVector(right, -0.5)),
    );
    const tall = px(centre.clone().addScaledVector(up, 0.5)).distanceTo(
      px(centre.clone().addScaledVector(up, -0.5)),
    );
    return { across, tall };
  }

  const input = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };
  for (const [width, height] of [
    [390, 844],
    [390, 664],
    [844, 390],
  ] as const) {
    it(`${width}×${height}: 1 m across and 1 m up are the same length on screen`, () => {
      const cam = new ThirdPersonCamera();
      cam.setAspect(width / height);
      for (let i = 0; i < 300; i++) cam.update(input, 1 / 60);
      if (width < height) expect(Math.abs(cam.crosshairNdcY)).toBeGreaterThan(0.05);
      expect(cam.camera.aspect).toBeCloseTo(width / height, 9);
      const { across, tall } = squareOnScreen(cam, width, height);
      expect(across).toBeGreaterThan(10);
      expect(across / tall).toBeCloseTo(1, 4);
    });
  }

  it('keeps the real aspect ratio after turning the phone both ways', () => {
    const cam = new ThirdPersonCamera();
    const turns = [390 / 844, 844 / 390, 390 / 844, 390 / 664, 844 / 390] as const;
    for (const aspect of turns) {
      cam.setAspect(aspect);
      for (let i = 0; i < 300; i++) {
        cam.update(input, 1 / 60);
        // Every frame, mid-turn included, the projection matches the screen.
        expect(cam.camera.aspect).toBeCloseTo(aspect, 9);
      }
      const w = aspect * 1000;
      const { across, tall } = squareOnScreen(cam, w, 1000);
      expect(across / tall).toBeCloseTo(1, 4);
    }
  });
});
