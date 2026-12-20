import { BODY_FRAMES, HAIR_STYLES } from '@fch/protocol';
import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';

/** Players' browsers opened by the test, closed after it: a page left rendering slows later specs. */
const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo); // before closing: a failure prints what each browser was doing
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

/** The saved look's body frame and hairstyle (from the app store handle). */
function savedLook(page: Page): Promise<{ bodyFrame: string; hair: string }> {
  return page.evaluate(() => {
    interface DevApp {
      getState(): { settings: { appearance: { bodyFrame: string; hair: { style: string } } } };
    }
    const app = (window as unknown as { __FCH__: { app: DevApp } }).__FCH__.app;
    const { appearance } = app.getState().settings;
    return { bodyFrame: appearance.bodyFrame, hair: appearance.hair.style };
  });
}

test('the builder switches body frame with every hairstyle on both', async ({ browser }) => {
  const page = await openPlayer(browser, 'Builder');
  opened.push(page);
  await page.getByTestId('menu-character').click();
  await expect(page.getByTestId('builder')).toBeVisible();

  const male = page.getByTestId('builder-bodyFrame-MASCULINE');
  const female = page.getByTestId('builder-bodyFrame-FEMININE');
  await expect(male).toHaveText('Male');
  await expect(female).toHaveText('Female');

  await page.getByTestId('builder-hair-style').selectOption('LONG');
  await female.click();
  await expect(female).toHaveAttribute('aria-checked', 'true');
  await expect(male).toHaveAttribute('aria-checked', 'false');
  // Switching frame keeps the hairstyle.
  expect(await savedLook(page)).toEqual({ bodyFrame: 'FEMININE', hair: 'LONG' });

  // Every hairstyle is offered, and can be chosen, on both frames.
  for (const frame of BODY_FRAMES) {
    await page.getByTestId(`builder-bodyFrame-${frame}`).click();
    const options = page.getByTestId('builder-hair-style').locator('option');
    await expect(options).toHaveCount(HAIR_STYLES.length);
    for (const style of HAIR_STYLES) {
      await page.getByTestId('builder-hair-style').selectOption(style);
      expect(await savedLook(page)).toEqual({ bodyFrame: frame, hair: style });
    }
  }

  // The choice is kept for next time.
  await female.click();
  await page.reload();
  await page.getByTestId('menu-character').click();
  await expect(page.getByTestId('builder-bodyFrame-FEMININE')).toHaveAttribute(
    'aria-checked',
    'true',
  );
});
