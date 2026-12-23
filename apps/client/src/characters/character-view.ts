import {
  type AnimationAction,
  AnimationMixer,
  type AnimationClip,
  type Bone,
  Group,
  LoopOnce,
  LoopRepeat,
  type Object3D,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { deriveClip } from './crouch-clip';
import {
  authoredSpeed,
  blendWeightsInto,
  DEFAULT_LOCOMOTION_TUNING,
  LOCOMOTION_STATES,
  type LocomotionInput,
  type LocomotionState,
  type LocomotionTuning,
  type LocomotionWeights,
  STATE_COUNT,
  targetWeightsInto,
  type WeightArray,
  weightsRecord,
} from './locomotion';
import type { Appearance } from '@fch/protocol';
import { applyAppearance } from './appearance';
import type { CharacterRig, ClipSource, OptionalLocomotionState } from './rigs';
import { GroundContact, type GroundAt } from './ground-contact';
import { ArmClearance } from './arm-clearance';
import type { Footprint } from '../engine/contact-shadows';

/**
 * Clips for a rig, resolved once per loaded GLB and shared by every character
 * that uses it (clips bind by bone name, so one set drives every clone).
 */
export function resolveRigClips(
  rig: CharacterRig,
  source: Object3D,
  animations: readonly AnimationClip[],
): Record<LocomotionState, AnimationClip> {
  const byName = new Map(animations.map((a) => [a.name, a]));
  const out = {} as Record<LocomotionState, AnimationClip>;
  for (const state of LOCOMOTION_STATES) {
    const src = clipSource(rig, state);
    const base = byName.get(src.clip);
    if (!base) throw new Error(`Rig ${rig.asset} has no clip "${src.clip}" for ${state}`);
    out[state] = src.pose ? deriveClip(base, `${src.clip}+${state}`, src.pose, source) : base;
  }
  // States that share a source clip (run/sprint) need their own clip objects:
  // the mixer keeps one action per clip.
  const seen = new Set<AnimationClip>();
  for (const state of LOCOMOTION_STATES) {
    if (seen.has(out[state])) out[state] = out[state].clone();
    seen.add(out[state]);
  }
  return out;
}

/** Where a state's clip comes from: a rig without directional steps plays its walk (#231). */
export function clipSource(rig: CharacterRig, state: LocomotionState): ClipSource {
  return (rig.clips as Partial<Record<LocomotionState, ClipSource>>)[state] ?? rig.clips.walk;
}

const OPTIONAL_STATES: readonly OptionalLocomotionState[] = [
  'strafeLeft',
  'strafeRight',
  'backpedal',
];

/** Share of a cycle two gaits may drift apart before the follower is put back in phase. */
const PHASE_TOLERANCE = 0.01;

/** One rendered character: a skinned clone of the rig with its own mixer. */
export class CharacterView {
  readonly root = new Group();
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<LocomotionState, AnimationAction>;
  /** Blended weights and this frame's targets, indexed like `LOCOMOTION_STATES`. */
  private readonly weights: WeightArray = new Float64Array(STATE_COUNT);
  private readonly target: WeightArray = new Float64Array(STATE_COUNT);
  /** Actions and per-clip rate multipliers in `LOCOMOTION_STATES` order (no keyed lookups per frame). */
  private readonly actionList: AnimationAction[] = [];
  /** Per action: the effective weight last given to the mixer (NaN: must be set again). */
  private readonly applied = new Float64Array(STATE_COUNT).fill(Number.NaN);
  /** Per action: a gait cycle authored on this skeleton, true to flat ground (#231). */
  private readonly authoredGait: boolean[] = [];
  /** The rig has its own side-steps and backpedal (otherwise heading is ignored). */
  private readonly directional: boolean;
  /** Per action: a looping gait clip (not played once, not held on a frame). */
  private readonly looping: boolean[] = [];
  private readonly clipRates = new Float64Array(STATE_COUNT);
  /** Ground speed each clip was authored for (0: plays at its own rate; see `playbackRate`). */
  private readonly authoredSpeed = new Float64Array(STATE_COUNT);
  private readonly rig: CharacterRig;
  private readonly tuning: LocomotionTuning;
  private readonly model: Object3D;
  private wasAirborne = false;
  /** How much longer this body's strides are than the rig's (its appearance scale). */
  private strideScale = 1;
  /** Keeps the soles on the ground (null for a rig without feet). */
  private readonly contact: GroundContact | null;
  /** Keeps the arms out of the body (null for a rig without the bones). */
  private readonly clearance: ArmClearance | null;
  /**
   * Every bone, and its animated pose (position xyz, quaternion xyzw) as the mixer left it last
   * frame. three's mixer only writes a bone whose animated value changed since the frame before,
   * so a bone held still by its clip (the fingers in the idle), or one no clip animates, keeps
   * whatever the procedural layers did to it after the mixer: the flashlight grip then curled the
   * fingers a little further every frame, spinning them round the barrel (#198). Restoring this
   * before each mixer update makes every layer start from the clip's pose.
   */
  private readonly bones: Object3D[] = [];
  private readonly animated: Float64Array;
  private posed = false;
  /** The terrain height under a point; null treats the ground as flat at the root's height. */
  groundAt: GroundAt = null;

  constructor(
    rig: CharacterRig,
    source: Object3D,
    clips: Record<LocomotionState, AnimationClip>,
    tuning: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
  ) {
    this.rig = rig;
    this.tuning = tuning;
    const model = cloneSkinned(source);
    this.model = model;
    model.scale.setScalar(rig.scale);
    model.rotation.y = rig.facing;
    this.root.add(model);
    model.traverse((o) => {
      if ((o as Bone).isBone) this.bones.push(o);
    });
    this.animated = new Float64Array(this.bones.length * 7);
    this.directional = OPTIONAL_STATES.some((s) => rig.clips[s] !== undefined);
    this.mixer = new AnimationMixer(model);
    this.actions = {} as Record<LocomotionState, AnimationAction>;
    for (const state of LOCOMOTION_STATES) {
      const src = clipSource(rig, state);
      const own = this.mixer.clipAction(clips[state]);
      if (src.once) {
        own.setLoop(LoopOnce, 1);
        own.clampWhenFinished = true;
      } else {
        own.setLoop(LoopRepeat, Infinity);
      }
      own.setEffectiveWeight(0);
      own.play();
      if (src.holdAt !== undefined) {
        own.time = src.holdAt * own.getClip().duration;
        own.paused = true;
      }
      this.actions[state] = own;
      this.actionList.push(own);
      this.looping.push(!src.once && src.holdAt === undefined);
      this.authoredGait.push(!src.pose && (rig.gaits?.some((g) => g.name === src.clip) ?? false));
      const i = this.actionList.length - 1;
      this.clipRates[i] = src.rate ?? 1;
      this.authoredSpeed[i] = authoredSpeed(state, tuning) ?? 0;
    }
    this.contact = rig.feet ? GroundContact.create(source, model, rig.feet) : null;
    this.clearance = rig.armClearance ? ArmClearance.create(source, model, rig.armClearance) : null;
    this.weights[LOCOMOTION_STATES.indexOf('idle')] = 1;
    this.actions.idle.setEffectiveWeight(1);
  }

  /** Show a player's appearance (colours, face, modular parts, height and build). */
  setAppearance(appearance: Appearance): void {
    const s = applyAppearance(this.model, appearance, this.rig.appearance);
    this.model.scale.set(this.rig.scale * s.x, this.rig.scale * s.y, this.rig.scale * s.z);
    // A taller body takes longer strides: its gaits play slower for the same speed (#231).
    this.strideScale = s.z;
  }

  /** Current blended weights (for debugging and tests). */
  get currentWeights(): Readonly<LocomotionWeights> {
    return weightsRecord(this.weights);
  }

  update(input: LocomotionInput, dt: number): void {
    const airborne = input.mode === 'AIRBORNE';
    if (airborne && !this.wasAirborne) this.actions.jump.reset().play();
    this.wasAirborne = airborne;
    blendWeightsInto(
      this.weights,
      targetWeightsInto(input, this.tuning, this.target, this.directional),
      this.tuning.blendRate,
      dt,
      this.weights,
    );
    // The looping action leading the blend: one that fades in picks up its gait phase.
    let lead = -1;
    for (let i = 0; i < STATE_COUNT; i++) {
      if (
        this.looping[i] &&
        this.actionList[i]!.enabled &&
        (lead < 0 || this.weights[i]! > this.weights[lead]!)
      )
        lead = i;
    }
    // The gait leading the blend: every other gait plays in phase with it (#231), so blending a
    // walk into a jog, or a step into a side-step, never crosses the legs. Each gait's clip
    // starts at the left heel strike.
    let gait = -1;
    for (let i = 0; i < STATE_COUNT; i++) {
      if (
        this.authoredSpeed[i]! > 0 &&
        this.looping[i] &&
        this.weights[i]! > 0 &&
        (gait < 0 || this.weights[i]! > this.weights[gait]!)
      )
        gait = i;
    }
    let gaitPhase = 0;
    let gaitRate = 0;
    if (gait >= 0) {
      const g = this.actionList[gait]!;
      const duration = g.getClip().duration;
      gaitPhase = duration > 0 ? (g.time % duration) / duration : 0;
      const authored = this.authoredSpeed[gait]! * this.strideScale;
      const stride = Math.min(1.5, Math.max(0.5, input.speed / authored));
      gaitRate = (stride * this.clipRates[gait]!) / duration;
    }
    for (let i = 0; i < STATE_COUNT; i++) {
      // Only touch an action whose value changed: once a blend settles, a character standing or
      // moving steadily makes no calls into the mixer's setters at all.
      const action = this.actionList[i]!;
      const weight = this.weights[i]!;
      // An action at zero weight is switched off, so the mixer does no per-frame work for it
      // (three.js advances the time and weight of every enabled action, which allocates). It
      // comes back in step with the gait it blends into.
      if (weight === 0) {
        if (action.enabled) {
          action.enabled = false;
          this.applied[i] = Number.NaN; // the mixer zeroes a disabled action's effective weight
        }
        continue;
      }
      if (!action.enabled) {
        action.enabled = true;
        if (this.looping[i] && lead >= 0 && lead !== i) {
          const from = this.actionList[lead]!;
          action.time = (from.time / from.getClip().duration) * action.getClip().duration;
        }
      }
      if (this.applied[i] !== weight) {
        action.setEffectiveWeight(weight);
        this.applied[i] = weight;
      }
      // `playbackRate`, inlined: the per-frame path makes no call that returns a number.
      const authored = this.authoredSpeed[i]! * this.strideScale;
      let rate: number;
      if (gait >= 0 && authored > 0 && this.looping[i]) {
        // In phase with the leading gait, at its cycle rate.
        const duration = action.getClip().duration;
        // Equal cycle rates keep them in phase: only a drift (or the first frame) is corrected,
        // so a steady blend writes no time (the per-frame path stays allocation-free).
        if (i !== gait) {
          const target = gaitPhase * duration;
          const drift = Math.abs(action.time - target);
          if (drift > PHASE_TOLERANCE * duration && drift < (1 - PHASE_TOLERANCE) * duration) {
            action.time = target;
          }
        }
        rate = gaitRate * duration;
      } else {
        const stride = authored > 0 ? Math.min(1.5, Math.max(0.5, input.speed / authored)) : 1;
        rate = stride * this.clipRates[i]!;
      }
      if (action.timeScale !== rate) action.setEffectiveTimeScale(rate);
    }
    if (this.posed) this.restoreAnimatedPose();
    this.mixer.update(dt);
    this.saveAnimatedPose();
    this.clearance?.update();
    let authored = 0;
    for (let i = 0; i < STATE_COUNT; i++) if (this.authoredGait[i]) authored += this.weights[i]!;
    this.contact?.update(this.model, !airborne, this.groundAt, dt, authored);
  }

  private saveAnimatedPose(): void {
    const a = this.animated;
    for (let i = 0, k = 0; i < this.bones.length; i++, k += 7) {
      const { position: p, quaternion: q } = this.bones[i]!;
      a[k] = p.x;
      a[k + 1] = p.y;
      a[k + 2] = p.z;
      a[k + 3] = q.x;
      a[k + 4] = q.y;
      a[k + 5] = q.z;
      a[k + 6] = q.w;
    }
    this.posed = true;
  }

  private restoreAnimatedPose(): void {
    const a = this.animated;
    for (let i = 0, k = 0; i < this.bones.length; i++, k += 7) {
      const { position: p, quaternion: q } = this.bones[i]!;
      p.set(a[k]!, a[k + 1]!, a[k + 2]!);
      q.set(a[k + 3]!, a[k + 4]!, a[k + 5]!, a[k + 6]!);
    }
  }

  /** Where the feet stand now, for the contact shadow (`height` Infinity for a rig without feet). */
  footprint(out: Footprint): Footprint {
    if (!this.contact) {
      out.height = Number.POSITIVE_INFINITY;
      return out;
    }
    return this.contact.footprint(this.model, this.groundAt, out);
  }

  /** The model's ground-contact offset this frame (metres; for tests and debugging). */
  get groundOffset(): number {
    return this.contact?.offset ?? 0;
  }

  /**
   * How far the lowest sole is above the ground under it as posed now (metres; NaN for a rig
   * without feet). For tests and the debug probe.
   */
  groundClearance(): number {
    return this.contact ? this.contact.clearance(this.model, this.groundAt) : Number.NaN;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.root.removeFromParent();
  }
}
