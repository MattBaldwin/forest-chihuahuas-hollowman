import { describe, expect, it } from 'vitest';
import type { Intent } from '@fch/protocol';
import { bindIntentSink } from '../src/state/game-store';
import {
  closerText,
  interactionStore,
  pressInteract,
  setPromptTarget,
} from '../src/state/interaction-store';

describe('Use with something named ahead, out of reach (#393: at the cooler Use said nothing)', () => {
  it('says to walk closer, and sends nothing', () => {
    const sent: Intent[] = [];
    bindIntentSink({ sendIntent: (i: Intent) => (sent.push(i), sent.length) } as never);
    setPromptTarget(null);
    // #315's field: the name of what lies ahead to be searched.
    interactionStore.setState({ ahead: 'Cooler' } as never);
    expect(pressInteract()).toBe(false);
    expect(sent).toEqual([]);
    expect(interactionStore.getState().notice?.text).toBe(closerText('Cooler'));
    expect(closerText('Cooler')).toBe('Walk closer to the Cooler');
  });

  it('with nothing ahead, Use stays quiet', () => {
    interactionStore.setState({ ahead: null, notice: null } as never);
    setPromptTarget(null);
    expect(pressInteract()).toBe(false);
    expect(interactionStore.getState().notice).toBeNull();
  });
});
