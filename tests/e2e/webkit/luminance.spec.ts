import { writeFile } from 'node:fs/promises';
import { devices, expect, type Page, test } from '@playwright/test';

/**
 * #215: the guard that the game scene is lit in real WebKit at the iPhone's own settings. It
 * runs on every pull request (the `webkit` job in ci.yml), not only in the Pages workflow.
 *
 * On the owner's iPhone the scene was black in the DAY under a working HUD. The phone runs the
 * default preset, Medium (MSAA, bloom, half-float targets), and in WebKit a few NaN edge pixels
 * (a shader's `pow()` of a negative number, reached through MSAA's extrapolated varyings) went
 * through the bloom's mip chain into every pixel. `canvas.spec.ts` runs Low (no MSAA or bloom),
 * so it never saw it. This test sets no `quality`: WebKit reports an Apple GPU, so the game
 * picks its default, exactly as the phone does, and the test checks that it did.
 *
 * `?debug=gl` reports the canvas's average colour (a grid of samples); `?phase=night` starts Day
 * 1 at night (test and preview builds), with the player at the camp beside the fire. Each test
 * saves the frame it measured as `<phase>-medium.png` in its output folder (CI uploads them).
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });

/** Luma (0..255) the frame must stay above. Broken frames measured 3.4 in DAY and at NIGHT. */
const MIN_LUMA = { DAY: 40, NIGHT: 12 } as const;

async function startSinglePlayer(page: Page, query: string): Promise<void> {
  // `dynres=0.6` pins Medium's dynamic-resolution floor, where a phone's 30 fps touch target
  // takes it (#198). It is the same pipeline (MSAA, bloom, half float) with fewer pixels, so the
  // runner's software GL loads and draws it in time.
  await page.goto(`./?debug=gl&dynres=0.6${query}`);
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  // Ten frames of the full scene: the sky starts at the launch's phase (no easing), and a NaN
  // pixel blacks out the very first frame it reaches the bloom. Medium runs at a few frames per
  // second on the CI runner's software GL, so the count stays small.
  await expect(page.getByTestId('gl-debug-overlay')).toContainText(/frames ([1-9]\d|\d{3,})/);
}

async function overlayText(page: Page): Promise<string> {
  return (await page.getByTestId('gl-debug-overlay').textContent()) ?? '';
}

/**
 * The next frame the game draws, as PNG bytes. The overlay reads it in the same task as the draw
 * (the events are `CAPTURE_REQUEST` / `CAPTURE_RESULT` in gl-debug-overlay.ts), because a
 * screenshot of a WebGL page in headless WebKit can show a cleared drawing buffer.
 */
async function captureFrame(page: Page): Promise<Buffer> {
  const url = await page.getByTestId('gl-debug-overlay').evaluate(
    (el) =>
      new Promise<string>((resolve) => {
        el.addEventListener('fch:gl-captured', (e) => resolve((e as CustomEvent<string>).detail), {
          once: true,
        });
        el.dispatchEvent(new Event('fch:gl-capture'));
      }),
  );
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

function measure(text: string) {
  return {
    preset: /preset (\w+)/.exec(text)?.[1],
    luma: Number(/luma ([\d.]+)/.exec(text)?.[1] ?? NaN),
    black: Number(/black (\d+)%/.exec(text)?.[1] ?? NaN),
  };
}

for (const phase of ['DAY', 'NIGHT'] as const) {
  test(`WebKit at the iPhone's preset: the ${phase} scene is lit`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await startSinglePlayer(page, phase === 'NIGHT' ? '&phase=night' : '');
    // The HUD shows the phase the sim started at (`Day 1` / `Night 1`).
    await expect(page.getByTestId('phase')).toContainText(phase === 'DAY' ? 'Day 1' : 'Night 1');
    const first = await overlayText(page);
    // The phone's preset, with its MSAA, bloom and half-float scene target.
    expect(measure(first).preset).toBe('MEDIUM');
    expect(first).toMatch(/post\.target=RGBA16F×[1-9]/);
    // The overlay re-samples the canvas twice a second: the frame must come up lit. A broken
    // frame stays black (luma 3.4 on the commit this guards against) and times out here,
    // reporting the last luma it read.
    await expect
      .poll(async () => measure(await overlayText(page)).luma, { message: `${phase} luma` })
      .toBeGreaterThan(MIN_LUMA[phase]);
    const text = await overlayText(page);
    console.log(text);
    expect(measure(text).black).toBeLessThan(50);
    expect(errors).toEqual([]);
    const png = await captureFrame(page);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    await writeFile(testInfo.outputPath(`${phase.toLowerCase()}-medium.png`), png);
  });
}
