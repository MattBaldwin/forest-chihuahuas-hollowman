import { describe, expect, it } from 'vitest';
import { FlashlightSwitch } from '../src/engine/lighting/flashlight-switch';

/**
 * #375: the drawn flashlight is the sim's own state of the light; a press shows at once and the
 * sim's state takes over again. It was a second copy, only toggled, that started the other way
 * round, so the beam on screen was always the opposite of the light in the rules.
 */
describe('the drawn flashlight follows the sim (#375)', () => {
  it('shows the sim’s state with no press in flight, and nothing without a light', () => {
    const s = new FlashlightSwitch();
    expect(s.shown(true, 0)).toBe(true);
    expect(s.shown(false, 1)).toBe(false);
    expect(s.shown(undefined, 2)).toBe(false);
  });

  it('shows a press at once, then the sim once it agrees', () => {
    const s = new FlashlightSwitch(1);
    s.press(true, 10);
    expect(s.shown(true, 10)).toBe(false); // the round trip has not come back yet
    expect(s.shown(false, 10.2)).toBe(false); // the sim switched it: agreed
    // From here on only the sim counts: if it lights again (a refill), so does the picture.
    expect(s.shown(true, 10.3)).toBe(true);
  });

  it('gives a refused press back to the sim after the grace (an empty battery, too soon)', () => {
    const s = new FlashlightSwitch(1);
    s.press(false, 5);
    expect(s.shown(false, 5.5)).toBe(true);
    expect(s.shown(false, 6)).toBe(false);
    expect(s.shown(false, 7)).toBe(false);
  });

  it('a second press in flight flips what is shown again', () => {
    const s = new FlashlightSwitch(1);
    s.press(true, 0);
    s.press(true, 0.1);
    expect(s.shown(true, 0.1)).toBe(true);
  });

  it('runs out, respawns and reconnects with the sim, whatever was shown before', () => {
    const s = new FlashlightSwitch(1);
    expect(s.shown(true, 0)).toBe(true);
    expect(s.shown(false, 100)).toBe(false); // battery empty: the sim switched it off
    expect(s.shown(true, 200)).toBe(true); // respawned with a fresh light, on
    s.press(true, 300);
    s.reset(); // a new game (reconnect): nothing in flight
    expect(s.shown(true, 300)).toBe(true);
  });
});
