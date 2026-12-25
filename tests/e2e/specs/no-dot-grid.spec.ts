import { expect, test } from '@playwright/test';
import { dotGrids, lumaOf } from '../support/dot-grid';
import { openPlayer } from '../support/players';

interface ShadeHandle {
  dark(reach?: number, below?: number): { name: string }[];
}

/** Plants of the single-player world, each stood close enough to that it gives way (#293). */
const PLANTS = [
  { what: 'a sapling', x: 53.02, z: 33.06, away: 2.1, beside: 0.8, up: 1.4 },
  { what: 'a trunk', x: 55.36, z: 44.27, away: 1.9, beside: 0.45, up: 1.8 },
  { what: 'a conifer', x: 51.2, z: 35.52, away: 2.3, beside: 0.9, up: 2.6 },
];

/**
 * Foliage near the camera was faded out against a pattern of dots, which at native size reads as
 * pixelated. The dither measured 0.6 to 0.75 in five of these six views; leaves,
 * bark and litter alone stay under 0.3 (0.36 at a phone's pixel density).
 */
test('nothing near the camera is drawn as a grid of dots', async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await openPlayer(browser, 'Dots', '/');
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Shader Error')) errors.push(m.text());
  });
  await page.evaluate(() =>
    Object.assign(window, { __FCH_FORCE_WARMUP__: true, __FCH_PHASE__: 'DAY' }),
  );
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => '__FCH_SHADE__' in window, null, { timeout: 60_000 });
  // Buttons and letters are not scenery.
  await page.addStyleTag({ content: '[data-testid=game-hud] { opacity: 0 !important }' });
  for (const [width, height] of [
    [390, 844],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const p of PLANTS) {
      await page.evaluate((view) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: view }), {
        from: [p.x - p.away, p.up, p.z],
        at: [p.x, p.up - 0.2, p.z + p.beside],
        fov: 60,
      });
      await page.waitForTimeout(5000);
      const near = await page.evaluate(() =>
        (window as unknown as { __FCH_SHADE__: ShadeHandle }).__FCH_SHADE__
          .dark(6, Infinity)
          .map((o) => o.name)
          .join(),
      );
      // The forest really is there: a shader that fails to compile draws no dots either.
      expect(near).toContain('forest-undergrowth');
      const tiles = dotGrids(await lumaOf(page));
      expect(tiles.length).toBeGreaterThan(20);
      expect(
        tiles[0]!.grid,
        `${p.what}, ${width}x${height}: ${JSON.stringify(tiles.slice(0, 5))}`,
      ).toBeLessThan(0.5);
    }
  }
  expect(errors).toEqual([]);
  await page.context().close();
});
