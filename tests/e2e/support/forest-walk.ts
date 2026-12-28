import type { Page } from '@playwright/test';
import { countUploads } from '../../../apps/client/src/engine/perf/upload-count';

/**
 * #412: a short walk with a turn in the look trial, counting what it hands to the graphics card
 * besides draws: texture and buffer uploads. A phone pays for each in the frame that makes it.
 *
 * Counted, not timed: the camera moves one fixed step per drawn frame (`__FCH_CAPTURE_CAMERA__`),
 * so a slow machine walks the same places in the same number of frames and the counts agree.
 * The counter is the one the benchmark's path uses (`upload-count.ts`).
 */
export type Vector = [number, number, number];

/** Two of `look-trial-budget.spec.ts`'s places, about 10 m apart in the wood (eye height 2.6). */
const FROM: Vector = [-0.4, 2.6, -46];
const TO: Vector = [3.3, 2.6, -55.4];
/** Frames standing at the start first, not counted: what the first sight of the place loads. */
const SETTLE = 10;
/**
 * Frames walking there (about 0.33 m a frame), turning on the spot, and walking back: few, as
 * CI draws only a few frames a second in software.
 */
const WALK = 30;
const TURN = 12;
const BACK = 30;

/**
 * Limits on the walk, Medium, upright at half size: a ceiling so the forest's uploads can't grow
 * back unseen, not a target. The counts are the same in every run (8 runs: identical, and the
 * same at full size); each limit is that number plus 25 %, the margin agreed for #412's guards,
 * so a modest change in what the forest draws passes and a doubling does not.
 */
export const WALK_LIMITS = {
  /** All upload calls over the walk (10 117; 17 799 before #419). */
  calls: 12_650,
  /** All bytes uploaded over the walk (13 451 498; 24 848 194 before #419). */
  bytes: 16_820_000,
  /** The most bytes uploaded in one frame of it (514 496; 736 252 before #419). */
  worstFrameBytes: 644_000,
};

export interface Walked {
  frames: number;
  calls: number;
  bytes: number;
  worstFrameCalls: number;
  worstFrameBytes: number;
}

interface Handles {
  __FCH_CAPTURE_CAMERA__?: { from: Vector; at: Vector } | null;
  __uploads: { take(): { calls: number; bytes: number } };
  __walk(plan: {
    from: Vector;
    to: Vector;
    settle: number;
    walk: number;
    turn: number;
    back: number;
  }): Promise<Walked>;
}

/** The walk, a fixed step each drawn frame; each frame's uploads taken as it is drawn. */
function walker() {
  const w = window as unknown as Handles;
  w.__walk = (plan) =>
    new Promise<Walked>((done) => {
      const { from, to, settle, walk, turn, back } = plan;
      const ahead = [to[0] - from[0], to[2] - from[2]];
      const length = Math.hypot(ahead[0]!, ahead[1]!);
      const dir = [ahead[0]! / length, ahead[1]! / length];
      const yaw0 = Math.atan2(dir[1]!, dir[0]!);
      /** The camera at `p` (0..1 from `from` to `to`), looking `yaw` across the ground. */
      const pose = (p: number, yaw: number) => {
        const x = from[0] + (to[0] - from[0]) * p;
        const z = from[2] + (to[2] - from[2]) * p;
        return {
          from: [x, from[1], z] as Vector,
          at: [x + Math.cos(yaw) * 6, from[1] - 0.6, z + Math.sin(yaw) * 6] as Vector,
        };
      };
      const total = settle + walk + turn + back;
      let frame = 0;
      const out: Walked = { frames: 0, calls: 0, bytes: 0, worstFrameCalls: 0, worstFrameBytes: 0 };
      const step = () => {
        // What the frame just drawn uploaded.
        const t = w.__uploads.take();
        if (frame > settle) {
          out.frames++;
          out.calls += t.calls;
          out.bytes += t.bytes;
          out.worstFrameCalls = Math.max(out.worstFrameCalls, t.calls);
          out.worstFrameBytes = Math.max(out.worstFrameBytes, t.bytes);
        }
        if (frame > total) {
          done(out);
          return;
        }
        const i = frame - settle;
        w.__FCH_CAPTURE_CAMERA__ =
          i <= 0
            ? pose(0, yaw0)
            : i <= walk
              ? pose(i / walk, yaw0)
              : i <= walk + turn
                ? pose(1, yaw0 + Math.PI * ((i - walk) / turn))
                : pose(1 - (i - walk - turn) / back, yaw0 + Math.PI);
        frame++;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
}

/** Before the page loads: the counter on every WebGL2 context, and the walk. */
export async function prepareWalk(page: Page): Promise<void> {
  // Esbuild names functions through a `__name` helper the page doesn't have.
  await page.addInitScript(
    `var __name = (f) => f; window.__uploads = (${countUploads.toString()})(WebGL2RenderingContext.prototype);`,
  );
  await page.addInitScript(walker);
}

/** Walk (the game loaded and drawing), and say what was uploaded after the first sight. */
export async function walkAndCount(page: Page): Promise<Walked> {
  return page.evaluate((plan) => (window as unknown as Handles).__walk(plan), {
    from: FROM,
    to: TO,
    settle: SETTLE,
    walk: WALK,
    turn: TURN,
    back: BACK,
  });
}

/** Frames counted on the walk. */
export const WALK_FRAMES = WALK + TURN + BACK + 1;
