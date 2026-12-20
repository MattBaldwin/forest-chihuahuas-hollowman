import { devices, expect, test, type Page } from '@playwright/test';

/**
 * #75: spatial audio on the iPhone path. Chromium at an iPhone's size, with touch, and with the
 * autoplay rule iOS Safari enforces (no audio until a user gesture). Audio must stay locked until
 * the first tap, unlock on it, and the game must then load and play its beds and music. The
 * real-WebKit check of the same unlock is `webkit/audio.spec.ts` (Pages preview workflow).
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({
  ...iPhone,
  viewport: { width: 390, height: 664 },
  launchOptions: {
    args: [
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=user-gesture-required',
    ],
  },
});

interface AudioDebug {
  running: boolean;
  music: string | null;
  beds: Record<string, number>;
}

const audioDebug = (page: Page) =>
  page.evaluate(() => (window as { __FCH_AUDIO__?: () => AudioDebug | null }).__FCH_AUDIO__?.());

test('audio stays locked until the first tap, then plays in the game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const audioFiles: string[] = [];
  page.on('requestfinished', (r) => {
    if (r.url().includes('/assets/audio/')) audioFiles.push(new URL(r.url()).pathname);
  });

  await page.goto('/?quality=low');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-audio', 'locked');

  // The first tap anywhere (here, the 18+ confirmation) unlocks audio.
  await page.getByTestId('age-confirm').tap();
  await expect(root).toHaveAttribute('data-audio', 'running');

  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();

  // Single player starts by day at the camp: the day bed and the calm music.
  await expect.poll(async () => (await audioDebug(page))?.running).toBe(true);
  await expect.poll(async () => (await audioDebug(page))?.music).toBe('CALM');
  const debug = await audioDebug(page);
  expect(Object.keys(debug?.beds ?? {})).toContain('sound.autumn-day');
  await expect.poll(() => audioFiles.some((f) => f.includes('/ambience/autumn-day.'))).toBe(true);
  await expect.poll(() => audioFiles.some((f) => f.includes('/music/calm-cello.'))).toBe(true);
  expect(errors).toEqual([]);
});

test('volume settings apply and are remembered', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-settings').tap();
  const music = page.getByTestId('volume-music');
  await expect(music).toBeVisible();
  await music.fill('0.25');
  await page.reload();
  await page.getByTestId('menu-settings').tap();
  await expect(page.getByTestId('volume-music')).toHaveValue('0.25');
  await expect(page.getByTestId('volume-master')).toHaveValue('0.8');
});
