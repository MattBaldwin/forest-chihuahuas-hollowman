import {
  expect,
  type Browser,
  type Page,
  type PlaywrightWorkerArgs,
  type PlaywrightWorkerOptions,
} from '@playwright/test';
import { note, watchPage } from './diagnostics';

/**
 * A browser of a player's own, launched like the test's (ADR 0028): every player beyond the first
 * who enters the game needs one, so no two game pages share a GPU process. Close it after the test.
 */
export function launchPlayerBrowser({
  playwright,
  browserName,
  launchOptions,
}: Pick<
  PlaywrightWorkerArgs & PlaywrightWorkerOptions,
  'playwright' | 'browserName' | 'launchOptions'
>): Promise<Browser> {
  return playwright[browserName].launch(launchOptions);
}

/** One player: a browser context of its own (separate storage, like a separate person). */
export async function openPlayer(browser: Browser, name: string, path = '/'): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await watchPage(page, name);
  page.on('pageerror', (error) => {
    throw new Error(`${name}: uncaught page error: ${error.message}`);
  });
  await page.goto(path);
  await acceptContentWarning(page);
  await page.getByTestId('display-name').fill(name);
  note(`${name}: at the menu`);
  return page;
}

/** A fresh browser shows the 18+ content warning first (#93): confirm it like a player would. */
export async function acceptContentWarning(page: Page): Promise<void> {
  await page.getByTestId('age-confirm').click();
  await expect(page.getByTestId('age-gate')).toHaveCount(0);
}

/** Host a game from the main menu and return its code. */
export async function hostGame(page: Page): Promise<string> {
  await page.getByTestId('menu-host').click();
  const code = page.getByTestId('lobby-code');
  await expect(code).toHaveText(/^[A-Z0-9]{6}$/);
  return (await code.textContent())!.trim();
}

/** Display names of the players this page has in its game world (from the entity mirror). */
export function playersInWorld(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    interface DevSession {
      mirror: {
        ids(): Iterable<number>;
        get(id: number): { player?: { displayName: string } } | undefined;
      };
      transform(id: number): unknown;
    }
    const session = (window as unknown as { __FCH_SESSION__?: DevSession }).__FCH_SESSION__;
    if (!session) return [];
    return [...session.mirror.ids()]
      .filter((id) => session.transform(id))
      .map((id) => session.mirror.get(id)?.player?.displayName)
      .filter((name): name is string => typeof name === 'string')
      .sort();
  });
}
