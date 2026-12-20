import { expect, test } from '@playwright/test';

test('first launch asks for 18+, remembers it, and settings can show it again', async ({
  page,
}) => {
  // A deep link is gated too: the join flow only opens after confirming.
  await page.goto('/join/ABCDEF');
  const gate = page.getByTestId('age-gate');
  await expect(gate).toContainText('Blood and gore');
  await expect(page.getByTestId('join-panel')).toHaveCount(0);

  await page.getByTestId('age-decline').click();
  await expect(page.getByTestId('age-declined')).toContainText('adults only');
  await page.getByTestId('age-back').click();

  await page.getByTestId('age-confirm').click();
  await expect(gate).toHaveCount(0);
  await expect(page.getByTestId('join-code-input')).toHaveValue('ABCDEF');

  await page.reload();
  await expect(page.getByTestId('main-menu')).toBeVisible();
  await expect(gate).toHaveCount(0);

  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-content-warning').click();
  await expect(gate).toHaveAttribute('data-mode', 'REVIEW');
  await page.getByTestId('age-review-close').click();
  await expect(gate).toHaveCount(0);
});
