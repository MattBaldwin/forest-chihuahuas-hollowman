import { devices, expect, test } from '@playwright/test';

/**
 * #75: in real WebKit (the engine iOS Safari runs), at an iPhone's size, audio is locked until
 * the first tap and the tap unlocks it: the AudioContext is created and resumed inside the
 * gesture. `<html data-audio>` reports the context's state in every build.
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });

test('WebKit: the first tap unlocks audio', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('./?quality=low');
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-audio', 'locked');
  await page.getByTestId('age-confirm').tap();
  await expect(root).toHaveAttribute('data-audio', 'running');
  expect(errors).toEqual([]);
});
