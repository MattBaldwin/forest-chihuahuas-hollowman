/**
 * Demo director (#132, dev-only): drives the look-dev scene from `timeline.ts` on a fixed
 * timestep, for offline frame-by-frame capture. Nothing here runs on the wall clock: the
 * capture tool calls `__demo.goto(frame)` for each frame in order, then screenshots the page,
 * so the video is smooth however slowly the capture machine renders.
 *
 * `/lookdev?demo=1` waits for the capture tool; `&t=<seconds>` renders one still (for framing),
 * and `&vertical=1` applies the portrait framing of the vertical cut.
 * Only `lookdev.ts` imports this, and only in dev builds, so it never ships.
 */
import { type Color, Vector3 } from 'three';
import type { QualityPreset } from '../../engine/quality';
import '../../ui/global.css';
import { preloadFonts } from '../../ui/fonts';
import { createLookdevWorld, type LookdevWorld } from '../lookdev';
import { groundHeight } from '../stand-ins';
import { DemoOverlay } from './overlay';
import { DEMO_DURATION, DEMO_FPS, OVERLAYS, SCENE, SCENE_WINDOW, VERTICAL_CUT } from './timeline';
import { envelope, sample } from './tracks';

/** The page API the capture tool drives. */
export interface DemoHandle {
  ready: true;
  fps: number;
  frames: number;
  /** Advance to video frame `frame` (never backwards) and draw it. */
  goto(frame: number): void;
}

const DT = 1 / DEMO_FPS;
const BUBBLE_ANCHOR_HEIGHT = 0.62;

/** Shortest signed angle from `a` to `b`. */
function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

export class DemoDirector {
  private readonly world: LookdevWorld;
  private readonly overlay: DemoOverlay;
  private readonly chihuahuaBaseYaw: number;
  private readonly eyeColor: Color;
  /** The last scene frame simulated (-1: none yet). */
  private sceneFrame = -1;
  private readonly firstSceneFrame = Math.round(SCENE_WINDOW.start * DEMO_FPS);
  private readonly lastSceneFrame = Math.round(SCENE_WINDOW.end * DEMO_FPS) - 1;
  private readonly tmp = new Vector3();

  /** Portrait render (the vertical cut): see `VERTICAL_CUT.yawBias`. */
  private readonly vertical: boolean;

  constructor(world: LookdevWorld, overlay: DemoOverlay, vertical = false) {
    this.world = world;
    this.vertical = vertical;
    this.overlay = overlay;
    this.chihuahuaBaseYaw = world.chihuahua.root.rotation.y;
    this.eyeColor = world.hollowman.eyes.color.clone();
    // The timeline places him (its `hold` keys are his jerks); the puppet poses head and hands.
    world.hollowman.puppet.follow = false;
  }

  /** Set every scene control for video time `t`. */
  private apply(t: number): void {
    const { controls, flashlight, chihuahua, hollowman } = this.world;
    const [x, z] = sample(SCENE.player, t);
    const [px, pz] = sample(SCENE.player, t - DT);
    controls.speed = Math.hypot(x - px, z - pz) / DT;
    controls.pos.x = x;
    controls.pos.z = z;
    const bias = VERTICAL_CUT.yawBias;
    const yawBias = this.vertical
      ? sample(
          [
            { t: bias.from, v: 0 },
            { t: bias.to, v: bias.value },
          ],
          t,
        )
      : 0;
    controls.aim = { yaw: sample(SCENE.yaw, t) + yawBias, pitch: sample(SCENE.pitch, t) };
    controls.side = sample(SCENE.side, t) < 0 ? -1 : 1;
    controls.aiming = sample(SCENE.aiming, t);
    controls.freeCamera = sample(SCENE.freeCamera, t)
      ? { position: sample(SCENE.cameraPosition, t), target: sample(SCENE.cameraTarget, t) }
      : null;
    flashlight.on = sample(SCENE.flashlight, t);

    // The chihuahua turns from the fire to the player when it speaks.
    const c = chihuahua.root.position;
    const faceYaw = Math.atan2(x - c.x, z - c.z);
    const turn = sample(SCENE.chihuahuaTurn, t);
    chihuahua.root.rotation.set(
      0,
      this.chihuahuaBaseYaw + angleDelta(this.chihuahuaBaseYaw, faceYaw) * turn,
      0,
    );

    const [hx, hz] = sample(SCENE.hollowmanPosition, t);
    hollowman.root.visible = sample(SCENE.hollowmanVisible, t);
    hollowman.root.position.set(hx, groundHeight(hx, hz), hz);
    hollowman.root.rotation.set(0, Math.atan2(x - hx, z - hz), 0);
    hollowman.eyes.color.copy(this.eyeColor).multiplyScalar(sample(SCENE.hollowmanEyes, t));

    for (const s of SCENE.scares) if (s > t - DT && s <= t) this.world.post.triggerScare();
  }

  /** Simulate scene frames up to `frame`, drawing only the last one. */
  private advanceScene(frame: number): void {
    const target = Math.min(frame, this.lastSceneFrame);
    if (target < this.sceneFrame) throw new Error(`demo: frame ${frame} is behind the scene`);
    if (this.sceneFrame < 0) {
      this.sceneFrame = this.firstSceneFrame - 1;
    }
    while (this.sceneFrame < target) {
      this.sceneFrame++;
      this.apply(this.sceneFrame / DEMO_FPS);
      this.world.frame(DT, this.sceneFrame === target);
    }
  }

  goto(frame: number): void {
    const t = frame / DEMO_FPS;
    if (frame >= this.firstSceneFrame && frame <= this.lastSceneFrame) this.advanceScene(frame);
    this.drawOverlays(t);
  }

  private drawOverlays(t: number): void {
    const o = OVERLAYS;
    this.overlay.blackOpacity = sample(o.black, t);
    this.overlay.titleOpacity = envelope(
      t,
      o.title.start,
      o.title.end,
      o.title.fadeIn,
      o.title.fadeOut,
    );
    this.overlay.endOpacity = envelope(t, o.end.start, o.end.end, o.end.fadeIn, o.end.fadeOut);
    const b = o.bubble;
    const bubble = envelope(t, b.start, b.end, b.fadeIn, b.fadeOut);
    if (bubble > 0) {
      const { camera } = this.world.camera;
      const p = this.tmp.copy(this.world.chihuahua.root.position);
      p.y += BUBBLE_ANCHOR_HEIGHT;
      p.project(camera);
      const { width, height } = this.world.renderer.size;
      this.overlay.setBubble(bubble, ((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height);
    } else {
      this.overlay.setBubble(0, 0, 0);
    }
  }
}

export async function startDemo(
  container: HTMLElement,
  preset: QualityPreset,
  params: URLSearchParams,
): Promise<void> {
  const overlay = new DemoOverlay();
  overlay.blackOpacity = 1;
  const [world] = await Promise.all([createLookdevWorld(container, preset), preloadFonts()]);
  await document.fonts.ready;
  const director = new DemoDirector(world, overlay, params.get('vertical') === '1');
  const handle: DemoHandle = {
    ready: true,
    fps: DEMO_FPS,
    frames: Math.round(DEMO_DURATION * DEMO_FPS),
    goto: (frame) => director.goto(frame),
  };
  const still = params.get('t');
  if (still !== null) handle.goto(Math.round(Number(still) * DEMO_FPS));
  (globalThis as Record<string, unknown>).__demo = handle;
}
