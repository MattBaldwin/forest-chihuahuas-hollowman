import { devices, expect, test } from '@playwright/test';
import { acceptContentWarning } from '../support/players';

/**
 * #213: the Settings panel in the HUD style. Real inputs under the drawing: a slider shows its
 * value and is at least 44 px tall, Invert Y is a switch, and the mouse-only settings are shown
 * only when the primary pointer is a mouse.
 */
test.describe('desktop', () => {
  test('mouse settings are shown and work; sliders show their value', async ({ page }) => {
    await page.goto('/');
    await acceptContentWarning(page);
    await page.getByTestId('menu-settings').click();
    const panel = page.getByTestId('settings-panel');
    await expect(panel).toBeVisible();

    // Section headers are real headings; the controls are labelled.
    for (const name of ['Graphics', 'Controls', 'Sound', 'More']) {
      await expect(panel.getByRole('heading', { name, exact: true })).toBeVisible();
    }
    const sensitivity = panel.getByRole('slider', { name: 'Mouse sensitivity' });
    await expect(sensitivity).toBeVisible();
    const box = await sensitivity.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);

    // The value is shown and spoken.
    await sensitivity.fill('3');
    await expect(sensitivity).toHaveAttribute('aria-valuetext', '3.0×');
    await expect(panel.getByText('3.0×')).toBeVisible();

    // Invert Y is a switch; the whole row toggles it, and it is remembered.
    const invert = panel.getByRole('switch', { name: 'Invert Y' });
    await expect(invert).not.toBeChecked();
    await panel.getByText('Invert Y').click();
    await expect(invert).toBeChecked();
    await page.reload();
    await page.getByTestId('menu-settings').click();
    await expect(page.getByRole('switch', { name: 'Invert Y' })).toBeChecked();

    // Keyboard reaches the quality radios and changes the preset.
    const quality = page.getByTestId('settings-quality');
    await quality.getByRole('radio', { name: 'Low' }).check();
    await quality.getByRole('radio', { name: 'Low' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(quality.getByRole('radio', { name: 'Medium' })).toBeChecked();
    await expect(quality.getByRole('radio', { name: 'Medium' })).toBeFocused();
  });
});

test.describe('touch', () => {
  const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
  test.use({ ...iPhone });

  test('mouse-only settings are hidden on a touch screen', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-settings').tap();
    const panel = page.getByTestId('settings-panel');
    await expect(panel.getByTestId('settings-sound')).toBeVisible();
    await expect(panel.getByTestId('settings-controls')).toHaveCount(0);
    await expect(panel.getByRole('slider', { name: 'Mouse sensitivity' })).toHaveCount(0);

    // Quality segments are real radios covering at least 44 px of height: a tap picks one.
    const medium = page.getByTestId('settings-quality').getByRole('radio', { name: 'Medium' });
    const box = await medium.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await medium.tap();
    await expect(medium).toBeChecked();
  });
});
