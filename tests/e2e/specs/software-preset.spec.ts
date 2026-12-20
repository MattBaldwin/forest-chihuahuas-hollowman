import { expect, test } from '@playwright/test';
import { acceptContentWarning } from '../support/players';

/**
 * #178: CI renders on SwiftShader, a software rasterizer, so the game starts on Low and says why.
 * The notice links to the graphics setting and can be closed; a preset the player picks wins.
 */
test('a software renderer starts on Low with a notice; a picked preset wins', async ({ page }) => {
  await page.goto('/');
  await acceptContentWarning(page);
  const notice = page.getByTestId('software-notice');
  await expect(notice).toHaveAttribute('role', 'status');
  await expect(notice).toContainText('No GPU acceleration');

  // The link opens settings with focus on the quality picker, which shows Low.
  await page.getByTestId('software-notice-settings').click();
  const quality = page.getByTestId('settings-quality');
  const preset = (name: string) => quality.getByRole('radio', { name });
  await expect(preset('Low')).toBeFocused();
  await expect(preset('Low')).toBeChecked();

  // Closing it is remembered; the default is still decided afresh at every launch.
  await page.getByRole('button', { name: 'Close the GPU notice' }).click();
  await expect(notice).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(notice).toHaveCount(0);
  await page.getByTestId('menu-settings').click();
  await expect(preset('Low')).toBeChecked();

  // A preset the player picks is kept over the software default.
  await preset('Medium').check();
  await page.reload();
  await page.getByTestId('menu-settings').click();
  await expect(preset('Medium')).toBeChecked();

  // An explicit ?quality= wins too.
  await page.goto('/?quality=high');
  await page.getByTestId('menu-settings').click();
  await expect(preset('High')).toBeChecked();
});
