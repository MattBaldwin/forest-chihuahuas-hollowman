/**
 * Hollowman look-dev clip director (#137, dev-only): `/lookdev?clip=hollowman`. Like the demo
 * director (#132) it runs on a fixed 1/30 s step and never on the wall clock. The capture tool
 * calls `__clip.goto(frame)` for each frame in order and screenshots the page;
 * `&t=<seconds>` renders one still (the review screenshots are stills at `CLIP_STILLS`).
 *
 * His travel comes from `simulateClip()` (the same frames the clip's sound is built from); the
 * puppet poses his head, eyes and fingers live, tracking the player.
 */
import type { QualityPreset } from '../../engine/quality';
import { createLookdevWorld, type LookdevWorld } from '../lookdev';
import { groundHeight } from '../stand-ins';
import { aimAt, CLIP_FPS, CLIP_FRAMES, CLIP_SHOTS, type ClipFrame, simulateClip } from './script';

/** The page API the clip tool drives. */
export interface ClipHandle {
  ready: true;
  fps: number;
  frames: number;
  /** Advance to frame `frame` (never backwards) and draw it. */
  goto(frame: number): void;
}

/** A travel snap that lands him within this distance of the player sets off the scare burst. */
const SCARE_DISTANCE = 3;

export class HollowmanClipDirector {
  private frame = -1;
  private readonly frames: ClipFrame[] = simulateClip();

  private readonly world: LookdevWorld;

  constructor(world: LookdevWorld) {
    this.world = world;
    world.hollowman.puppet.follow = false;
  }

  private apply(f: ClipFrame): void {
    const { controls, flashlight, hollowman, post } = this.world;
    const shot = CLIP_SHOTS[f.shot]!;
    controls.pos.x = shot.player[0];
    controls.pos.z = shot.player[1];
    controls.speed = 0;
    controls.aim = aimAt(shot, f.t);
    controls.aiming = shot.flashlight;
    controls.side = shot.side ?? 1;
    controls.freeCamera = shot.camera
      ? { position: [...shot.camera.position], target: [...shot.camera.target] }
      : null;
    flashlight.on = shot.flashlight;
    controls.flashlightReach = shot.flashlightReach ?? 0.75;
    hollowman.root.visible = f.visible;
    hollowman.root.position.set(f.x, groundHeight(f.x, f.z), f.z);
    hollowman.root.rotation.set(0, f.yaw, 0);
    if (f.snapped && f.distance < SCARE_DISTANCE) post.triggerScare();
  }

  goto(frame: number): void {
    const target = Math.min(frame, CLIP_FRAMES - 1);
    if (target < this.frame) throw new Error(`clip: frame ${frame} is behind`);
    while (this.frame < target) {
      this.frame++;
      this.apply(this.frames[this.frame]!);
      this.world.frame(1 / CLIP_FPS, this.frame === target);
    }
  }
}

export async function startHollowmanClip(
  container: HTMLElement,
  preset: QualityPreset,
  params: URLSearchParams,
): Promise<void> {
  const world = await createLookdevWorld(container, preset);
  const director = new HollowmanClipDirector(world);
  const handle: ClipHandle = {
    ready: true,
    fps: CLIP_FPS,
    frames: CLIP_FRAMES,
    goto: (frame) => director.goto(frame),
  };
  const still = params.get('t');
  if (still !== null) handle.goto(Math.round(Number(still) * CLIP_FPS));
  (globalThis as Record<string, unknown>).__clip = handle;
}
