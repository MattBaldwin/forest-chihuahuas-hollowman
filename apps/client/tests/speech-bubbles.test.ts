import type { SimEvent } from '@fch/protocol';
import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BUBBLE_POOL,
  HEAR_METRES,
  LINE_SECONDS,
  SpeechBubbleLayer,
  lineLook,
} from '../src/comms/speech-bubbles';
import { INITIAL_GAME_STATE, type ClientGameState } from '../src/state/game-store';

/** Just enough DOM for the layer (no browser in unit tests). */
class FakeElement {
  className = '';
  textContent = '';
  offsetWidth = 80;
  offsetHeight = 30;
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  parent: FakeElement | null = null;
  readonly ownerDocument: FakeDocument;
  constructor(doc: FakeDocument) {
    this.ownerDocument = doc;
  }
  appendChild(c: FakeElement) {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove() {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
}
class FakeDocument {
  created = 0;
  defaultView = { innerWidth: 1600, innerHeight: 900 };
  createElement() {
    this.created++;
    return new FakeElement(this);
  }
}

const spoke = (entityId: number, text: string, at = { x: 0, y: 1.4, z: -6 }): SimEvent => ({
  type: 'ENEMY_SPOKE',
  tick: 1,
  entityId,
  kind: 'STEAL',
  text,
  at,
});

function setup() {
  const doc = new FakeDocument();
  const host = new FakeElement(doc);
  let state: ClientGameState = { ...INITIAL_GAME_STATE };
  let now = 0;
  const layer = new SpeechBubbleLayer(
    host as unknown as HTMLElement,
    () => state,
    () => now,
  );
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 500);
  camera.position.set(0, 1.6, 0); // looking down −z
  camera.updateMatrixWorld();
  const root = host.children[0]!;
  return {
    doc,
    layer,
    camera,
    say(...events: SimEvent[]) {
      state = { ...state, recentEvents: [...state.recentEvents, ...events] };
    },
    move(entities: ClientGameState['entities']) {
      state = { ...state, entities };
    },
    frame(seconds: number) {
      now += seconds;
      layer.update(camera);
    },
    shown: () => root.children.filter((b) => b.style.display !== 'none'),
  };
}

describe('creature speech bubbles (#50)', () => {
  it('shows a line over where it was said, then fades it out', () => {
    const t = setup();
    t.frame(0);
    t.say(spoke(7, 'Yoink.'));
    t.frame(0.016);
    const [b] = t.shown();
    expect(b?.textContent).toBe('Yoink.');
    // Centred on screen (said straight ahead), above the point.
    const [, x, y] = /translate3d\((-?\d+)px, (-?\d+)px/.exec(b!.style.transform!)!.map(Number);
    expect(Math.abs(x! + 40 - 800)).toBeLessThan(2);
    expect(y).toBeLessThan(450);
    expect(Number(b!.style.opacity)).toBe(1);
    for (let s = 0; s < LINE_SECONDS - 0.3; s += 0.05) t.frame(0.05);
    expect(Number(t.shown()[0]!.style.opacity)).toBeLessThan(1);
    for (let s = 0; s < 0.5; s += 0.05) t.frame(0.05);
    expect(t.shown()).toHaveLength(0);
  });

  it('keeps a line up for enough frames on a slow device', () => {
    const t = setup();
    t.say(spoke(7, 'Yoink.'));
    t.frame(0.016);
    // Three-second frames: a line still shows, at full strength, for its first frames.
    for (let i = 0; i < 20; i++) {
      t.frame(3);
      expect(t.shown()).toHaveLength(1);
    }
    expect(Number(t.shown()[0]!.style.opacity)).toBe(1);
    for (let i = 0; i < 20; i++) t.frame(3);
    expect(t.shown()).toHaveLength(0);
  });

  it('shows an action without its asterisks, in italics', () => {
    expect(lineLook('*slithers*')).toEqual({ text: 'slithers', action: true });
    expect(lineLook("You weren't looking.")).toEqual({
      text: "You weren't looking.",
      action: false,
    });
    const t = setup();
    t.say(spoke(7, '*slithers*'));
    t.frame(0.016);
    expect(t.shown()[0]!.textContent).toBe('slithers');
    expect(t.shown()[0]!.className).toMatch(/action/);
  });

  it('follows its speaker, and a new line replaces the last', () => {
    const t = setup();
    t.move({ 7: { kind: 'ENEMY', transform: { x: 0, y: 0, z: -6, yaw: 0 } } });
    t.say(spoke(7, 'Yoink.'));
    t.frame(0.016);
    const before = t.shown()[0]!.style.transform;
    t.move({ 7: { kind: 'ENEMY', transform: { x: 2, y: 0, z: -6, yaw: 0 } } });
    t.frame(0.016);
    expect(t.shown()[0]!.style.transform).not.toBe(before);
    t.say(spoke(7, 'Mine now.'));
    t.frame(0.016);
    expect(t.shown().map((b) => b.textContent)).toEqual(['Mine now.']);
  });

  it('hides lines behind the camera or out of earshot', () => {
    const t = setup();
    t.say(spoke(1, 'behind', { x: 0, y: 1.4, z: 6 }));
    t.say(spoke(2, 'far', { x: 0, y: 1.4, z: -(HEAR_METRES + 5) }));
    t.frame(0.016);
    expect(t.shown()).toHaveLength(0);
  });

  it('pools its elements: none are made per line', () => {
    const t = setup();
    const made = t.doc.created;
    for (let i = 0; i < 10; i++) t.say(spoke(i, `line ${i}`, { x: i - 5, y: 1.4, z: -8 }));
    t.frame(0.016);
    expect(t.shown()).toHaveLength(BUBBLE_POOL);
    expect(t.doc.created).toBe(made);
  });
});
