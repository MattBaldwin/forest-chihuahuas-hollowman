import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { litPromptKind, offStepUse } from '../src/ui/guide/guide-model';
import { setPromptTarget } from '../src/state/interaction-store';
import { guideLight } from '../src/ui/guide/guide-asks';
import { blockedUse } from '../src/ui/touch/TouchControls';

// #397, playing 13 (the supervisor): beside "Fallen hardwood" with no hatchet the guide said
// "Chop the fallen hardwood first: press Chop", Chop was gold and the label said "Needs a tool".
// A thing with a missingTool never makes the guide's off-step line, never lights Use gold; its
// label puts "Needs a tool" on its own line and names break only between words.
const css = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const hardwood = (missingTool?: string) => ({
  target: { kind: 'RESOURCE_NODE', id: 7 } as never,
  verb: 'Chop',
  name: 'Fallen hardwood',
  ...(missingTool ? { missingTool } : {}),
});

afterEach(() => setPromptTarget(null));

describe('a thing that needs a tool the player lacks (#397, playing 13)', () => {
  it('is not lit for the guide, so it never makes the off-step line', () => {
    expect(litPromptKind(hardwood('AXE'))).toBeNull();
    expect(litPromptKind(hardwood())).toBe('RESOURCE_NODE');
    const step = { id: 's', point: { kind: 'CAMPFIRE' }, text: 'x' } as never;
    expect(offStepUse(step, false, null)).toBeNull();
  });

  it('never lights Use gold: marked blocked, drawn with the calm look', () => {
    expect(blockedUse(true, true, true)).toBe(true);
    expect(blockedUse(true, true, false)).toBe(false);
    expect(blockedUse(false, false, true)).toBe(false);
    // Guided or not: a blocked Use is never the gold thing.
    expect(guideLight('USE', 'interact', !blockedUse(true, true, true))).toBe('CALM');
    const markup = readFileSync(
      new URL('../src/ui/touch/TouchControls.tsx', import.meta.url),
      'utf8',
    );
    expect(markup).toMatch(/data-blocked=\{blockedUse\(use, ready, promptBlocked\)/);
    const touch = css('ui/touch/TouchControls.module.css');
    for (const part of ['', '::before', '::after', ' .caption'])
      expect(touch).toContain(`.button[data-blocked='true'][data-ready='true']${part}`);
    // Blind review of 6b8eaa8b, point 4: greyed as an unusable control, not the calm warm look.
    const rule = /\.button\[data-blocked='true'\]\[data-ready='true'\] \{([^}]*)\}/.exec(touch);
    const opacity = Number(/opacity:\s*([\d.]+)/.exec(rule?.[1] ?? '')?.[1] ?? 1);
    expect(opacity).toBeLessThan(0.75);
    expect(touch).not.toMatch(/data-guide='calm'\]\[data-ready='true'\],\s*\.button\[data-blocked/);
  });

  it('labels "Needs a tool" on its own line, and names break only between words', () => {
    const p = css('ui/screens/InteractPrompt.module.css');
    expect(p).not.toMatch(/overflow-wrap:\s*anywhere/);
    expect(p).toMatch(
      /\.prompt\[data-touch='true'\]\[data-blocked='true'\] \{\s*flex-direction: column;/,
    );
    expect(p).toMatch(/\.prompt\[data-touch='true'\] \.need \{[^}]*white-space: nowrap;/);
  });
});
