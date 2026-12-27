/**
 * Creature speech bubbles (#50: Snot Meat's '*slithers*', 'Yoink.'), drawn as pooled HTML over
 * the canvas like the ping markers: readable at night, no draw calls. A line comes from the
 * public `ENEMY_SPOKE` event; its bubble follows the speaker while the speaker is in view, holds
 * where it was said if not, and fades after `LINE_SECONDS`. One bubble per speaker: a new line
 * replaces the last. Only lines said in front of the camera and within `HEAR_METRES` show.
 *
 * An action in asterisks (`*slithers*`) shows without them, in italics.
 */
import type { SimEvent } from '@fch/protocol';
import { Vector3, type Camera } from 'three';
import type { ClientGameState } from '../state/game-store';
import styles from './speech-bubbles.module.css';

/** Elements made up front: more speakers at once than this reuse the oldest. */
export const BUBBLE_POOL = 4;
/** How long a line stays up, seconds; the last `FADE_SECONDS` of it fading. */
export const LINE_SECONDS = 3.2;
const FADE_SECONDS = 0.6;
/**
 * A line ages at most this much a frame, seconds: on a slow device (or a capture) a line still
 * shows for at least `LINE_SECONDS / MAX_FRAME_SECONDS` frames instead of fading before it is seen.
 */
export const MAX_FRAME_SECONDS = 0.1;
/** Lines said further than this from the camera are not shown, metres. */
export const HEAR_METRES = 30;
/** The bubble's tail sits this far above the point it was said at, CSS px. */
const LIFT_PX = 12;

type Spoke = Extract<SimEvent, { type: 'ENEMY_SPOKE' }>;

interface Bubble {
  el: HTMLDivElement;
  /** The speaker, or -1 for a free bubble. */
  entityId: number;
  /** Where it was said, and how far above the speaker's feet. */
  at: { x: number; y: number; z: number };
  rise: number;
  /** Seconds left. */
  left: number;
  shown: boolean;
}

/** A line as shown: its text, and whether it is an action (`*slithers*`). */
export function lineLook(text: string): { text: string; action: boolean } {
  const m = /^\*(.+)\*$/.exec(text.trim());
  return m ? { text: m[1]!, action: true } : { text, action: false };
}

export class SpeechBubbleLayer {
  private readonly root: HTMLDivElement;
  private readonly pool: Bubble[] = [];
  private lastEvent: SimEvent | null = null;
  private readonly v = new Vector3();
  private last = -1;

  private readonly state: () => ClientGameState;
  private readonly now: () => number;

  constructor(
    host: HTMLElement,
    state: () => ClientGameState,
    now: () => number = () => performance.now() / 1000,
  ) {
    this.state = state;
    this.now = now;
    const doc = host.ownerDocument;
    this.root = doc.createElement('div');
    this.root.className = styles.layer ?? '';
    this.root.dataset.testid = 'speech-bubbles';
    host.appendChild(this.root);
    for (let i = 0; i < BUBBLE_POOL; i++) {
      const el = doc.createElement('div');
      el.className = styles.bubble ?? '';
      el.style.display = 'none';
      el.dataset.testid = 'speech-bubble';
      this.root.appendChild(el);
      this.pool.push({
        el,
        entityId: -1,
        at: { x: 0, y: 0, z: 0 },
        rise: 0,
        left: 0,
        shown: false,
      });
    }
  }

  /** Once a frame, after the camera moves. */
  update(camera: Camera): void {
    const t = this.now();
    const dt = this.last < 0 ? 0 : Math.min(MAX_FRAME_SECONDS, Math.max(0, t - this.last));
    this.last = t;
    const state = this.state();
    this.read(state);
    const view = this.root.ownerDocument.defaultView;
    const width = view?.innerWidth ?? 0;
    const height = view?.innerHeight ?? 0;
    const cam = camera.getWorldPosition(this.v.set(0, 0, 0));
    const cx = cam.x;
    const cy = cam.y;
    const cz = cam.z;
    for (const b of this.pool) {
      if (b.left <= 0) continue;
      b.left -= dt;
      const speaker = b.entityId >= 0 ? state.entities[b.entityId]?.transform : undefined;
      if (speaker) b.at = { x: speaker.x, y: speaker.y + b.rise, z: speaker.z };
      const far = Math.hypot(b.at.x - cx, b.at.y - cy, b.at.z - cz) > HEAR_METRES;
      const p = this.v.set(b.at.x, b.at.y, b.at.z).project(camera);
      const visible = b.left > 0 && !far && p.z < 1 && Math.abs(p.x) <= 1.1 && Math.abs(p.y) <= 1.1;
      if (!visible) {
        this.hide(b);
        continue;
      }
      const sx = ((p.x + 1) / 2) * width;
      const sy = ((1 - p.y) / 2) * height;
      const w = b.el.offsetWidth;
      const h = b.el.offsetHeight;
      b.el.style.transform = `translate3d(${Math.round(sx - w / 2)}px, ${Math.round(sy - h - LIFT_PX)}px, 0)`;
      b.el.style.opacity = String(Math.min(1, b.left / FADE_SECONDS));
      if (!b.shown) {
        b.el.style.display = '';
        b.shown = true;
      }
    }
  }

  dispose(): void {
    this.root.remove();
  }

  /** New lines since last frame. */
  private read(state: ClientGameState): void {
    const events = state.recentEvents;
    let start = 0;
    if (this.lastEvent) {
      const i = events.lastIndexOf(this.lastEvent);
      start = i === -1 ? 0 : i + 1;
    }
    for (let i = start; i < events.length; i++) {
      const e = events[i]!;
      if (e.type === 'ENEMY_SPOKE') this.say(e, state);
    }
    this.lastEvent = events.at(-1) ?? null;
  }

  private say(e: Spoke, state: ClientGameState): void {
    // Its speaker's bubble, else a free one, else the one with least time left.
    const b =
      this.pool.find((x) => x.left > 0 && x.entityId === e.entityId) ??
      this.pool.find((x) => x.left <= 0) ??
      this.pool.reduce((a, x) => (x.left < a.left ? x : a));
    const speaker = state.entities[e.entityId]?.transform;
    b.entityId = e.entityId;
    b.at = { ...e.at };
    b.rise = speaker ? e.at.y - speaker.y : 0;
    b.left = LINE_SECONDS;
    const look = lineLook(e.text);
    b.el.textContent = look.text;
    b.el.className = `${styles.bubble ?? ''} ${look.action ? (styles.action ?? '') : ''}`.trim();
    b.el.dataset.line = e.text;
  }

  private hide(b: Bubble): void {
    if (!b.shown) return;
    b.el.style.display = 'none';
    b.shown = false;
  }
}
