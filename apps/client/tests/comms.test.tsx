import type { Intent, PingView, SimEvent } from '@fch/protocol';
import { PerspectiveCamera, Vector3 } from 'three';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyCommsEvents,
  applyCommsResult,
  commsStore,
  livePings,
  resetComms,
  trackCommsRequest,
} from '../src/comms/comms-store';
import { RANGE_MARGIN, rayToGround, withinRange } from '../src/comms/ping-aim';
import { pingTypes, placePing, setPingAimer } from '../src/comms/ping-bridge';
import {
  PingMarkerLayer,
  RING_RADIUS,
  RING_RISE,
  RING_STEM_MAX,
  RING_LIFT_MAX,
  liftClear,
  slideAlongEdge,
  WARM_POOL,
} from '../src/comms/ping-markers';
import { clockText } from '../src/scenes/downed/status-markers';
import { bindIntentSink, resetGameState } from '../src/state/game-store';
import {
  ChatInput,
  ChatLog,
  LobbyChat,
  NewMessages,
  atBottom,
  commsVisible,
  keyboardInset,
  onNewLine,
} from '../src/ui/screens/comms/ChatPanel';
import { CommsHud } from '../src/ui/screens/comms/CommsHud';
import { commsNoticeText } from '../src/ui/screens/comms/CommsNotice';

afterEach(() => {
  resetComms();
  resetGameState();
  bindIntentSink(null);
  setPingAimer(null);
});

const chat = (messageId: number, text = 'hi', playerId = 'p1'): SimEvent => ({
  type: 'CHAT_MESSAGE',
  tick: 1,
  messageId,
  playerId,
  displayName: 'Ana',
  text,
});

const pingView = (pingId: number, extra: Partial<PingView> = {}): PingView => ({
  pingId,
  playerId: 'p1',
  entityId: 1,
  pingType: 'ping-type.danger',
  x: 0,
  y: 0,
  z: -10,
  remainingMs: 10_000,
  ...extra,
});

describe('comms store', () => {
  it('mirrors chat in order, once each, and keeps a bounded history', () => {
    applyCommsEvents([chat(1, 'one'), chat(2, 'two')], 100);
    applyCommsEvents([chat(2, 'two'), chat(3, 'three')], 200);
    expect(commsStore.getState().messages.map((m) => m.text)).toEqual(['one', 'two', 'three']);
    expect(commsStore.getState().messages[2]?.receivedAt).toBe(200);
    applyCommsEvents(
      Array.from({ length: 80 }, (_, i) => chat(10 + i)),
      300,
    );
    expect(commsStore.getState().messages).toHaveLength(50);
    expect(commsStore.getState().messages.at(-1)?.messageId).toBe(89);
  });

  it('ignores batches with no comms events (no store churn)', () => {
    const before = commsStore.getState();
    applyCommsEvents([{ type: 'DODGE_STARTED', tick: 1, entityId: 3 }]);
    expect(commsStore.getState()).toBe(before);
  });

  it('adds, replaces, removes and syncs pings, expiring them by local time', () => {
    applyCommsEvents([{ type: 'PING_PLACED', tick: 1, ping: pingView(1) }], 1000);
    applyCommsEvents([{ type: 'PING_PLACED', tick: 1, ping: pingView(2) }], 1000);
    expect(livePings(1000).map((p) => p.pingId)).toEqual([1, 2]);
    applyCommsEvents([{ type: 'PING_REMOVED', tick: 2, pingId: 1, reason: 'REPLACED' }], 2000);
    expect(livePings(2000).map((p) => p.pingId)).toEqual([2]);
    expect(livePings(10_999).map((p) => p.pingId)).toEqual([2]);
    expect(livePings(11_000)).toEqual([]);
    applyCommsEvents(
      [
        {
          type: 'PING_SYNC',
          tick: 3,
          pings: [pingView(5, { remainingMs: 300 }), pingView(6, { remainingMs: 0 })],
        },
      ],
      20_000,
    );
    expect(livePings(20_000).map((p) => [p.pingId, p.expiresAt])).toEqual([[5, 20_300]]);
  });

  it("turns refusals of this client's own chat and pings into a notice", () => {
    trackCommsRequest(4);
    applyCommsResult({ type: 'INTENT_RESULT', requestId: 3, ok: false, reason: 'X' }, 1);
    expect(commsStore.getState().notice).toBeNull();
    applyCommsResult({ type: 'INTENT_RESULT', requestId: 4, ok: false, reason: 'RATE_LIMITED' }, 2);
    expect(commsStore.getState().notice).toEqual({ reason: 'RATE_LIMITED', at: 2 });
    expect(commsNoticeText('RATE_LIMITED')).toBe('Slow down a moment.');
    expect(commsNoticeText('SOMETHING_NEW')).toMatch(/\w/);
  });
});

describe('ping aiming', () => {
  const flat = () => 2;
  const slope = (x: number) => x * 0.5;

  it('finds where a view ray meets the ground', () => {
    const dir = { x: 0, y: -Math.SQRT1_2, z: -Math.SQRT1_2 };
    const hit = rayToGround({ x: 0, y: 12, z: 0 }, dir, flat, 100);
    expect(hit.y).toBe(2);
    expect(hit.z).toBeCloseTo(-10, 1);
    const up = rayToGround({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, slope, 50);
    expect(up.x).toBeCloseTo(2, 1); // the rising ground meets the ray at x = 2
  });

  it('lands under the farthest point when aimed at the sky', () => {
    const hit = rayToGround({ x: 0, y: 5, z: 0 }, { x: 0, y: 0.6, z: -0.8 }, flat, 50);
    expect(hit).toEqual({ x: 0, y: 2, z: -40 });
  });

  it('keeps a point within range of the player, on the ground', () => {
    const player = { x: 10, y: 0, z: 0 };
    expect(withinRange(player, { x: 20, y: 2, z: 0 }, 50, flat)).toEqual({ x: 20, y: 2, z: 0 });
    const far = withinRange(player, { x: 210, y: 9, z: 0 }, 50, flat);
    expect(far).toEqual({ x: 10 + 50 * RANGE_MARGIN, y: 2, z: 0 });
  });

  it('places a ping of a content type at the aimed point', () => {
    const sent: Intent[] = [];
    bindIntentSink({ sendIntent: (i) => (sent.push(i), sent.length) });
    expect(placePing('ping-type.loot')).toBe(false); // no scene to aim with yet
    expect(commsStore.getState().notice?.reason).toBe('CANNOT_AIM');
    const asked: number[][] = [];
    setPingAimer({
      aim: (x, y, range) => (asked.push([x, y, range]), { x: 1, y: 2, z: 3 }),
    });
    expect(placePing('ping-type.loot', 0.5, -0.25)).toBe(true);
    expect(sent).toEqual([{ type: 'PING', pingType: 'ping-type.loot', x: 1, y: 2, z: 3 }]);
    expect(asked).toEqual([[0.5, -0.25, 120]]);
    expect(placePing('ping-type.nope')).toBe(false);
  });

  it('lists the content ping types in picker order', () => {
    expect(pingTypes().map((t) => t.id)).toEqual([
      'ping-type.danger',
      'ping-type.loot',
      'ping-type.go-here',
    ]);
  });
});

/** Just enough DOM for the marker layer (no browser in unit tests). */
class FakeElement {
  className = '';
  textContent = '';
  innerHTML = '';
  offsetWidth = 0;
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly style: Record<string, string> & { setProperty(k: string, v: string): void } =
    Object.assign(Object.create(null) as Record<string, string>, {
      setProperty(this: Record<string, string>, k: string, v: string) {
        this[k] = v;
      },
    });
  readonly classList = {
    set: new Set<string>(),
    add: (c: string) => void this.classList.set.add(c),
    remove: (c: string) => void this.classList.set.delete(c),
  };
  parent: FakeElement | null = null;
  readonly ownerDocument: FakeDocument;
  constructor(doc: FakeDocument) {
    this.ownerDocument = doc;
  }
  setAttribute(k: string, v: string) {
    this.attributes[k] = v;
  }
  appendChild(c: FakeElement) {
    c.remove();
    c.parent = this;
    this.children.push(c);
    return c;
  }
  append(...cs: FakeElement[]) {
    for (const c of cs) this.appendChild(c);
  }
  prepend(...cs: FakeElement[]) {
    for (const c of [...cs].reverse()) {
      c.remove();
      c.parent = this;
      this.children.unshift(c);
    }
  }
  /** Laid-out width: set by a test, or 0 (not laid out). */
  width = 0;
  getBoundingClientRect() {
    return { width: this.width, height: 0 };
  }
  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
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
  createElementNS() {
    return this.createElement();
  }
}

describe('ping markers', () => {
  function setup() {
    const doc = new FakeDocument();
    const host = new FakeElement(doc);
    const layer = new PingMarkerLayer(host as unknown as HTMLElement, (id) =>
      id === 'p1' ? 'Ana' : undefined,
    );
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 500);
    camera.position.set(0, 2, 0); // looking down −z
    camera.updateMatrixWorld();
    return { doc, host, layer, camera };
  }
  const markers = (layer: PingMarkerLayer) =>
    (layer.root as unknown as FakeElement).children.filter((m) => m.style.display !== 'none');

  it('pools its elements: none are made per ping after warm-up', () => {
    const { doc, layer, camera } = setup();
    expect(layer.size).toBe(WARM_POOL);
    const made = doc.created;
    applyCommsEvents(
      [1, 2, 3].map((id) => ({ type: 'PING_PLACED', tick: 1, ping: pingView(id) })),
      0,
    );
    layer.update(camera, { x: 0, y: 0, z: 0 }, 0);
    expect(markers(layer)).toHaveLength(3);
    applyCommsEvents([{ type: 'PING_REMOVED', tick: 1, pingId: 2, reason: 'REPLACED' }], 1);
    applyCommsEvents([{ type: 'PING_PLACED', tick: 1, ping: pingView(4) }], 1);
    layer.update(camera, { x: 0, y: 0, z: 0 }, 1);
    layer.update(camera, { x: 0, y: 0, z: 0 }, 20_000); // all expired
    expect(markers(layer)).toHaveLength(0);
    expect(doc.created).toBe(made);
    expect(layer.size).toBe(WARM_POOL);
  });

  it('shows type, distance and owner; edge arrows for pings off screen or behind', () => {
    const { layer, camera } = setup();
    applyCommsEvents(
      [
        { type: 'PING_PLACED', tick: 1, ping: pingView(1, { z: -23.4 }) },
        { type: 'PING_PLACED', tick: 1, ping: pingView(2, { z: 30, pingType: 'ping-type.loot' }) },
      ],
      0,
    );
    layer.update(camera, { x: 0, y: 0, z: 0 }, 0);
    const byType = (t: string) => markers(layer).find((m) => m.dataset.pingType === t);
    const front = byType('ping-type.danger');
    const behind = byType('ping-type.loot');
    const text = (m: FakeElement | undefined) =>
      m!.children.flatMap((c) => [c.textContent, ...c.children.map((g) => g.textContent)]);
    expect(front!.dataset.edge).toBe('false');
    expect(text(front)).toEqual(expect.arrayContaining(['Danger', '23 m', 'Ana']));
    expect(front!.style['--ping-color']).toBe('#ff6b5e');
    expect(behind!.dataset.edge).toBe('true');
    expect(text(behind)).toEqual(expect.arrayContaining(['Loot', '30 m']));
    // Centred horizontally, below the centre (behind reads as below), inside the screen.
    const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(behind!.style.transform!)!;
    expect(Number(x)).toBeCloseTo(800, 0);
    expect(Number(y)).toBeGreaterThan(450);
    expect(Number(y)).toBeLessThanOrEqual(900);
  });

  it('keeps a marker off the local player: one just beyond them rises over their head', () => {
    const { layer, camera } = setup();
    // A follow camera 4 m behind the player, at eye height 2 m, looking down −z.
    camera.position.set(0, 2, 4);
    camera.updateMatrixWorld();
    applyCommsEvents(
      [
        { type: 'PING_PLACED', tick: 1, ping: pingView(1, { x: 0, z: -6 }) },
        {
          type: 'PING_PLACED',
          tick: 1,
          ping: pingView(2, { x: 6, z: -6, pingType: 'ping-type.loot' }),
        },
      ],
      0,
    );
    layer.update(camera, { x: 0, y: 0, z: 0 }, 0, 1600, 900);
    const at = (t: string) => {
      const m = markers(layer).find((e) => e.dataset.pingType === t)!;
      const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
      return { x: Number(x), y: Number(y), m };
    };
    const screenY = (y: number, z: number) =>
      (1 - new Vector3(0, y, z).project(camera).y) * 0.5 * 900;
    const headY = screenY(1.8, 0);
    const behind = at('ping-type.danger');
    // Its badge (19 px radius) sits above the head, not on the body; its stem still reaches
    // the ground point it marks.
    expect(behind.y + 19).toBeLessThanOrEqual(headY);
    expect(screenY(1.6, -6) + 19).toBeGreaterThan(headY); // unmoved, it would cover the face
    const stem = behind.m.children.find(
      (c) => c.style.height !== undefined && c.style.height !== '',
    );
    expect(Number.parseFloat(stem!.style.height!)).toBeGreaterThan(screenY(0, -6) - behind.y - 30);
    // A marker off to the side stays where it is.
    const side = at('ping-type.loot');
    expect(side.y).toBeCloseTo(screenY(1.6, -6), 0);
  });

  it('draws a downed teammate as a ring marker on their body, never moved off it (#296 round 10)', () => {
    const doc = new FakeDocument();
    const host = new FakeElement(doc);
    let where = { x: 0, z: -6 };
    let ring = 1;
    const layer = new PingMarkerLayer(
      host as unknown as HTMLElement,
      () => undefined,
      () => [
        {
          pingId: 5,
          playerId: 'mate',
          entityId: 5,
          pingType: 'status.downed',
          x: where.x,
          y: 0,
          z: where.z,
          remainingMs: 0,
          expiresAt: Number.POSITIVE_INFINITY,
          receivedAt: 0,
          look: { icon: 'DOWNED', name: 'DOWN 9:22', color: '#e98b8b', who: 'Mate', ring },
        },
      ],
      'status-markers',
    );
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 500);
    camera.position.set(0, 2, 0);
    camera.updateMatrixWorld();
    const shown = () =>
      (layer.root as unknown as FakeElement).children.find((m) => m.style.display !== 'none')!;
    const xy = (m: FakeElement) => {
      const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
      return { x: Number(x), y: Number(y) };
    };
    const screen = (x: number, y: number, z: number) => {
      const v = new Vector3(x, y, z).project(camera);
      return { x: (v.x + 1) * 0.5 * 1600, y: (1 - v.y) * 0.5 * 900 };
    };
    const find = (m: FakeElement, test: (e: FakeElement) => boolean): FakeElement | undefined => {
      for (const c of m.children) {
        if (test(c)) return c;
        const deeper = find(c, test);
        if (deeper) return deeper;
      }
      return undefined;
    };
    // The local player stands off to one side: the marker stands on the body it marks.
    const aside = { x: 6, y: 0, z: -3 };
    layer.update(camera, aside, 0, 1600, 900);
    const m = shown();
    expect(m.dataset.layout).toBe('ring');
    expect(m.dataset.edge).toBe('false');
    expect(Number(m.style.opacity)).toBeGreaterThanOrEqual(0.85);
    const on = screen(0, RING_RISE, -6);
    const feet = screen(0, 0, -6);
    expect(xy(m).x).toBeCloseTo(on.x, 0);
    expect(xy(m).y).toBeCloseTo(Math.max(on.y, feet.y - RING_RADIUS - RING_STEM_MAX), 0);
    // A short stem from the disc's edge to the ground point under them, never long.
    const stem = m.children.find((c) => c.style.height !== undefined && c.style.height !== '')!;
    expect(RING_RADIUS + Number.parseFloat(stem.style.height!)).toBeCloseTo(feet.y - xy(m).y, 0);
    expect(Number.parseFloat(stem.style.height!)).toBeLessThanOrEqual(RING_STEM_MAX + 0.5);
    // No words on the marker: they are in the rows at the top.
    expect(m.children.find((c) => c.textContent === 'Mate')).toBeUndefined();
    // The ring: full when just down, emptying with their time, red in the last quarter.
    const arc = find(m, (c) => c.style.strokeDashoffset !== undefined)!;
    expect(Number(arc.style.strokeDashoffset)).toBeCloseTo(0, 1);
    ring = 0.5;
    layer.update(camera, aside, 1, 1600, 900);
    const half = Number(arc.style.strokeDashoffset);
    expect(half).toBeCloseTo(Math.PI * 19, 1);
    expect(m.dataset.low).toBe('false');
    ring = 0.2;
    layer.update(camera, aside, 2, 1600, 900);
    expect(Number(arc.style.strokeDashoffset)).toBeGreaterThan(half);
    expect(m.dataset.low).toBe('true');
    // Off to the right: on the edge, with the arrow pointing right.
    where = { x: 60, z: -10 };
    layer.update(camera, { x: 0, y: 0, z: 0 }, 3, 1600, 900);
    expect(m.dataset.edge).toBe('true');
    expect(xy(m).x).toBeCloseTo(1600 - 44, 0);
    const arrow = m.children.find((c) => /rotate/.test(c.style.transform ?? ''))!;
    const [, angle] = /rotate\(([\d.-]+)rad/.exec(arrow.style.transform!)!;
    expect(Math.abs(Number(angle))).toBeLessThan(Math.PI / 2);
    // Behind the camera: on the bottom edge, pointing down; no stem to a point behind.
    where = { x: 0, z: 8 };
    layer.update(camera, { x: 0, y: 0, z: 0 }, 4, 1600, 900);
    expect(m.dataset.edge).toBe('true');
    expect(xy(m).y).toBeCloseTo(900 - 44, 0);
    expect(Number(/rotate\(([\d.-]+)rad/.exec(arrow.style.transform!)![1])).toBeGreaterThan(0);
    // With the body under the screen's bottom edge (here, below the home indicator's inset),
    // it goes to the edge rather than stand on screen over nothing.
    layer.insets = () => ({ top: 0, right: 0, bottom: 300, left: 0 });
    where = { x: 0, z: -6 };
    layer.update(camera, { x: 0, y: 0, z: 0 }, 5, 1600, 900);
    expect(feet.y).toBeGreaterThan(900 - 300);
    expect(m.dataset.edge).toBe('true');
    expect(xy(m).y).toBeCloseTo(900 - 300 - 44, 0);
    // On the edge it slides clear of a control in its way, along the edge.
    layer.edgeClear = () => [{ left: 700, top: 500, right: 900, bottom: 600 }];
    layer.update(camera, { x: 0, y: 0, z: 0 }, 6, 1600, 900);
    const slid = xy(m);
    expect(slid.y).toBeCloseTo(900 - 300 - 44, 0);
    expect(slid.x + RING_RADIUS <= 700 || slid.x - RING_RADIUS >= 900).toBe(true);
    // Its time reads as minutes and seconds.
    expect(clockText(562)).toBe('9:22');
    expect(clockText(5)).toBe('0:05');
  });

  it('rises straight up off the body, clear of the player and the controls, or goes to the edge (#296 round 10)', () => {
    const doc = new FakeDocument();
    const host = new FakeElement(doc);
    let where = { x: 0, z: -9 };
    const layer = new PingMarkerLayer(
      host as unknown as HTMLElement,
      () => undefined,
      () => [
        {
          pingId: 6,
          playerId: 'mate',
          entityId: 6,
          pingType: 'status.downed',
          x: where.x,
          y: 0,
          z: where.z,
          remainingMs: 0,
          expiresAt: Number.POSITIVE_INFINITY,
          receivedAt: 0,
          look: { icon: 'DOWNED', name: 'DOWN', color: '#e98b8b', ring: 1 },
        },
      ],
      'status-markers',
    );
    layer.reducedMotion = () => true;
    // A third-person camera behind and above the player; the teammate lies straight ahead of them.
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 500);
    camera.position.set(0, 2.4, 0);
    camera.lookAt(0, 0.8, -6);
    camera.updateMatrixWorld();
    const player = { x: 0, y: 0, z: -4 };
    const screen = (x: number, y: number, z: number) => {
      const v = new Vector3(x, y, z).project(camera);
      return { x: (v.x + 1) * 0.5 * 1600, y: (1 - v.y) * 0.5 * 900 };
    };
    const shown = () =>
      (layer.root as unknown as FakeElement).children.find((m) => m.style.display !== 'none')!;
    const xy = (m: FakeElement) => {
      const [, x, y] = /translate3d\(([\d.-]+)px, ([\d.-]+)px/.exec(m.style.transform!)!;
      return { x: Number(x), y: Number(y) };
    };
    const stemOf = (m: FakeElement) =>
      Number.parseFloat(
        m.children.find((c) => c.style.height !== undefined && c.style.height !== '')!.style
          .height!,
      );
    // #296 round 11 review: straight behind the player, the teammate's body is hidden by theirs:
    // the stem and its foot stand beside the player's outline, never on the player.
    layer.update(camera, player, 0, 1600, 900);
    const hiddenFeet = screen(0, 0, -9);
    const body = {
      left: screen(0, 0, -4).x - Math.max(18, (screen(0, 0, -4).y - screen(0, 1.8, -4).y) * 0.3),
      right: screen(0, 0, -4).x + Math.max(18, (screen(0, 0, -4).y - screen(0, 1.8, -4).y) * 0.3),
    };
    const beside = shown();
    expect(beside.dataset.edge).toBe('false');
    const bx = xy(beside).x;
    expect(bx - RING_RADIUS >= body.right || bx + RING_RADIUS <= body.left).toBe(true);
    expect(RING_RADIUS + stemOf(beside)).toBeCloseTo(hiddenFeet.y - xy(beside).y, 0);
    // Held on that side, frame after frame.
    layer.update(camera, player, 8, 1600, 900);
    expect(xy(shown()).x).toBeCloseTo(bx, 0);
    // Just clear of the player's side, the teammate's own feet are in view: the foot back on them,
    // the disc still rising over the player's head.
    where = { x: 1.35, z: -9 };
    layer.update(camera, player, 12, 1600, 900);
    const m = shown();
    const head = screen(0, 1.8, -4);
    const feet = screen(where.x, 0, where.z);
    expect(m.dataset.edge).toBe('false');
    // Straight above the body (perspective aside), the disc's bottom over the player's head.
    expect(Math.abs(xy(m).x - feet.x)).toBeLessThan(8);
    expect(xy(m).y + RING_RADIUS).toBeLessThanOrEqual(head.y);
    // The stem's foot still on the body, and the rise never past its longest.
    expect(RING_RADIUS + stemOf(m)).toBeCloseTo(feet.y - xy(m).y, 0);
    expect(stemOf(m)).toBeLessThanOrEqual(RING_STEM_MAX + RING_LIFT_MAX + 0.5);
    // Held: a step that would only just clear it does not drop it back onto the player.
    layer.update(camera, player, 16, 1600, 900);
    expect(xy(shown()).y + RING_RADIUS).toBeLessThanOrEqual(head.y);
    // A control over the spot: it rises past that too.
    layer.edgeClear = () => [
      { left: feet.x - 30, top: head.y - 45, right: feet.x + 30, bottom: head.y - 30 },
    ];
    layer.update(camera, player, 32, 1600, 900);
    expect(shown().dataset.edge).toBe('false');
    expect(xy(shown()).y + RING_RADIUS).toBeLessThanOrEqual(head.y - 45);
    // The player close in front, the teammate just past them: clearing the player's head would
    // take more than 120 px of rise, so the edge form.
    layer.edgeClear = () => [];
    where = { x: 0, z: -4.6 };
    layer.update(camera, { x: 0, y: 0, z: -2.5 }, 48, 1600, 900);
    expect(shown().dataset.edge).toBe('true');
  });

  it('works out how far a disc must rise to clear boxes above it', () => {
    expect(liftClear(100, 100, 20, [], 6, 120)).toBe(0);
    // A box under the disc's lower half: rise to its top less the gap and radius.
    expect(liftClear(100, 100, 20, [{ left: 80, top: 110, right: 120, bottom: 200 }], 6, 120)).toBe(
      100 - (110 - 6 - 20),
    );
    // Two stacked boxes: past the first, then past the second.
    const two = [
      { left: 80, top: 90, right: 120, bottom: 200 },
      { left: 80, top: 30, right: 120, bottom: 60 },
    ];
    expect(liftClear(100, 100, 20, two, 6, 200)).toBe(100 - (30 - 6 - 20));
  });

  it('slides a marker on the edge along it, clear of the controls (#296 round 10)', () => {
    const rect = { left: 44, top: 44, right: 346, bottom: 766 };
    // On the bottom edge over the stick: it moves along the bottom edge to the nearest clear spot.
    const stick = { left: 27, top: 673, right: 143, bottom: 790 };
    const spot = slideAlongEdge(79, 766, 30, rect, [stick]);
    expect(spot.y).toBe(766);
    expect(spot.x).toBeGreaterThanOrEqual(143 + 30);
    expect(spot.x).toBeLessThan(143 + 30 + 4);
    // Clear already: it stays. On a side edge it moves up or down. Nowhere clear: it stays.
    expect(slideAlongEdge(200, 766, 30, rect, [stick])).toEqual({ x: 200, y: 766 });
    const side = slideAlongEdge(346, 500, 30, rect, [
      { left: 300, top: 430, right: 390, bottom: 560 },
    ]);
    expect(side.x).toBe(346);
    expect(side.y < 430 - 30 || side.y > 560 + 30).toBe(true);
    const wall = { left: 0, top: 0, right: 390, bottom: 844 };
    expect(slideAlongEdge(79, 766, 30, rect, [wall])).toEqual({ x: 79, y: 766 });
  });

  it('fades a marker out over the end of its life', () => {
    const { layer, camera } = setup();
    applyCommsEvents([{ type: 'PING_PLACED', tick: 1, ping: pingView(1) }], 0);
    layer.update(camera, null, 1000);
    expect(markers(layer)[0]!.style.opacity).toBe('1.000');
    layer.update(camera, null, 9000);
    expect(Number(markers(layer)[0]!.style.opacity)).toBeLessThan(0.5);
  });
});

describe('comms UI', () => {
  it('renders chat as plain text, own lines marked', () => {
    const messages = [chat(1, '<b>stay</b> in the light', 'p1'), chat(2, 'ok', 'p2')].map((e) => ({
      ...(e as Extract<SimEvent, { type: 'CHAT_MESSAGE' }>),
      receivedAt: 0,
    }));
    const html = renderToStaticMarkup(<ChatLog messages={messages} me="p2" className="log" />);
    expect(html).toContain('&lt;b&gt;stay&lt;/b&gt; in the light');
    expect(html).not.toContain('<b>stay');
    expect(html.match(/data-self="true"/g)).toHaveLength(1);
    const input = renderToStaticMarkup(<ChatInput />);
    expect(input).toContain('maxLength="140"');
    expect(input).toContain('enterKeyHint="send"');
  });

  it('draws the Hollowman tells only on lines the server styled (#230)', () => {
    applyCommsEvents(
      [
        chat(1, 'anyone got wood', 'x1'),
        { ...chat(2, 'you woke me', 'x1'), style: { name: 'FLICKER', text: 'GLITCH' } } as SimEvent,
      ],
      0,
    );
    const messages = commsStore.getState().messages;
    expect(messages[0]).not.toHaveProperty('style');
    expect(messages[1]?.style).toEqual({ name: 'FLICKER', text: 'GLITCH' });
    const html = renderToStaticMarkup(<ChatLog messages={messages} me="p2" className="log" />);
    expect(html.match(/data-name-effect="FLICKER"/g)).toHaveLength(1);
    expect(html.match(/data-text-effect="GLITCH"/g)).toHaveLength(1);
    // A plain line has no effect attributes at all: it looks exactly like a player's.
    expect(html.split('<li')[1]).not.toContain('effect');
  });

  it('keeps the newest line in view, without yanking a reader who scrolled up (#238)', () => {
    // A log 200 px tall holding 600 px of lines: at the bottom, a few pixels off, or reading back.
    expect(atBottom({ scrollTop: 400, scrollHeight: 600, clientHeight: 200 })).toBe(true);
    expect(atBottom({ scrollTop: 395, scrollHeight: 600, clientHeight: 200 })).toBe(true);
    expect(atBottom({ scrollTop: 120, scrollHeight: 600, clientHeight: 200 })).toBe(false);
    // A log that does not scroll yet always shows its newest line.
    expect(atBottom({ scrollTop: 0, scrollHeight: 150, clientHeight: 200 })).toBe(true);
    // A new line follows a reader at the bottom; one reading history stays put and is told.
    expect(onNewLine(true)).toEqual({ scroll: true, unseen: false });
    expect(onNewLine(false)).toEqual({ scroll: false, unseen: true });
    // A log starts at its newest line with nothing unseen; the jump button is a real button.
    const messages = [chat(1, 'hi', 'p1')].map((e) => ({
      ...(e as Extract<SimEvent, { type: 'CHAT_MESSAGE' }>),
      receivedAt: 0,
    }));
    const html = renderToStaticMarkup(<ChatLog messages={messages} me="p2" className="log" />);
    expect(html).not.toContain('chat-new-messages');
    const jump = renderToStaticMarkup(<NewMessages onClick={() => undefined} />);
    expect(jump).toMatch(/^<button type="button"[^>]*data-testid="chat-new-messages"/);
    expect(jump).toContain('New messages');
  });

  it('lifts the chat above a keyboard that only shrinks the visual viewport (iOS, #238)', () => {
    // iPhone 13 sideways: the layout stays 390 px tall and the panel rests 16 px above its bottom;
    // the keyboard leaves the top 170 visible. Lifted so it ends 16 px above the keyboard.
    expect(keyboardInset(374, { offsetTop: 0, height: 170 })).toBe(220);
    // iOS also pans the visible area down to the focused input: the lift shrinks by that much.
    expect(keyboardInset(374, { offsetTop: 60, height: 170 })).toBe(160);
    // No keyboard, or a browser that resizes the layout for it (Android, desktop): no lift.
    expect(keyboardInset(374, { offsetTop: 0, height: 390 })).toBe(0);
    // A panel the touch layout docks higher (portrait, above the buttons) is already clear.
    expect(keyboardInset(472, { offsetTop: 0, height: 508 })).toBe(0);
    // Never negative.
    expect(keyboardInset(374, { offsetTop: 300, height: 200 })).toBe(0);
  });

  it('shows chat and pings in multiplayer only', () => {
    expect(commsVisible('MULTIPLAYER')).toBe(true);
    expect(commsVisible('SINGLE_PLAYER')).toBe(false);
    expect(commsVisible(null)).toBe(false);
    // Before WELCOME (and in single player) nothing renders.
    expect(renderToStaticMarkup(<LobbyChat />)).toBe('');
    expect(renderToStaticMarkup(<CommsHud />)).toBe('');
  });
});
