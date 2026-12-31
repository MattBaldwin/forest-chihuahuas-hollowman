import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 rule 2 (blind review of f99d4d4d): a lit REVIVE always says whom, both ways up, as the
 * second line directly by the button, off every other control (upright the name beside Use had
 * no room and went). The teammate in
 * reach is drawn nearly solid (0.88, still a fade: bible non-negotiable 8), not as a see-through ghost. The sparring teen goes down at the player's
 * feet (`?spar=1`), in reach of Use.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: lit REVIVE names the teammate on the button; their body is nearly solid`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      const reviveName = page.getByTestId('touch-revive-name');
      await expect(reviveName).toBeVisible({ timeout: 90_000 });
      // Over a second of frames: the name is on, whole on screen, inside the button's column,
      // never on another control; nothing beside Use repeats it; the body drawn nearly solid.
      const vp = page.viewportSize()!;
      const frames = await page.evaluate(
        () =>
          new Promise<
            {
              name: string;
              box: Box | null;
              use: Box | null;
              others: { id: string; box: Box }[];
              beside: string | null;
              opacity: number[];
            }[]
          >((done) => {
            const box = (el: Element | null): Box | null => {
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
            };
            const combat = (
              window as unknown as { __FCH_COMBAT__: { opacity(id: number): number | null } }
            ).__FCH_COMBAT__;
            const out: Parameters<typeof done>[0] = [];
            const step = () => {
              const label = document.querySelector('[data-testid="touch-revive-name"]');
              const use = label?.closest<HTMLElement>('[data-touch-button]') ?? null;
              const state = (
                window as unknown as {
                  __FCH__: { game: { getState(): { entities: Record<string, unknown> } } };
                }
              ).__FCH__.game.getState();
              const downed = Object.entries(state.entities)
                .filter(([, e]) => (e as { player?: { downed?: unknown } }).player?.downed)
                .map(([id]) => combat.opacity(Number(id)) ?? -1);
              out.push({
                name: label?.textContent ?? '',
                box: box(label),
                use: box(use),
                others: Array.from(
                  document.querySelectorAll<HTMLElement>(
                    '[data-touch-button][data-visible="true"]',
                  ),
                )
                  .filter((el) => el !== use)
                  .map((el) => ({ id: el.dataset.touchButton ?? '', box: box(el)! })),
                beside:
                  document.querySelector('[data-testid="touch-use-name"]')?.textContent ?? null,
                opacity: downed,
              });
              if (out.length >= 60) done(out);
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      for (const [i, f] of frames.entries()) {
        const at = `frame ${i}`;
        expect(f.name, `${at}: the name`).toBe('Sparring teen');
        const b = f.box!;
        expect(b.left, `${at}: inside the left edge`).toBeGreaterThanOrEqual(0);
        expect(b.right, `${at}: inside the right edge`).toBeLessThanOrEqual(vp.width);
        expect(b.bottom, `${at}: inside the bottom`).toBeLessThanOrEqual(vp.height);
        // Directly by the button: within a few px of one of its sides, and never on it.
        const u = f.use!;
        const gap = Math.max(
          u.left - b.right,
          b.left - u.right,
          u.top - b.bottom,
          b.top - u.bottom,
        );
        expect(gap, `${at}: directly by REVIVE ${JSON.stringify(u)}`).toBeGreaterThanOrEqual(0);
        expect(gap, `${at}: directly by REVIVE ${JSON.stringify(u)}`).toBeLessThanOrEqual(6);
        for (const o of f.others) {
          const crosses =
            b.left < o.box.right &&
            o.box.left < b.right &&
            b.top < o.box.bottom &&
            o.box.top < b.bottom;
          expect(crosses, `${at}: off ${o.id} ${JSON.stringify(o.box)}`).toBe(false);
        }
        expect(f.beside, `${at}: not named twice`).toBeNull();
        expect(f.opacity.length, `${at}: the teen is down`).toBeGreaterThan(0);
        // Nearly solid, still a fade: bible non-negotiable 8 (TEEN downed: cut-away or fade).
        for (const o of f.opacity)
          expect(o, `${at}: drawn nearly solid`).toBeGreaterThanOrEqual(0.879);
      }
    } finally {
      await context.close();
    }
  });
}
