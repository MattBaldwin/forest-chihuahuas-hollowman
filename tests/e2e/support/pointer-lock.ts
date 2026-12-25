import { expect, type Page } from '@playwright/test';
import { note } from './diagnostics';

/**
 * Give the game the pointer before pressing its keys (#299). The game takes keys once the pointer
 * is locked to its canvas: click the canvas (away from the centre's prompts by default), then wait
 * for the game itself to say so (its "click to look around" hint goes).
 * `document.pointerLockElement` changes before the game's `pointerlockchange` handler runs, so a
 * key pressed on that alone could arrive while the game still thinks it is unlocked. (The game
 * also holds keys already down when the lock arrives, but a test should not lean on that.)
 *
 * `at` is where to click, as fractions of the canvas.
 */
export async function lockPointer(page: Page, at = { x: 0.25, y: 0.25 }): Promise<void> {
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('no game canvas');
  await page.mouse.click(box.x + box.width * at.x, box.y + box.height * at.y);
  await expect(page.getByTestId('lock-hint')).toHaveCount(0);
  note('pointer locked');
}
