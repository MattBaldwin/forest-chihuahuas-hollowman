import { describe, expect, it } from 'vitest';
import { noticeDrop } from '../src/ui/screens/InteractPrompt';

/*
 * The supervisor, 02:30Z (night fight, upright 393×852, camera pitched down): the pickup notice
 * "+2 Stick · +2 Wood" lay over the pack and MENU buttons while the vitals showed. It now moves
 * down below every HUD card or top button it would cover.
 */
describe('the pickup notice keeps off the HUD cards and top buttons', () => {
  const pack = { left: 238, top: 92, right: 292, bottom: 146 };
  const menu = { left: 300, top: 92, right: 380, bottom: 146 };
  const guide = { left: 20, top: 150, right: 370, bottom: 196 };
  it('over the pack and MENU: below them; onto the guide card: below that too', () => {
    const r = { left: 220, right: 380, top: 100, bottom: 130 };
    expect(noticeDrop(r, [pack, menu])).toBe(146 + 4 - 100);
    const dy = noticeDrop(r, [pack, menu, guide]);
    expect(r.top + dy).toBeGreaterThanOrEqual(guide.bottom);
  });
  it('clear of them: where it is', () => {
    expect(noticeDrop({ left: 20, right: 180, top: 300, bottom: 330 }, [pack, menu, guide])).toBe(
      0,
    );
  });
});
