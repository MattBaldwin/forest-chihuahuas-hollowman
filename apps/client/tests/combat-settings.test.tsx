import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { IMPACT_EFFECT_LEVELS } from '../src/combat-fx/impact-feel';
import { createAppStore } from '../src/state/app-store';
import { AppStoreContext } from '../src/ui/app-context';
import { CombatSettings } from '../src/ui/screens/settings/CombatSettings';

describe('combat settings (#40, in the #213 Settings panel)', () => {
  it('offers Reduce gore as a switch and every impact level as a segment', () => {
    const html = renderToStaticMarkup(
      <AppStoreContext.Provider value={createAppStore()}>
        <CombatSettings />
      </AppStoreContext.Provider>,
    );
    expect(html).toContain('data-testid="settings-combat"');
    expect(html).toMatch(/role="switch"[^>]*data-testid="settings-reduce-gore"/);
    expect(html).toContain('data-testid="settings-impact-effects"');
    for (const level of IMPACT_EFFECT_LEVELS) {
      expect(html).toContain(`data-testid="settings-impact-effects-${level.toLowerCase()}"`);
    }
  });
});
