import { StartScenarioType } from '@fch/content';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { PLAYABLE_STARTS, playableStart, previewsPlayableMenu } from '../src/net/playable-build';
import { createAppStore } from '../src/state/app-store';
import { AppStoreContext } from '../src/ui/app-context';
import { PlayableStarts } from '../src/ui/screens/PlayableStarts';

/** The playable build's starts (#393, owner order #308: three starts the owner can test). */
describe('playable starts', () => {
  it('offers the owner\u2019s three, each a start in content; failing flashlight stays test-kit only', () => {
    expect(PLAYABLE_STARTS.map((s) => s.id)).toEqual([
      'start-scenario.scratch',
      'start-scenario.midway',
      'start-scenario.endgame',
    ]);
    for (const { id } of PLAYABLE_STARTS)
      expect(gameContent().get(StartScenarioType, id), id).toBeDefined();
  });

  it('says where each start begins: at camp in the new look, and no lair', () => {
    for (const { line } of PLAYABLE_STARTS) expect(line).toMatch(/Starts at camp/);
    const endgame = PLAYABLE_STARTS.find((s) => s.id === 'start-scenario.endgame')!;
    expect(endgame.line).toMatch(/lair isn\u2019t in this build/);
    // The lines match what each scenario gives.
    for (const { id, line } of PLAYABLE_STARTS) {
      const s = gameContent().get(StartScenarioType, id)!;
      expect(line, id).toContain(`Day ${s.day}, level ${s.player?.level ?? 1},`);
    }
  });

  it('honours only its own starts, from the menu, and only in the playable build', () => {
    expect(playableStart({ scenario: 'start-scenario.midway' }, true)).toBe(
      'start-scenario.midway',
    );
    expect(playableStart({ scenario: 'start-scenario.failing-flashlight' }, true)).toBeNull();
    expect(playableStart({ scenario: 'midway' }, true)).toBeNull();
    expect(playableStart({}, true)).toBeNull();
    // Unit tests run main's defaults: no playable build.
    expect(playableStart({ scenario: 'start-scenario.midway' })).toBeNull();
    expect(playableStart({ scenario: 'start-scenario.midway' }, false)).toBeNull();
  });

  it('shows its lines with no test-kit switches or test-kit ids', () => {
    const html = renderToStaticMarkup(
      <AppStoreContext.Provider value={createAppStore()}>
        <PlayableStarts />
      </AppStoreContext.Provider>,
    );
    for (const { id, line } of PLAYABLE_STARTS) {
      expect(html).toContain(`data-testid="start-${id.replace('start-scenario.', '')}"`);
      expect(html).toContain(line.replace('\u2019', '’'));
    }
    expect(html).not.toMatch(/test-start|test-starts-panel|Creatures|Chihuahuas/);
  });

  it('a kit build previews it with ?menu=playable only', () => {
    expect(previewsPlayableMenu('?menu=playable')).toBe(true);
    expect(previewsPlayableMenu('')).toBe(false);
    expect(previewsPlayableMenu('?menu=other')).toBe(false);
  });
});
