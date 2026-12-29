import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TOUCH_BUTTONS } from '../src/input/touch/touch-layout';
import { crouchCue, setCrouchHeld } from '../src/state/crouch-cue';
import { TouchControls, TouchOverlay } from '../src/ui/touch/TouchControls';
import { TouchSettings, TouchSettingsPanel } from '../src/ui/touch/TouchSettings';

describe('touch UI (#219)', () => {
  it('renders nothing for a mouse, so desktop is unchanged', () => {
    // Node has no coarse pointer and no touch points: the mode is MOUSE.
    expect(renderToStaticMarkup(<TouchControls />)).toBe('');
    expect(renderToStaticMarkup(<TouchSettings />)).toBe('');
  });

  it('renders the stick and every button for a finger, hiding the out-of-context ones', () => {
    const html = renderToStaticMarkup(<TouchOverlay />);
    expect(html).toContain('data-testid="touch-controls"');
    expect(html).toContain('data-testid="touch-stick"');
    for (const b of TOUCH_BUTTONS) expect(html).toContain(`data-testid="touch-${b.id}"`);
    // Out of a game: nothing to use, no weapon, no hostile.
    expect(html).toMatch(/data-testid="touch-interact"[^>]*data-visible="false"/);
    expect(html).toMatch(/data-testid="touch-flashlight"[^>]*data-visible="true"/);
  });

  it('is told when a low roof holds the player crouched, once a change (#333)', () => {
    const seen: boolean[] = [];
    const stop = crouchCue.subscribe((s) => seen.push(s.held));
    for (const held of [false, true, true, false, false]) setCrouchHeld(held);
    stop();
    expect(seen).toEqual([true, false]);
  });

  it('offers the touch settings on a touch screen', () => {
    const html = renderToStaticMarkup(<TouchSettingsPanel />);
    for (const id of [
      'touch-stickScale',
      'touch-opacity',
      'touch-lookSensitivity',
      'touch-left-handed',
    ]) {
      expect(html).toContain(`data-testid="${id}"`);
    }
  });
});
