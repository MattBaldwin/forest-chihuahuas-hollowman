import { expect, test } from '@playwright/test';
import { WALK_FRAMES, WALK_LIMITS, prepareWalk, walkAndCount } from '../support/forest-walk';
import { acceptContentWarning } from '../support/players';

/**
 * #315: the limiter in `scatter.ts` has to leave room for whatever the game itself draws: crates,
 * things to gather, the player. It once worked that out only when the camera moved, so what loaded
 * in later went uncounted. The camera therefore stands at its first place before anything loads.
 *
 * The places are the dearest of 65 random ones on each preset. The limits are the bible's.
 */
type Vector = [number, number, number];
const PLACES: { from: Vector; at: Vector }[] = [
  { from: [-13.1, 2.6, 10.8], at: [-7.8, 2, 8] },
  { from: [-0.4, 2.6, -46], at: [-3.7, 2, -41] },
  { from: [3.3, 2.6, -55.4], at: [4, 2, -49.4] },
];
const SIDEWAYS = { width: 844, height: 390 };
const UPRIGHT = { width: 390, height: 844 };

interface Handles {
  __FCH_CAPTURE_CAMERA__?: unknown;
  __drawn: { triangles: number; frames: number };
}

/** Counts what each frame hands to the graphics card, shadow maps included. */
const COUNT = `(() => {
  const P = WebGL2RenderingContext.prototype;
  let triangles = 0;
  window.__drawn = { triangles: 0, frames: 0 };
  for (const [name, count, copies] of [
    ['drawElements', 1], ['drawElementsInstanced', 1, 4], ['drawRangeElements', 3],
    ['drawArrays', 2], ['drawArraysInstanced', 2, 3],
  ]) {
    const draw = P[name];
    P[name] = function (...a) {
      if (a[0] === this.TRIANGLES) triangles += (a[count] / 3) * (copies ? a[copies] : 1);
      return draw.apply(this, a);
    };
  }
  const frame = () => {
    if (triangles) window.__drawn = { triangles, frames: window.__drawn.frames + 1 };
    triangles = 0;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
})()`;

for (const [quality, limit] of [
  ['low', 300_000],
  ['medium', 800_000],
] as const)
  test(`the look trial stays inside the triangle limit on ${quality}, standing still, whichever way the phone is held`, async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(SIDEWAYS);
    await page.addInitScript(COUNT);
    if (quality === 'medium') await prepareWalk(page);
    await page.addInitScript((c) => {
      (window as unknown as Handles).__FCH_CAPTURE_CAMERA__ = c;
    }, PLACES[0]);
    await page.goto(`/?quality=${quality}&dynres=0&look=trial`);
    await acceptContentWarning(page);
    await page.getByTestId('display-name').fill('Ana');
    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 120_000 });

    const drawn = () => page.evaluate(() => (window as unknown as Handles).__drawn);
    for (const [i, place] of PLACES.entries())
      for (const [held, size] of Object.entries({ SIDEWAYS, UPRIGHT })) {
        await page.setViewportSize(size);
        await page.evaluate((c) => {
          (window as unknown as Handles).__FCH_CAPTURE_CAMERA__ = c;
        }, place);
        // Long enough for models to have changed over and for what loads late to be there.
        await page.waitForTimeout(3000);
        const { frames } = await drawn();
        await expect.poll(async () => (await drawn()).frames).toBeGreaterThan(frames + 2);
        const { triangles } = await drawn();
        console.log(`${quality} place ${i} ${held}: ${triangles} triangles`);
        // The forest is really there, and the limit holds.
        expect(triangles).toBeGreaterThan(limit * 0.4);
        expect(triangles).toBeLessThan(limit);
      }

    // #412: then a short walk with a turn on the same load, upright, counting uploads (Medium:
    // the phone's preset). Its limits are in `support/forest-walk.ts`, with their reasons.
    if (quality === 'medium') {
      // Half the upright size, the same shape: uploads don't depend on pixels (the counts are the
      // same at full size), and software rendering draws twice as many frames a second.
      await page.setViewportSize({ width: UPRIGHT.width / 2, height: UPRIGHT.height / 2 });
      const started = Date.now();
      const walked = await walkAndCount(page);
      console.log(`walk, ${(Date.now() - started) / 1000} s: ${JSON.stringify(walked)}`);
      expect(walked.frames).toBe(WALK_FRAMES);
      expect(walked.calls).toBeLessThanOrEqual(WALK_LIMITS.calls);
      expect(walked.bytes).toBeLessThanOrEqual(WALK_LIMITS.bytes);
      expect(walked.worstFrameBytes).toBeLessThanOrEqual(WALK_LIMITS.worstFrameBytes);
    }
  });
