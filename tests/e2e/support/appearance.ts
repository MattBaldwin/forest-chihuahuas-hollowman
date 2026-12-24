import { expect, type Page } from '@playwright/test';

/**
 * Watch for an element that may be on screen only briefly (#234), from before the action that
 * shows it. The interaction ring, for example, lives as long as its channel: 1.5-2.5 s. On a loaded
 * machine `keyboard.press` alone can take longer than that (its keyup waits for a busy page), so a
 * `toBeVisible()` started after the press can look after the ring has already gone, although the
 * game did everything right. A MutationObserver in the page notes the first time the element is
 * attached with a size, however short its life.
 *
 * Call before the action; await the returned function after it.
 */
export async function watchAppearance(page: Page, testId: string): Promise<() => Promise<void>> {
  const key = `__appeared_${testId.replace(/\W/g, '_')}`;
  await page.evaluate(
    ({ testId, key }) => {
      const w = window as unknown as Record<string, unknown>;
      w[key] = false;
      const seen = () => {
        const el = document.querySelector(`[data-testid="${testId}"]`);
        return !!el && el.getClientRects().length > 0;
      };
      if (seen()) {
        w[key] = true;
        return;
      }
      const observer = new MutationObserver(() => {
        if (!seen()) return;
        w[key] = true;
        observer.disconnect();
      });
      observer.observe(document, { subtree: true, childList: true });
    },
    { testId, key },
  );
  return () =>
    expect
      .poll(() => page.evaluate((k) => (window as unknown as Record<string, unknown>)[k], key), {
        message: `${testId} appeared`,
      })
      .toBe(true);
}
