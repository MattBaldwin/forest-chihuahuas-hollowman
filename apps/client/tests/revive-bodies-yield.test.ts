import { describe, expect, it } from 'vitest';
import { onABody, reviveBodies, setReviveBodies } from '../src/state/revive-bodies';
import { yieldsToRevive } from '../src/ui/touch/TouchControls';

/*
 * #397 and playable 13, the reviewer on 15 upright: CROUCH stayed solid on the downed
 * teammate's hand while only LIGHT and JUMP faded. While REVIVE is lit, every control lying on
 * the revivable body gives way, whatever it is; with no body known on screen, LIGHT and JUMP.
 */
describe('every control on a revivable body gives way (#397, playable 13)', () => {
  // 15 upright, roughly: the teammate lies across the lower left, under CROUCH and the stick.
  const body = { left: 20, top: 600, right: 230, bottom: 720 };
  const crouch = { left: 38, top: 640, right: 98, bottom: 700 };
  const stick = { left: 60, top: 680, right: 220, bottom: 840 };
  const attack = { left: 290, top: 700, right: 370, bottom: 780 };

  it('CROUCH and the stick ring on the body give way; ATTACK beside it does not', () => {
    expect(onABody(crouch, [body])).toBe(true);
    expect(onABody(stick, [body])).toBe(true);
    expect(onABody(attack, [body])).toBe(false);
  });

  it('the layer writes the bodies, the controls read them; none known: LIGHT and JUMP', () => {
    setReviveBodies([body]);
    expect(reviveBodies()).toEqual([body]);
    setReviveBodies([]);
    expect(reviveBodies()).toEqual([]);
    expect(
      ['crouch', 'jump', 'flashlight', 'attack'].filter((id) => yieldsToRevive(id, true)),
    ).toEqual(['jump', 'flashlight']);
  });
});
