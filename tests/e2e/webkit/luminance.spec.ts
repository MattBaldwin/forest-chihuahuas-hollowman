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
 * 1 at night (test and preview builds), with the player at the camp beside the fire.
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });

/** Luma (0..255) the frame must stay above. Broken frames measured 3.4 in DAY and at NIGHT. */
const MIN_LUMA = { DAY: 40, NIGHT: 12 } as const;

async function startSinglePlayer(page: Page, query: string): Promise<string> {
  await page.goto(`./?debug=gl${query}`);
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  const overlay = page.getByTestId('gl-debug-overlay');
  // Enough frames for the sky to settle and the bloom to have run on a full scene.
  await expect(overlay).toContainText(/frames ([3-9]\d|\d{3,})/);
  const text = (await overlay.textContent()) ?? '';
  console.log(text);
  return text;
}

function measure(text: string) {
  return {
    preset: /preset (\w+)/.exec(text)?.[1],
    luma: Number(/luma ([\d.]+)/.exec(text)?.[1] ?? NaN),
    black: Number(/black (\d+)%/.exec(text)?.[1] ?? NaN),
  };
}

for (const phase of ['DAY', 'NIGHT'] as const) {
  test(`WebKit at the iPhone's preset: the ${phase} scene is lit`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const text = await startSinglePlayer(page, phase === 'NIGHT' ? '&phase=night' : '');
    const m = measure(text);
    // The HUD shows the phase the sim started at (`Day 1` / `Night 1`).
    await expect(page.getByTestId('phase')).toContainText(phase === 'DAY' ? 'Day 1' : 'Night 1');
    // The phone's preset, with its MSAA, bloom and half-float scene target.
    expect(m.preset).toBe('MEDIUM');
    expect(text).toMatch(/post\.target=RGBA16F×[1-9]/);
    // Native-resolution capture of what the guard measured, for review.
    await page.screenshot({ path: info.outputPath(`iphone-${phase.toLowerCase()}.png`) });
    expect(m.luma).toBeGreaterThan(MIN_LUMA[phase]);
    expect(m.black).toBeLessThan(50);
    expect(errors).toEqual([]);
  });
}
