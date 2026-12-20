import { expect, test } from '@playwright/test';
import { hostGame, openPlayer, playersInWorld } from '../support/players';

test('two players: host, join by link, ready up, start and see each other in the world', async ({
  browser,
}) => {
  const ana = await openPlayer(browser, 'Ana');
  const pages = [ana];
  try {
    const code = await hostGame(ana);

    // Bo follows the share link: the join panel opens with the code filled in.
    const bo = await openPlayer(browser, 'Bo', `/join/${code}`);
    pages.push(bo);
    await expect(bo.getByTestId('join-code-input')).toHaveValue(code);
    await bo.getByTestId('join-submit').click();

    for (const page of [ana, bo]) {
      await expect(page.getByTestId('lobby-code')).toHaveText(code);
      await expect(page.getByTestId('lobby-player')).toHaveCount(2);
    }
    await expect(bo.getByTestId('lobby-start')).toHaveCount(0); // only the host starts

    await bo.getByTestId('lobby-ready').click();
    await expect(ana.getByTestId('lobby-start')).toBeEnabled();
    await ana.getByTestId('lobby-start').click();

    for (const page of [ana, bo]) {
      await expect(page.getByTestId('game-hud')).toBeVisible();
      await expect.poll(() => playersInWorld(page)).toEqual(['Ana', 'Bo']);
    }
  } finally {
    // Close the players' browsers: two in-game pages left rendering slow the specs after this one.
    await Promise.all(pages.map((page) => page.context().close()));
  }
});
