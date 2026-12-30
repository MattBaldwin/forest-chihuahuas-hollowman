import { describe, expect, it } from 'vitest';
import type { TagSpot } from '../src/camera/tag-place';
import {
  createTargetMarker,
  MARKER_FADE_IN_MS,
  MARKER_FADE_MS,
} from '../src/scenes/gathering/target-marker';
import type { PromptTarget } from '../src/state/interaction-store';
import {
  tagGhost,
  TAG_FADE_MS,
  TAG_SLIDE_MS,
  type PromptFrame,
} from '../src/ui/screens/InteractPrompt';

/*
 * #296 round 6 review: "the item tag jumps to the button and vanishes in one frame". It slides
 * toward Use when the name moves there, and the tag, the name on Use and the ring fade together
 * when the prompt ends.
 */

const bone: PromptTarget = { target: { kind: 'WORLD_ITEM', id: 7 }, verb: 'Pick up', name: 'Bone' };
const pile: PromptTarget = {
  target: { kind: 'RESOURCE_NODE', id: 3 },
  verb: 'Gather',
  name: 'Deadfall Pile',
};
const spot: TagSpot = {
  kind: 'ABOVE',
  left: 100,
  top: 100,
  width: 80,
  height: 28,
  aimX: 140,
  aimY: 142,
  pointer: 'TAIL',
};
const frame = (f: Partial<PromptFrame>): PromptFrame => ({
  prompt: null,
  spot: null,
  channel: false,
  nameOnUse: false,
  ...f,
});

describe('the tag leaves instead of vanishing', () => {
  it('slides toward Use when the same object’s name moves there', () => {
    const g = tagGhost(frame({ prompt: bone, spot }), frame({ prompt: bone, nameOnUse: true }));
    expect(g).toEqual({ prompt: bone, spot, mode: 'SLIDE' });
  });

  it('fades when the prompt ends, from a tag or from Use', () => {
    expect(tagGhost(frame({ prompt: bone, spot }), frame({}))?.mode).toBe('FADE');
    expect(tagGhost(frame({ prompt: bone, nameOnUse: true }), frame({}))).toEqual({
      prompt: bone,
      spot: null,
      mode: 'FADE',
    });
  });

  it('leaves nothing behind for a new target, a channel, or a tag that stays', () => {
    expect(tagGhost(frame({ prompt: bone, spot }), frame({ prompt: pile, spot }))).toBeNull();
    expect(
      tagGhost(frame({ prompt: bone, spot }), frame({ prompt: bone, channel: true })),
    ).toBeNull();
    expect(tagGhost(frame({ prompt: bone, spot, channel: true }), frame({}))).toBeNull();
    expect(tagGhost(frame({ prompt: bone, spot }), frame({ prompt: bone, spot }))).toBeNull();
  });

  it('about 150 ms to slide and 120 ms to fade, the ring with the tag', () => {
    expect(TAG_SLIDE_MS).toBe(150);
    expect(TAG_FADE_MS).toBe(120);
    expect(MARKER_FADE_MS).toBe(TAG_FADE_MS);
  });
});

describe('the ring fades with it', () => {
  it('stays where it was and fades out, then hides', () => {
    const m = createTargetMarker(() => 0);
    const mat = m.mesh.material as { opacity: number };
    m.update({ x: 1, z: 2, radius: 0.3 }, 0);
    m.update({ x: 1, z: 2, radius: 0.3 }, MARKER_FADE_IN_MS);
    const full = mat.opacity;
    expect(m.mesh.visible).toBe(true);
    m.update(null, 1000);
    m.update(null, 1000 + MARKER_FADE_MS / 2);
    expect(m.mesh.visible).toBe(true);
    expect(mat.opacity).toBeCloseTo(full / 2, 5);
    m.update(null, 1000 + MARKER_FADE_MS);
    expect(m.mesh.visible).toBe(false);
    // A new target fades in (the supervisor's blind review of #326: it popped in at full strength).
    m.update({ x: 3, z: 2, radius: 0.3 }, 2000);
    expect(m.mesh.visible).toBe(true);
    expect(mat.opacity).toBe(0);
    m.update({ x: 3, z: 2, radius: 0.3 }, 2000 + MARKER_FADE_IN_MS);
    expect(mat.opacity).toBe(full);
  });
});
