import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 blind review of 6b8eaa8b, point 3: no name label beside a lit REVIVE at all. The row at the
 * top already names the teammate, and a label by the button landed on an enemy and seemed to name
 * them. So while Use says REVIVE, nothing by it names anyone (neither the old revive label nor the
 * name beside Use). The teammate in reach is still drawn nearly solid (0.88, a fade: bible
 * non-negotiable 8). The sparring teen goes down at the player's feet (`?spar=1`), in reach of Use.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: lit REVIVE names nobody beside it; their body is nearly solid`, async ({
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
      await expect(page.locator('[data-touch-button="interact"]')).toContainText(/revive/i, {
        timeout: 90_000,
      });
      // Over a second of frames: REVIVE lit, no name by it anywhere, the body drawn nearly solid.
      const frames = await page.evaluate(
        () =>
          new Promise<
            {
              revive: boolean;
              names: string[];
              row: string;
              opacity: number[];
              hollow: boolean;
              fill: string;
              onRing: { id: string; yields: boolean }[];
            }[]
          >((done) => {
            const combat = (
              window as unknown as { __FCH_COMBAT__: { opacity(id: number): number | null } }
            ).__FCH_COMBAT__;
            const out: Parameters<typeof done>[0] = [];
            const step = () => {
              const state = (
                window as unknown as {
                  __FCH__: { game: { getState(): { entities: Record<string, unknown> } } };
                }
              ).__FCH__.game.getState();
              const downed = Object.entries(state.entities)
                .filter(([, e]) => (e as { player?: { downed?: unknown } }).player?.downed)
                .map(([id]) => combat.opacity(Number(id)) ?? -1);
              out.push({
                revive: /revive/i.test(
                  document.querySelector('[data-touch-button="interact"]')?.textContent ?? '',
                ),
                names: Array.from(
                  document.querySelectorAll(
                    '[data-testid="touch-revive-name"], [data-testid="touch-use-name"]',
                  ),
                ).map((el) => el.textContent ?? ''),
                row: document.querySelector('[data-testid="downed-row"]')?.textContent ?? '',
                opacity: downed,
                ...(() => {
                  // Point 2: REVIVE on the body is hollow (no fill); every other control on the pink
                  // ring gives way.
                  const use = document.querySelector<HTMLElement>('[data-touch-button="interact"]');
                  const before = use ? getComputedStyle(use, '::before') : null;
                  const ring = (
                    window as unknown as {
                      __FCH_TAGS__?: {
                        namedRingBox(): {
                          left: number;
                          top: number;
                          right: number;
                          bottom: number;
                        } | null;
                      };
                    }
                  ).__FCH_TAGS__?.namedRingBox();
                  const onRing = ring
                    ? Array.from(
                        document.querySelectorAll<HTMLElement>(
                          '[data-touch-button][data-visible="true"]',
                        ),
                      )
                        .filter((el) => el !== use)
                        .filter((el) => {
                          const r = el.getBoundingClientRect();
                          return (
                            r.left < ring.right &&
                            r.right > ring.left &&
                            r.top < ring.bottom &&
                            r.bottom > ring.top
                          );
                        })
                        .map((el) => ({
                          id: el.dataset.touchButton ?? '',
                          yields: el.dataset.yield === 'true',
                        }))
                    : [];
                  return {
                    hollow: use?.dataset.hollow === 'true',
                    fill: before ? `${before.backgroundImage} ${before.backgroundColor}` : '',
                    onRing,
                  };
                })(),
              });
              if (out.length >= 60) done(out);
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      let lit = 0;
      for (const [i, f] of frames.entries()) {
        const at = `frame ${i}`;
        expect(f.opacity.length, `${at}: the teen is down`).toBeGreaterThan(0);
        // Nearly solid, still a fade: bible non-negotiable 8 (TEEN downed: cut-away or fade).
        for (const o of f.opacity)
          expect(o, `${at}: drawn nearly solid`).toBeGreaterThanOrEqual(0.879);
        if (!f.revive) continue;
        lit++;
        expect(f.names, `${at}: no name beside REVIVE`).toEqual([]);
        // The row at the top names them instead.
        expect(f.row, `${at}: the row at the top names them`).toMatch(/Sparring teen/);
        if (f.hollow)
          expect(f.fill, `${at}: REVIVE on the body has no fill`).toBe('none rgba(0, 0, 0, 0)');
        for (const o of f.onRing)
          expect(o.yields, `${at}: ${o.id} on the ring gives way`).toBe(true);
      }
      expect(lit, 'REVIVE was lit').toBeGreaterThan(30);
      note(
        `${name}: hollow REVIVE in ${frames.filter((f) => f.hollow).length} frames; on the ring: ` +
          ([...new Set(frames.flatMap((f) => f.onRing.map((o) => o.id)))].join(', ') || 'none'),
      );
    } finally {
      await context.close();
    }
  });
}
