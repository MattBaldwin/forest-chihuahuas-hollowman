import { expect, test } from '@playwright/test';
import { hostGame, openPlayer } from '../support/players';

const CLIENT_URL = (process.env.STAGING_CLIENT_URL ?? '').replace(/\/+$/, '');
const SERVER_URL = (process.env.STAGING_SERVER_URL ?? '').replace(/\/+$/, '');

test.skip(!CLIENT_URL || !SERVER_URL, 'set STAGING_CLIENT_URL and STAGING_SERVER_URL');

test('the server is up over TLS and only answers the client origin', async ({ request }) => {
  expect(SERVER_URL.startsWith('https://')).toBe(true);
  expect(CLIENT_URL.startsWith('https://')).toBe(true);

  const health = await request.get(`${SERVER_URL}/health`);
  expect(health.ok()).toBe(true);
  expect(await health.json()).toMatchObject({ status: 'ok' });

  const allowed = await request.get(`${SERVER_URL}/health`, {
    headers: { origin: new URL(CLIENT_URL).origin },
  });
  expect(allowed.headers()['access-control-allow-origin']).toBe(new URL(CLIENT_URL).origin);

  const other = await request.get(`${SERVER_URL}/health`, {
    headers: { origin: 'https://not-our-game.example' },
  });
  expect(other.headers()['access-control-allow-origin']).toBeUndefined();
});

test('two browsers host and join one game over secure WebSockets', async ({ browser }) => {
  const ana = await openPlayer(browser, 'Staging Ana');
  const code = await hostGame(ana);

  const bo = await openPlayer(browser, 'Staging Bo', `/join/${code}`);
  await expect(bo.getByTestId('join-code-input')).toHaveValue(code);
  await bo.getByTestId('join-submit').click();

  for (const page of [ana, bo]) {
    await expect(page.getByTestId('lobby-code')).toHaveText(code);
    await expect(page.getByTestId('lobby-player')).toHaveCount(2);
  }
});
