import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 rule 5, "one gold thing" (blind review of f99d4d4d): during the walking lesson FEED was the
 * brightest thing on screen. While the guide asks the player to walk, the stick is lit (a gold
 * ring and glow, even at rest) and FEED, lit beside the fire, is calm: its rim fainter than the
 * stick's and no glow. Both ways up.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

const alpha = (c: string) => {
  const m = /rgba?\(([^)]+)\)/.exec(c);
  if (!m) return 0;
  const p = m[1]!.split(/[ ,/]+/).filter(Boolean);
  return p.length > 3 ? Number(p[3]) : 1;
};

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: walking lesson: the stick is lit, FEED is calm`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&guide=1&campfire=on&spawn=campfire');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId('guide-line')).toContainText('Walk', { timeout: 30_000 });
      await expect(page.getByTestId('touch-interact')).toHaveAttribute('data-ready', 'true', {
        timeout: 30_000,
      });
      const look = await page.evaluate(() => {
        const stick = document.querySelector<HTMLElement>('[data-testid="touch-stick"]')!;
        const use = document.querySelector<HTMLElement>('[data-testid="touch-interact"]')!;
        const s = getComputedStyle(stick);
        const b = getComputedStyle(use, '::before');
        const a = getComputedStyle(use, '::after');
        return {
          stickGuide: stick.dataset.guide ?? null,
          useGuide: use.dataset.guide ?? null,
          verb: use.textContent ?? '',
          stickRim: s.borderTopColor,
          stickWidth: parseFloat(s.borderTopWidth),
          stickGlow: s.boxShadow,
          useRim: b.borderTopColor,
          useWidth: parseFloat(b.borderTopWidth),
          useGlow: a.boxShadow,
        };
      });
      expect(look.verb).toMatch(/feed/i);
      expect(look.stickGuide).toBe('guided');
      expect(look.useGuide).toBe('calm');
      expect(alpha(look.stickRim)).toBe(1);
      expect(alpha(look.useRim)).toBeLessThan(0.5);
      expect(look.stickWidth).toBeGreaterThan(look.useWidth);
      expect(look.stickGlow, 'the stick glows').toMatch(/22px/);
      expect(look.useGlow, 'FEED has no glow').not.toMatch(/16px|22px/);
    } finally {
      await context.close();
    }
  });
}
