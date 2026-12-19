import {
  type AnimationAction,
  AnimationMixer,
  type AnimationClip,
  Group,
  LoopOnce,
  LoopRepeat,
  type Object3D,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { deriveClip } from './crouch-clip';
import {
  blendWeights,
  DEFAULT_LOCOMOTION_TUNING,
  LOCOMOTION_STATES,
  type LocomotionInput,
  type LocomotionState,
  type LocomotionTuning,
  type LocomotionWeights,
  playbackRate,
  targetWeights,
  zeroWeights,
} from './locomotion';
import type { Appearance } from '@fch/protocol';
import { applyAppearance } from './appearance';
import type { CharacterRig } from './rigs';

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
    const src = rig.clips[state];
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

/** One rendered character: a skinned clone of the rig with its own mixer. */
export class CharacterView {
  readonly root = new Group();
  private readonly mixer: AnimationMixer;
  private readonly actions: Record<LocomotionState, AnimationAction>;
  private weights: LocomotionWeights = zeroWeights();
  private readonly rig: CharacterRig;
  private readonly tuning: LocomotionTuning;
  private readonly model: Object3D;
  private wasAirborne = false;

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
    this.mixer = new AnimationMixer(model);
    this.actions = {} as Record<LocomotionState, AnimationAction>;
    for (const state of LOCOMOTION_STATES) {
      const src = rig.clips[state];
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
    }
    this.weights.idle = 1;
    this.actions.idle.setEffectiveWeight(1);
  }

  /** Show a player's appearance (colours, face, modular parts, height and build). */
  setAppearance(appearance: Appearance): void {
    const s = applyAppearance(this.model, appearance, this.rig.appearance);
    this.model.scale.set(this.rig.scale * s.x, this.rig.scale * s.y, this.rig.scale * s.z);
  }

  /** Current blended weights (for debugging and tests). */
  get currentWeights(): Readonly<LocomotionWeights> {
    return this.weights;
  }

  update(input: LocomotionInput, dt: number): void {
    const airborne = input.mode === 'AIRBORNE';
    if (airborne && !this.wasAirborne) this.actions.jump.reset().play();
    this.wasAirborne = airborne;
    this.weights = blendWeights(
      this.weights,
      targetWeights(input, this.tuning),
      this.tuning.blendRate,
      dt,
    );
    for (const state of LOCOMOTION_STATES) {
      const action = this.actions[state];
      action.setEffectiveWeight(this.weights[state]);
      action.setEffectiveTimeScale(
        playbackRate(state, input.speed, this.tuning) * (this.rig.clips[state].rate ?? 1),
      );
    }
    this.mixer.update(dt);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.root.removeFromParent();
  }
}
