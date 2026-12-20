import { defineConfig } from '@playwright/test';
import pages from './playwright.pages.config';

/**
 * The Pages preview build in real WebKit (#191, #192): the game scene must not be black. Same
 * server as the Pages smoke test (`playwright.pages.config.ts`), WebKit instead of Chromium.
 * Linux WebKit renders WebGL through its own GL backend, not Metal, so this complements the
 * iOS-rules emulation in the Chromium smoke test; it does not replace it.
 */
export default defineConfig({
  ...pages,
  testDir: './webkit',
  outputDir: './test-results-webkit',
  use: { baseURL: pages.use?.baseURL },
  projects: [{ name: 'webkit', use: { browserName: 'webkit' } }],
});
