import { expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #64 part b: recruiting a wild chihuahua, end to end in the real client. The test launch
 * `?kit=1&spawn=chihuahua.standard` starts single player with the kit (marshmallows included) and
 * a wild Standard chihuahua within reach. Meet it, offer, name it, and it is in the party list.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

test('meet a wild chihuahua, offer, name it, and it is in the party', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/?kit=1&spawn=chihuahua.standard');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();

  // Meet: what it asks for, said on a button.
  const methods = page.getByTestId('chihuahua-methods');
  await expect(methods).toBeVisible({ timeout: 15_000 });
  const offer = page.getByTestId('recruit-method-0');
  await expect(offer).toHaveText(/^OFFER 1 MARSHMALLOW/);
  note('a wild chihuahua in reach; offering');

  // Offer: hold still while it takes it. It joins under its type's name at once.
  await offer.click();
  const party = page.getByTestId('party-member');
  await expect(party).toHaveCount(1, { timeout: 10_000 });
  await expect(party.first()).toHaveText('Standard');
  await expect(page.getByTestId('chihuahua-notice')).toHaveText('Standard joins your party');
  await expect(methods).toBeHidden();

  // Name: a small prompt that doesn't stop play. A blocked name is refused with a reason (the
  // server judges); a good one replaces the type name in the party list, drawn as text.
  const prompt = page.getByTestId('name-prompt');
  await expect(prompt).toBeVisible();
  await page.getByTestId('name-input').fill('<b>Biscuit</b>');
  await page.getByTestId('name-submit').click();
  await expect(page.getByTestId('chihuahua-notice')).toHaveText(/^Letters, numbers/);
  await expect(prompt).toBeVisible();
  await page.getByTestId('name-input').fill('Biscuit');
  await page.getByTestId('name-submit').click();
  await expect(party.first()).toHaveText('Biscuit');
  await expect(prompt).toBeHidden();
  note('recruited and named Biscuit');
});
