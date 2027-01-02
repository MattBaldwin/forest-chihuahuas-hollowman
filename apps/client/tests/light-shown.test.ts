import { afterEach, describe, expect, it, vi } from 'vitest';
import { lightShown, onLightShown, setLightShown } from '../src/state/light-shown';

afterEach(() => setLightShown(false));

describe('light shown (#397: the Light button one press behind)', () => {
  it('tells a listener each time the drawn light changes, without a touch', () => {
    const heard: boolean[] = [];
    const off = onLightShown(() => heard.push(lightShown()));
    // The scene publishes every frame; the sim switched on a few ticks after the tap.
    setLightShown(false);
    setLightShown(true);
    setLightShown(true);
    setLightShown(false);
    expect(heard).toEqual([true, false]);
    off();
  });

  it('stops telling a listener once it unsubscribes', () => {
    const fn = vi.fn();
    const off = onLightShown(fn);
    off();
    setLightShown(true);
    expect(fn).not.toHaveBeenCalled();
    expect(lightShown()).toBe(true);
  });
});
