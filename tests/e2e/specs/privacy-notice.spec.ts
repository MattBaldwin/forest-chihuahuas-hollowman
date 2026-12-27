import { devices, expect, test, type Page } from '@playwright/test';
import { acceptContentWarning, hostGame, openPlayer } from '../support/players';

/**
 * #244: the privacy notice, which discloses the Hollowman's AI chat (owner decision: no in-lobby
 * notice). It opens from the main menu's settings ("More") and from the lobby's game settings,
 * and reads (and scrolls) on a phone held sideways.
 */

async function expectNoticeOpen(page: Page): Promise<void> {
  const notice = page.getByTestId('privacy-notice');
  await expect(notice).toBeVisible();
  await expect(notice.getByRole('heading', { name: 'Privacy notice' })).toBeVisible();
  await expect(notice).toContainText('Anthropic');
  await expect(notice).toContainText('The Hollowman listens');
  await expect(notice).toBeFocused();
}

test('opens from the main menu settings and closes with the button or Escape', async ({ page }) => {
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-settings').click();
  const link = page.getByTestId('settings-privacy');
  await link.click();
  await expectNoticeOpen(page);
  await page.getByTestId('privacy-close').click();
  await expect(page.getByTestId('privacy-notice')).toHaveCount(0);
  // Focus goes back to the link that opened it.
  await expect(link).toBeFocused();

  await link.click();
  await expectNoticeOpen(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('privacy-notice')).toHaveCount(0);
  await expect(page.getByTestId('settings-panel')).toBeVisible();
});

test('opens from the lobby game settings, and the lobby has no AI notice', async ({ browser }) => {
  const page = await openPlayer(browser, 'Ana');
  try {
    await hostGame(page);
    const settings = page.getByTestId('lobby-settings');
    await expect(settings.getByTestId('setting-hollowman-listens')).toBeChecked();
    await expect(settings).not.toContainText('AI service');
    await expect(page.getByTestId('hollowman-notice')).toHaveCount(0);

    await settings.getByTestId('lobby-privacy').click();
    await expectNoticeOpen(page);
    await page.getByTestId('privacy-close').click();
    await expect(page.getByTestId('privacy-notice')).toHaveCount(0);
    await expect(page.getByTestId('lobby')).toBeVisible();
  } finally {
    await page.context().close();
  }
});

test.describe('iPhone 13 landscape (844×390)', () => {
  const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13 landscape'];
  test.use({ ...iPhone });

  test('the notice fits the width and scrolls to its end', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-settings').tap();
    await page.getByTestId('settings-privacy').tap();
    const notice = page.getByTestId('privacy-notice');
    await expect(notice).toBeVisible();

    // Nothing runs off the side, and body text stays at a readable size.
    const fit = await notice.evaluate((card) => {
      const scroller = card.parentElement!;
      const para = card.querySelector('section p')!;
      return {
        overflowX: scroller.scrollWidth - scroller.clientWidth,
        cardRight: card.getBoundingClientRect().right,
        fontPx: parseFloat(getComputedStyle(para).fontSize),
        scrolls: scroller.scrollHeight > scroller.clientHeight,
      };
    });
    expect(fit.overflowX).toBeLessThanOrEqual(0);
    expect(fit.cardRight).toBeLessThanOrEqual(844);
    expect(fit.fontPx).toBeGreaterThanOrEqual(15);
    expect(fit.scrolls).toBe(true);

    // The last section and the close button can be reached by scrolling.
    const close = page.getByTestId('privacy-close');
    await close.scrollIntoViewIfNeeded();
    await expect(notice.getByRole('heading', { name: 'Questions' })).toBeInViewport();
    await expect(close).toBeInViewport();
    await expectContactLink(page);
    await close.tap();
    await expect(notice).toHaveCount(0);
  });
});

/** The contact address (#248): a mailto link, in view at the end, at least 44 pt tall to tap. */
async function expectContactLink(page: Page) {
  const contact = page.getByTestId('privacy-contact');
  await contact.scrollIntoViewIfNeeded();
  await expect(contact).toBeInViewport();
  await expect(contact).toHaveText('privacy@pumpkinpatchgames.com');
  await expect(contact).toHaveAttribute('href', 'mailto:privacy@pumpkinpatchgames.com');
  const box = (await contact.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
}

test.describe('iPhone 13 portrait (390×844)', () => {
  const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
  test.use({ ...iPhone });

  test('the contact link at the end is a tappable mailto (#248)', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-settings').tap();
    await page.getByTestId('settings-privacy').tap();
    await expect(page.getByTestId('privacy-notice')).toBeVisible();
    await expectContactLink(page);
    // Nothing runs off the side upright either.
    const overflowX = await page
      .getByTestId('privacy-notice')
      .evaluate((card) => card.parentElement!.scrollWidth - card.parentElement!.clientWidth);
    expect(overflowX).toBeLessThanOrEqual(0);
  });
});
