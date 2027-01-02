import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 rule 3 (blind review of f99d4d4d): in a fight only REVIVE and your own pack light Use. A
 * deadfall pile in reach with sparring fighters round the player: while the fight is on, Use
 * never says GATHER nor shows its glyph, lit or grey, and no ring is drawn round the pile. Both
 * ways up.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Frame {
  kind: string | null;
  threat: boolean;
  label: string;
  icon: string | null;
  ready: string | null;
  ring: boolean;
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: in a fight Use offers no GATHER and the pile no ring`, async ({ browser }) => {
    test.setTimeout(180_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1&spawn=resource-node.deadfall-pile');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      // The fight is on once Block shows (it shows only with a threat near).
      await expect(page.getByTestId('touch-block')).toHaveAttribute('data-visible', 'true', {
        timeout: 60_000,
      });
      const frames = await page.evaluate(
        () =>
          new Promise<Frame[]>((done) => {
            const w = window as unknown as {
              __FCH__: {
                interaction: { getState(): { prompt: { target: { kind: string } } | null } };
              };
              __FCH_COMBAT__: { useRing(): boolean };
            };
            const out: Frame[] = [];
            const step = () => {
              const use = document.querySelector<HTMLElement>('[data-testid="touch-interact"]');
              const block = document.querySelector<HTMLElement>('[data-testid="touch-block"]');
              out.push({
                kind: w.__FCH__.interaction.getState().prompt?.target.kind ?? null,
                threat: block?.dataset.visible === 'true',
                label: use?.textContent ?? '',
                icon:
                  use?.querySelector<HTMLElement>('[data-glyph-name]')?.dataset.glyphName ?? null,
                ready: use?.dataset.ready ?? null,
                ring: w.__FCH_COMBAT__.useRing(),
              });
              if (out.length >= 60) done(out);
              else requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }),
      );
      let held = 0;
      for (const [i, f] of frames.entries()) {
        if (!f.threat || f.kind !== 'RESOURCE_NODE') continue;
        held++;
        const at = `frame ${i}: ${JSON.stringify(f)}`;
        expect(f.label, `${at}: no GATHER on Use`).not.toMatch(/gather|strip/i);
        expect(f.icon ?? '', `${at}: no gather glyph`).not.toMatch(/gather|strip/i);
        expect(f.ready, `${at}: Use not lit`).not.toBe('true');
        expect(f.ring, `${at}: no ring round the pile`).toBe(false);
      }
      note(`${name}: ${held} frames in a fight with the pile in reach`);
      expect(held, 'the pile was in reach during the fight').toBeGreaterThan(10);
    } finally {
      await context.close();
    }
  });
}
