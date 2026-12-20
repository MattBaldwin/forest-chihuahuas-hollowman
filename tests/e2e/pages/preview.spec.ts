import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { devices, expect, test, type Page } from '@playwright/test';
import { IOS_FLOAT_FILTERING_SCRIPT } from '../support/ios-webgl';
import { PAGES_BASE } from '../support/pages-env';

/**
 * The GitHub Pages preview build (#163): static, single player, under a sub-path, no server.
 *
 * Every request must stay under the base path and succeed. A request outside it, a 4xx/5xx, or a
 * sub-resource answered with HTML (the preview server's SPA fallback for a missing file) fails.
 *
 * `PAGES_CAPTURE_DIR=<dir>` also saves review captures there.
 */
const captureDir = process.env.PAGES_CAPTURE_DIR;

async function capture(page: Page, name: string): Promise<void> {
  if (!captureDir) return;
  mkdirSync(captureDir, { recursive: true });
  await page.screenshot({ path: join(captureDir, `${name}.png`) });
}

function watchRequests(page: Page): string[] {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
  page.on('requestfailed', (request) => {
    problems.push(`failed: ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.protocol.startsWith('http') && !url.pathname.startsWith(PAGES_BASE))
      problems.push(`outside the base path: ${request.url()}`);
  });
  page.on('response', (response) => {
    const request = response.request();
    if (request.isNavigationRequest()) return;
    if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
    else if ((response.headers()['content-type'] ?? '').includes('text/html'))
      problems.push(`HTML instead of the file (missing?): ${response.url()}`);
  });
  return problems;
}

/** Two rendered frames after the condition, so the first frame has been presented. */
async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });

  test('menu loads under the sub-path and single player reaches its first frame', async ({
    page,
  }) => {
    const problems = watchRequests(page);
    await page.goto('./');
    await expect(page.getByTestId('age-gate')).toBeVisible();
    await page.getByTestId('age-confirm').click();
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await capture(page, 'desktop-menu');

    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();
    await expect(page.getByTestId('loading-screen')).toBeHidden();
    await twoFrames(page);
    // Give background loads (decoders, models, fonts, the sim worker) time to settle and report.
    await page.waitForLoadState('networkidle');
    expect(problems).toEqual([]);
  });

  test('multiplayer explains it needs the live server', async ({ page }) => {
    const problems = watchRequests(page);
    await page.goto('./');
    await page.getByTestId('age-confirm').click();

    await page.getByTestId('menu-host').click();
    await expect(page.getByTestId('menu-notice')).toContainText('needs the live server');
    await expect(page.getByTestId('main-menu')).toBeVisible();
    await page.getByRole('button', { name: 'Dismiss' }).click();

    await page.getByTestId('menu-join').click();
    await expect(page.getByTestId('menu-notice')).toContainText('needs the live server');
    await expect(page.getByTestId('join-panel')).toHaveCount(0);
    expect(problems).toEqual([]);
  });

  test('a /join/CODE deep link shows the message after the 18+ gate', async ({ page }) => {
    const problems = watchRequests(page);
    await page.goto('./join/ABCDEF');
    await expect(page.getByTestId('age-gate')).toBeVisible();
    await page.getByTestId('age-confirm').click();
    await expect(page.getByTestId('menu-notice')).toContainText('needs the live server');
    await expect(page).toHaveURL(new RegExp(`${PAGES_BASE}$`));
    expect(problems).toEqual([]);
  });

  test('look-dev opens under the sub-path, only after the 18+ confirmation', async ({ page }) => {
    const problems = watchRequests(page);
    await page.goto('./lookdev');
    await expect(page.getByTestId('age-gate')).toBeVisible();
    await page.getByTestId('age-confirm').click();
    await expect(page.getByTestId('main-menu')).toBeVisible();

    await page.goto('./lookdev');
    await page.waitForFunction(
      () => (globalThis as { __lookdev?: { ready?: boolean } }).__lookdev?.ready === true,
    );
    await twoFrames(page);
    await page.waitForLoadState('networkidle');
    await capture(page, 'desktop-lookdev');
    expect(problems).toEqual([]);
  });

  test('no sourcemaps are published', async ({ page, request }) => {
    await page.goto('./');
    const scripts = await page
      .locator('script[src]')
      .evaluateAll((els) => els.map((el) => (el as HTMLScriptElement).src));
    expect(scripts.length).toBeGreaterThan(0);
    for (const src of scripts) {
      const body = await (await request.get(src)).text();
      expect(body).not.toContain('sourceMappingURL');
      const map = await request.get(`${src}.map`);
      expect((map.headers()['content-type'] ?? '').includes('json')).toBe(false);
    }
  });
});

// A 390×844 phone with touch, at its own pixel ratio (3): the whole screen, and what Safari
// leaves visible under its toolbars (390×664).
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
for (const height of [844, 664]) {
  test.describe(`phone 390×${height}`, () => {
    test.use({ ...iPhone, viewport: { width: 390, height } });

    /** Nothing overflows sideways, and the element is fully on screen. */
    async function expectOnScreen(page: Page, testId: string): Promise<void> {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, testId).not.toBeNull();
      const viewport = page.viewportSize()!;
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
      expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height);
    }

    test('the 18+ gate and the menu fit and work by touch', async ({ page }) => {
      const problems = watchRequests(page);
      await page.goto('./');
      await expect(page.getByTestId('age-gate')).toBeVisible();
      await capture(page, `phone-${height}-age-gate`);
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(390);

      await page.getByTestId('age-confirm').scrollIntoViewIfNeeded();
      await expectOnScreen(page, 'age-confirm');
      await page.getByTestId('age-confirm').tap();
      await expect(page.getByTestId('age-gate')).toHaveCount(0);

      await expect(page.getByTestId('main-menu')).toBeVisible();
      for (const id of [
        'display-name',
        'menu-character',
        'menu-single-player',
        'menu-host',
        'menu-join',
        'menu-settings',
      ])
        await expectOnScreen(page, id);
      await capture(page, `phone-${height}-menu`);

      await page.getByTestId('menu-host').tap();
      await expect(page.getByTestId('menu-notice')).toContainText('needs the live server');
      await expectOnScreen(page, 'menu-notice');
      await capture(page, `phone-${height}-multiplayer-notice`);

      // The settings panel opens below the fold on a short screen: it scrolls into reach.
      await page.getByTestId('menu-settings').tap();
      await page.getByTestId('settings-content-warning').scrollIntoViewIfNeeded();
      await expectOnScreen(page, 'settings-content-warning');
      await page.getByTestId('settings-content-warning').tap();
      await expect(page.getByTestId('age-gate')).toHaveAttribute('data-mode', 'REVIEW');
      expect(problems).toEqual([]);
    });
  });
}

// #191: on iOS Safari the game reached the HUD over a black scene. The post stack's grade LUT was
// a 32-bit float texture, which iOS cannot filter, so every pixel graded to black. Chromium here
// follows iOS's filtering rules (`support/ios-webgl.ts`), and `?debug=gl` reports the average
// colour of the canvas.
test.describe('phone, iOS float-filtering rules (#191)', () => {
  test.use({ ...iPhone, viewport: { width: 390, height: 664 } });

  async function sceneAverage(page: Page, query: string): Promise<{ luma: number; black: number }> {
    await page.addInitScript({ content: IOS_FLOAT_FILTERING_SCRIPT });
    await page.goto(`./?debug=gl&quality=medium${query}`);
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-single-player').tap();
    await expect(page.getByTestId('game-hud')).toBeVisible();
    await expect(page.getByTestId('loading-screen')).toBeHidden();
    const overlay = page.getByTestId('gl-debug-overlay');
    // The emulation is on: the extension iOS lacks is gone.
    await expect(overlay).toContainText('-OES_texture_float_linear');
    // Sampled after a few frames of play.
    await expect(overlay).toContainText(/frames ([2-9]\d|\d{3,})/);
    await expect(overlay).toContainText(/avg pixel rgb/);
    const text = (await overlay.textContent()) ?? '';
    const luma = Number(/luma ([\d.]+)/.exec(text)?.[1] ?? NaN);
    const black = Number(/black (\d+)%/.exec(text)?.[1] ?? NaN);
    return { luma, black };
  }

  test('the game scene is not black', async ({ page }) => {
    const problems = watchRequests(page);
    const { luma, black } = await sceneAverage(page, '');
    await capture(page, 'phone-ios-rules-game');
    expect(luma).toBeGreaterThan(8);
    expect(black).toBeLessThan(50);
    await expect(page.getByTestId('gl-debug-overlay')).toContainText('post.lut=RGBA16F');
    // #198: no mouse and keyboard hints on a touch screen (the bar also ran off both edges).
    await expect(page.getByTestId('lock-hint')).toHaveCount(0);
    await expect(page.getByTestId('game-hud')).not.toContainText(/mouse|click/i);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      390,
    );
    expect(problems).toEqual([]);
  });

  test('a 32-bit float LUT is black there: the emulation catches the bug', async ({ page }) => {
    const { luma, black } = await sceneAverage(page, '&floatlut');
    await capture(page, 'phone-ios-rules-float-lut');
    expect(luma).toBeLessThan(2);
    expect(black).toBeGreaterThan(90);
  });
});
