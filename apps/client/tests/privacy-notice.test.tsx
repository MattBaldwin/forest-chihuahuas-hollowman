import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { RECONNECT_WINDOW_MS } from '@fch/protocol';
import { DEFAULT_INFILTRATOR } from '@fch/sim';
import { describe, expect, it } from 'vitest';
import { createAppStore, type AppStore } from '../src/state/app-store';
import { App } from '../src/ui/App';
import { AppStoreContext } from '../src/ui/app-context';
import { SettingsPanel } from '../src/ui/screens/settings/SettingsPanel';
import {
  CONTACT_PLACEHOLDER,
  PRIVACY_NOTICE,
  type PrivacyBlock,
} from '../src/ui/screens/privacy/privacy-notice-text';

function render(store: AppStore, node = <App />) {
  return renderToStaticMarkup(
    <AppStoreContext.Provider value={store}>{node}</AppStoreContext.Provider>,
  );
}

/** Every word of the notice, as one string. */
const fullText = [
  PRIVACY_NOTICE.title,
  PRIVACY_NOTICE.intro,
  ...PRIVACY_NOTICE.sections.flatMap((s) => [
    s.heading,
    ...s.body.flatMap((b: PrivacyBlock) => (typeof b === 'string' ? [b] : b.list)),
  ]),
].join('\n');

describe('privacy notice (#244)', () => {
  it('is closed by default, opens over the current screen, and closes', () => {
    expect(render(createAppStore())).not.toContain('data-testid="privacy-notice"');
    // Server rendering reads a store's initial state, so open it there.
    const store = createAppStore({ privacyNotice: true });
    const html = render(store);
    expect(html).toContain('data-testid="main-menu"');
    expect(html).toContain('data-testid="privacy-notice"');
    expect(html).toContain('role="dialog"');
    for (const section of PRIVACY_NOTICE.sections) {
      expect(html).toContain(section.heading);
    }
    store.getState().showPrivacyNotice(false);
    expect(store.getState().privacyNotice).toBe(false);
  });

  it('is linked from the settings panel, next to the content warning', () => {
    const html = render(createAppStore(), <SettingsPanel />);
    const warning = html.indexOf('data-testid="settings-content-warning"');
    const privacy = html.indexOf('data-testid="settings-privacy"');
    expect(warning).toBeGreaterThan(-1);
    expect(privacy).toBeGreaterThan(warning);
  });

  it('discloses the Hollowman chat and keeps a contact placeholder for the owner', () => {
    expect(fullText).toContain('Anthropic');
    expect(fullText).toContain('The Hollowman listens');
    expect(fullText).toContain('Lobby chat is never sent');
    expect(fullText).toContain(CONTACT_PLACEHOLDER);
  });

  it('states the numbers the code actually uses', () => {
    // The chat lines in each prompt (sim Infiltrator config, ADR 0052).
    expect(fullText).toContain(`the last ${DEFAULT_INFILTRATOR.recentLines} in-game chat messages`);
    // The reconnect window (protocol constant).
    expect(fullText).toContain(`held for ${RECONNECT_WINDOW_MS / 60_000} minutes`);
    // Docker log rotation in production: max-size × max-file per service.
    const compose = readFileSync(
      new URL('../../../infra/compose/docker-compose.prod.yml', import.meta.url),
      'utf8',
    );
    const size = Number(/max-size:\s*'?(\d+)m/.exec(compose)?.[1]);
    const files = Number(/max-file:\s*'?(\d+)/.exec(compose)?.[1]);
    expect(fullText).toContain(`about ${size * files} MB for each service`);
  });
});
