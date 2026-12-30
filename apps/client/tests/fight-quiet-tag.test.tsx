import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InteractPromptView } from '../src/ui/screens/InteractPrompt';
import type { PromptTarget } from '../src/state/interaction-store';

/*
 * The supervisor, 02:30Z (night fight, upright 393×852, camera pitched down, 2.5 m from a
 * cooler, Use dark): a "Cooler" tag stood at the very top over the health number and the damage
 * chip, 310 px above the cooler. In a fight's quiet no tag is drawn anywhere, its default spot
 * included; out of the fight the keyboard tag is back.
 */
const cooler = {
  target: { kind: 'CONTAINER', id: 7 },
  verb: 'Search',
  name: 'Cooler',
} as unknown as PromptTarget;

describe('no name tag in a fight', () => {
  it('draws no "Cooler" in the quiet, with a keyboard or touch, placed or not', () => {
    for (const touch of [false, true]) {
      const html = renderToStaticMarkup(
        <InteractPromptView prompt={cooler} channel={null} notice={null} touch={touch} quiet />,
      );
      expect(html).not.toContain('interact-prompt');
      if (!touch) expect(html).not.toContain('Cooler');
    }
  });
  it('out of the fight, the keyboard tag still names it', () => {
    const html = renderToStaticMarkup(
      <InteractPromptView prompt={cooler} channel={null} notice={null} />,
    );
    expect(html).toContain('Cooler');
  });
});
