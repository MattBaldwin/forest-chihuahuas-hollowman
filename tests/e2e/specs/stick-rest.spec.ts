import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 rule 4 (blind review of f99d4d4d): the stick at rest covered the camp fire and the ring on
 * the ground. At rest it is a faint thin ring, no well and no knob; a thumb down fills it in.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

const look = () => {
  const base = document.querySelector<HTMLElement>('[data-testid="touch-stick"]')!;
  const knob = base.nextElementSibling as HTMLElement;
  const b = getComputedStyle(base);
  return {
    knob: getComputedStyle(knob).visibility,
    well: b.backgroundImage,
    shadow: b.boxShadow,
    border: parseFloat(b.borderTopWidth),
  };
};

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: the stick at rest is a thin ring; a thumb down fills it`, async ({ browser }) => {
    test.setTimeout(150_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&campfire=on&spawn=campfire');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      const rest = await page.evaluate(look);
      expect(rest.knob, 'no knob at rest').toBe('hidden');
      expect(rest.well, 'no filled well at rest').toBe('none');
      expect(rest.shadow, 'no inner shadow at rest').not.toMatch(/inset/);
      expect(rest.border, 'a thin ring').toBeLessThanOrEqual(2);
      const stick = (await page.getByTestId('touch-stick').boundingBox())!;
      const cdp = await context.newCDPSession(page);
      const at = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2, id: 1 };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
      await expect.poll(() => page.evaluate(look).then((l) => l.knob)).toBe('visible');
      expect((await page.evaluate(look)).well, 'the well fills with a thumb down').not.toBe('none');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => page.evaluate(look).then((l) => l.knob)).toBe('hidden');
    } finally {
      await context.close();
    }
  });
}
