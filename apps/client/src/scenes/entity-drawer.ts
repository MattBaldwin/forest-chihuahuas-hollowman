import type { EntityId, EntityState, TransformState } from '@fch/protocol';
import type { Object3D } from 'three';
import { headingOf, type LocomotionInput } from '../characters/locomotion';
import { framePhases } from '../engine/perf/frame-phases';
import type { LocalRenderState } from '../net/local-prediction';
import { CoveredGround } from './covered-ground';

/** A drawn entity: its root follows the entity's transform; `update` animates it. */
export interface DrawnView {
  readonly root: Object3D;
  update(input: LocomotionInput, dt: number): void;
}

/** What the drawer reads each frame (a `GameSession`, or a stand-in in tests). */
export interface DrawSource {
  readonly welcome: { readonly entityId: EntityId } | null;
  readonly prediction: { render(alpha: number, dt: number): LocalRenderState } | null;
  readonly mirror: { get(id: EntityId): EntityState | undefined };
  transformInto(id: EntityId, out: TransformState): TransformState | undefined;
}

/**
 * Draws every entity view each frame: the local player from prediction (immediate), everyone
 * else interpolated between snapshots. Views live in parallel arrays and every per-frame value is
 * written into scratch objects, so a frame allocates nothing however many entities there are
 * (no iterator, entry array, transform or motion object per entity).
 */
export class EntityDrawer<V extends DrawnView> {
  private readonly ids: EntityId[] = [];
  private readonly views: V[] = [];
  /** Whether each view gets on as fast as it wants to: blocked, its legs must not run on. */
  private readonly covered: CoveredGround[] = [];
  private readonly index = new Map<EntityId, number>();
  /** Scratch for a remote entity's interpolated transform and motion. */
  private readonly remote: TransformState = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly motion: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' };
  /** The local player's transform this frame (valid until the next `draw`). */
  private readonly local: TransformState = { x: 0, y: 0, z: 0, yaw: 0 };

  /** Metres to draw a figure above its authoritative height (the look trial's sculpted ground). */
  lift: ((x: number, z: number) => number) | null = null;

  get size(): number {
    return this.views.length;
  }

  has(id: EntityId): boolean {
    return this.index.has(id);
  }

  /** The views in draw order (the drawer's own array: copy it before changing the set). */
  values(): readonly V[] {
    return this.views;
  }

  get(id: EntityId): V | undefined {
    const i = this.index.get(id);
    return i === undefined ? undefined : this.views[i];
  }

  add(id: EntityId, view: V): void {
    if (this.index.has(id)) throw new Error(`Entity ${id} already has a view`);
    this.index.set(id, this.views.length);
    this.ids.push(id);
    this.views.push(view);
    this.covered.push(new CoveredGround());
  }

  /** Remove and return an entity's view (the caller disposes it). */
  remove(id: EntityId): V | undefined {
    const i = this.index.get(id);
    if (i === undefined) return undefined;
    const view = this.views[i]!;
    // Swap the last view into the gap.
    const last = this.views.length - 1;
    if (i !== last) {
      this.views[i] = this.views[last]!;
      this.ids[i] = this.ids[last]!;
      this.covered[i] = this.covered[last]!;
      this.index.set(this.ids[i]!, i);
    }
    this.views.pop();
    this.ids.pop();
    this.covered.pop();
    this.index.delete(id);
    return view;
  }

  /** Remove every view, calling `dispose` on each. */
  clear(dispose: (view: V) => void): void {
    for (const view of this.views) dispose(view);
    this.views.length = 0;
    this.ids.length = 0;
    this.covered.length = 0;
    this.index.clear();
  }

  /**
   * Place and animate every view for this frame. `alpha` is the client tick clock's progress
   * between predicted ticks. Returns the local player's transform (a scratch object reused by the
   * next call), or null when the local player is not drawn.
   */
  draw(source: DrawSource, alpha: number, dt: number): Readonly<TransformState> | null {
    const localId = source.welcome?.entityId;
    let local: TransformState | null = null;
    for (let i = 0; i < this.views.length; i++) {
      const id = this.ids[i]!;
      const view = this.views[i]!;
      let t: TransformState | undefined;
      let motion: LocomotionInput;
      let predicted: LocalRenderState | undefined;
      if (id === localId) {
        // Client prediction is local simulation work for the perf monitor (#156).
        framePhases.begin('sim');
        predicted = source.prediction?.render(alpha, dt);
        framePhases.end('sim');
      }
      if (predicted) {
        t = predicted.transform;
        motion = predicted;
      } else {
        const state = source.mirror.get(id);
        if (!state) continue;
        t = source.transformInto(id, this.remote);
        if (!t) continue;
        const v = state.velocity;
        motion = this.motion;
        motion.mode = state.player?.movement ?? 'IDLE';
        motion.speed = v ? Math.sqrt(v.x * v.x + v.z * v.z) : 0;
        motion.vy = v?.y ?? 0;
        motion.heading = v ? headingOf(v.x, v.z, t.yaw) : 0;
        motion.action = state.combat?.action ?? 'NONE';
      }
      const y = this.lift ? t.y + this.lift(t.x, t.z) : t.y;
      view.root.position.set(t.x, y, t.z);
      view.root.rotation.y = t.yaw;
      motion.speed = this.covered[i]!.speed(motion.speed, t.x, t.z, dt);
      view.update(motion, dt);
      if (id === localId) {
        local = this.local;
        local.x = t.x;
        local.y = y;
        local.z = t.z;
        local.yaw = t.yaw;
      }
    }
    return local;
  }
}
