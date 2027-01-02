import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TOUCH_BUTTONS, TOUCH_LAYOUTS } from '../src/input/touch/touch-layout';
import {
  stickReach,
  TouchControls,
  TouchOverlay,
  litForUse,
  yieldsToRevive,
} from '../src/ui/touch/TouchControls';
import { crouchCue, setCrouchHeld } from '../src/state/crouch-cue';
import { TouchSettings, TouchSettingsPanel } from '../src/ui/touch/TouchSettings';
import { setFoeMarkShown } from '../src/state/foe-mark';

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
    // Out of a game: nothing to use, no weapon, no hostile. Use keeps its place, quiet, and
    // has the corner (unarmed); Attack is hidden in Use's slot.
    expect(html).toMatch(
      /data-testid="touch-interact"[^>]*data-visible="true"[^>]*data-primary="true"[^>]*data-quiet="true"/,
    );
    expect(html).toMatch(/data-testid="touch-attack"[^>]*data-visible="false"/);
    expect(html).toMatch(
      /data-testid="touch-block"[^>]*data-visible="false"[^>]*data-press-hidden="true"/,
    );
    expect(html).toMatch(/data-testid="touch-flashlight"[^>]*data-visible="true"/);
  });

  it('is told when a low roof holds the player crouched, once a change (#333)', () => {
    const seen: boolean[] = [];
    const stop = crouchCue.subscribe((s) => seen.push(s.held));
    for (const held of [false, true, true, false, false]) setCrouchHeld(held);
    stop();
    expect(seen).toEqual([true, false]);
  });

  it('paints Attack gold by whether a blow would land, not by the diamond (#397 G)', () => {
    // Sideways the diamond can be hidden by the player's own figure while a blow lands (0 of 80
    // samples); the gold follows the melee assist's choice instead (attackHot, selectFoeInAim).
    const hot = () =>
      /data-testid="touch-attack"[^>]*data-hot="true"/.test(renderToStaticMarkup(<TouchOverlay />));
    setFoeMarkShown(true);
    expect(hot()).toBe(false);
    setFoeMarkShown(false);
    expect(hot()).toBe(false);
  });

  it('lights Use for a thing in reach, but not for one the player lacks the tool for (playable 13)', () => {
    expect(litForUse(false, 'Chop', false)).toBe(true);
    // Beside a fallen hardwood without a hatchet: named, plain, never the gold of a step's control.
    expect(litForUse(false, 'Chop', true)).toBe(false);
    expect(litForUse(true, null, false)).toBe(true);
    expect(litForUse(false, null, false)).toBe(false);
  });

  it('fades LIGHT and JUMP while REVIVE is armed, never REVIVE itself (#397 (d))', () => {
    const ids = TOUCH_BUTTONS.map((b) => b.id);
    expect(ids.filter((id) => yieldsToRevive(id, true))).toEqual(['jump', 'flashlight']);
    expect(ids.filter((id) => yieldsToRevive(id, false))).toEqual([]);
    const css = readFileSync(
      new URL('../src/ui/touch/TouchControls.module.css', import.meta.url),
      'utf8',
    );
    expect(css).toMatch(/\.button\[data-yield='true'\] \{\s*opacity: 0\.35;/);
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

describe('the chat keeps clear of the idle stick (#296)', () => {
  it('reaches past the idle ring, scaled with the stick, only when the stick is on the left', () => {
    const l = TOUCH_LAYOUTS.LANDSCAPE;
    const ring = (scale: number) => l.stickHome.left + l.stickRadius * scale;
    expect(stickReach(l, true, 1)).toBeGreaterThan(ring(1));
    expect(stickReach(l, true, 1.4)).toBeGreaterThan(ring(1.4));
    expect(stickReach(l, false, 1)).toBe(0);
  });
});

describe('the Light button follows the light (#421 review)', () => {
  it('is told each time the light switches, once a change, and not after it stops listening', async () => {
    const { lightShown, onLightShown, setLightShown } = await import('../src/state/light-shown');
    setLightShown(false);
    const seen: boolean[] = [];
    const stop = onLightShown(() => void seen.push(lightShown()));
    // Published every frame by the scene: only a switch is told.
    for (const on of [false, true, true, true, false, false, true]) setLightShown(on);
    stop();
    setLightShown(false);
    expect(seen).toEqual([true, false, true]);
  });

  it('redraws the button when the light switches, not only on a render or a touch', async () => {
    const { readFileSync } = await import('node:fs');
    const source = readFileSync(
      new URL('../src/ui/touch/TouchControls.tsx', import.meta.url),
      'utf8',
    );
    // A quick tap ends before the light has switched: the switch itself must redraw.
    expect(source).toMatch(/onLightShown\(\(\) => drawLatest\.current\(\)\)/);
    expect(source).toMatch(/lightOn: lightShown\(\)/);
  });
});
