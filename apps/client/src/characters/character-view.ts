import { Vector3 } from 'three';
import type { PosesBody } from './flashlight-hold';
import {
  type AnimationAction,
  AnimationMixer,
  type AnimationClip,
  type Bone,
  type Color,
  Group,
  LoopOnce,
  LoopRepeat,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PropertyBinding,
  SkinnedMesh,
} from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { deriveClip } from './crouch-clip';
import {
  authoredSpeed,
  blendRateFor,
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
import {
  blendCombatWeight,
  COMBAT_CLIPS,
  type CombatClip,
  combatClipFor,
  fitRate,
  flinchWeight,
  FLINCH_SECONDS,
} from './combat-pose';
import { applyAppearance } from './appearance';
import { setGhost } from './ghost-rim';
import { hullMaterial, hullSource, makeHull } from './outline-hull';
import type { CharacterRig, ClipSource, OptionalLocomotionState } from './rigs';
import { GroundContact, type GroundAt } from './ground-contact';
import { ArmClearance } from './arm-clearance';
import { CHARACTER_ORDER, type Footprint } from '../engine/contact-shadows';

/**
 * Depth only, drawn just before a faded character's own surfaces (#40): only its nearest surface
 * then blends, so overlapping layers (shoes over socks, a shirt over skin) do not stack into a
 * solid patch, and a ghost does not show its own insides. It draws with the see-through pass,
 * after everything solid, so it hides nothing that should show through the body. One shared
 * material, one program.
 */
const DEPTH_ONLY = new MeshBasicMaterial({ colorWrite: false, transparent: true });
/** Before the character's surfaces (0) and after ground decals (-2) in the see-through pass. */
export const DEPTH_TWIN_ORDER = -1;
/**
 * A fallen body's twins instead (#397 blind review 1): solid, so they draw in the solid pass after
 * the ground (0) and before what lies on it (`CONTACT_SHADOW_ORDER`, the downed and gather rings),
 * which then never show where the faded body covers them.
 */
const DEPTH_ONLY_ON_GROUND = new MeshBasicMaterial({ colorWrite: false });
export const GROUND_DEPTH_TWIN_ORDER = 1;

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
/**
 * A gait frame counts as planted (`CharacterView.planted`) only with its leading cycle at this
 * weight or more, and while a foot is within this share of its stance: through heel strike and
 * the flat foot, before the heel lifts and the toe peels away (#253).
 */
const PLANTED_WEIGHT = 0.9;
const PLANTED_STANCE = 0.75;

/** A rig's combat clips (#40), resolved like its locomotion clips; undefined if it has none. */
export function resolveCombatClips(
  rig: CharacterRig,
  source: Object3D,
  animations: readonly AnimationClip[],
): Record<CombatClip, AnimationClip> | undefined {
  if (!rig.combatClips) return undefined;
  const byName = new Map(animations.map((a) => [a.name, a]));
  const out = {} as Record<CombatClip, AnimationClip>;
  const seen = new Set<AnimationClip>();
  for (const clip of COMBAT_CLIPS) {
    const src = rig.combatClips[clip];
    const base = byName.get(src.clip);
    if (!base) throw new Error(`Rig ${rig.asset} has no clip "${src.clip}" for ${clip}`);
    let resolved = src.pose ? deriveClip(base, `${src.clip}+${clip}`, src.pose, source) : base;
    // Each combat clip gets its own action, and never shares a locomotion clip's.
    if (seen.has(resolved) || !src.pose) resolved = resolved.clone();
    if (src.upperBody) resolved = withoutBones(resolved, rig.lowerBody ?? []);
    seen.add(resolved);
    out[clip] = resolved;
  }
  return out;
}

/**
 * `clip` without the tracks of `bones`, so a layer over locomotion leaves them to it (#231). A
 * track's name is the bone's name as loaded (sanitized: `Foot.L` is `FootL`), then a dot and the
 * property.
 */
export function withoutBones(clip: AnimationClip, bones: readonly string[]): AnimationClip {
  const drop = new Set(bones.map((b) => PropertyBinding.sanitizeNodeName(b)));
  clip.tracks = clip.tracks.filter((t) => !drop.has(t.name.slice(0, t.name.lastIndexOf('.'))));
  return clip;
}

/**
 * Most an upper-body combat clip's weight is scaled up to. The mixer averages the weights on a
 * bone, so with locomotion at full weight, a weight of w / (1 − w) gives the clip a share of w;
 * this caps it at a 98% share.
 */
const UPPER_BODY_WEIGHT_MAX = 49;

/** Scale a severed bone collapses to (not 0: a singular matrix breaks skinning normals). */
const SEVERED_SCALE = 1e-4;
/** Where its root stands, for its shade (scratch). */
const footing = new Vector3();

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
  /** Per state: where its cycle starts over a pose that is not a gait (`ClipSource.enterAt`). */
  private readonly enterAt: ClipSource['enterAt'][] = [];
  /** Per state: 1 when it stands with both feet down (`ClipSource.plantFeet`). */
  private readonly plants = new Float64Array(STATE_COUNT);
  /** Ground speed each clip was authored for (0: plays at its own rate; see `playbackRate`). */
  private readonly authoredSpeed = new Float64Array(STATE_COUNT);
  /** Per state: the stance share of its authored gait cycle (`GaitSpec.duty`; 0: no cycle). */
  private readonly stanceDuty = new Float64Array(STATE_COUNT);
  private readonly rig: CharacterRig;
  private readonly tuning: LocomotionTuning;
  private readonly model: Object3D;
  private wasAirborne = false;
  /** The movement mode this view was last drawn with (null before the first frame). */
  private drawnMode: LocomotionInput['mode'] | null = null;
  /** Whether the pose drawn last frame has a foot planted by its gait cycle (`planted`). */
  private footPlanted = true;
  /** How much longer this body's strides are than the rig's (its appearance scale). */
  private strideScale = 1;
  /** Combat layer (#40), indexed like `COMBAT_CLIPS`; empty for a rig without combat clips. */
  private readonly combatActions: AnimationAction[] = [];
  /** Per combat clip: it leaves the feet, so the body, not the soles, meets the ground. */
  private readonly bodyContact: boolean[] = [];
  /** The combat clip playing or fading out (index), or -1. */
  private combatIndex = -1;
  /** Per combat clip: over the upper body only, so locomotion keeps the legs (#231). */
  private readonly upperBodyClip: boolean[] = [];
  /** Per combat clip: an attack, whose length `ATTACK_STARTED` gives. */
  private readonly attackClip: boolean[] = [];
  /** An attack length that arrived before its attack started (ms; 0 for none). */
  private pendingLengthMs = 0;
  /** The clip the current action asked for (index), or -1. */
  private wantedIndex = -1;
  private combatWeight = 0;
  private readonly flinchIndex = COMBAT_CLIPS.indexOf('flinch');
  private flinchTime = Number.POSITIVE_INFINITY;
  /** Seconds of hit-stop left: the pose holds still. */
  private frozen = 0;
  /** Bones severed (#40): held collapsed after every mixer update. */
  private readonly severed: Bone[] = [];
  private opacityNow = 1;
  private outlineNow: Color | null = null;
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
  /** The terrain height under a point; null treats the ground as flat at the root's height. */
  groundAt: GroundAt = null;

  constructor(
    rig: CharacterRig,
    source: Object3D,
    clips: Record<LocomotionState, AnimationClip>,
    tuning: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
    combatClips?: Record<CombatClip, AnimationClip>,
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
    // Before anything draws it: a layer that poses the body as it is drawn (the look trial's) would
    // else be saved as having done so at the first update, and put back like that ever after (#326).
    this.animated = new Float64Array(this.bones.length * 7);
    this.saveAnimatedPose();
    this.drawAfterGround(true);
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
      this.enterAt[i] = src.enterAt;
      this.plants[i] = src.plantFeet ? 1 : 0;
      this.authoredSpeed[i] = authoredSpeed(state, tuning) ?? 0;
      this.stanceDuty[i] = src.pose ? 0 : (rig.gaits?.find((g) => g.name === src.clip)?.duty ?? 0);
    }
    this.contact = rig.feet ? GroundContact.create(source, model, rig.feet) : null;
    this.clearance = rig.armClearance ? ArmClearance.create(source, model, rig.armClearance) : null;
    this.weights[LOCOMOTION_STATES.indexOf('idle')] = 1;
    this.actions.idle.setEffectiveWeight(1);
    if (combatClips) {
      for (const clip of COMBAT_CLIPS) {
        const action = this.mixer.clipAction(combatClips[clip]);
        if (rig.combatClips?.[clip].once) {
          action.setLoop(LoopOnce, 1);
          action.clampWhenFinished = true;
        } else {
          action.setLoop(LoopRepeat, Infinity);
        }
        action.enabled = false;
        action.setEffectiveWeight(0);
        action.play();
        this.combatActions.push(action);
        const source = rig.combatClips?.[clip].clip ?? '';
        this.bodyContact.push(rig.animations?.bodyContact?.includes(source) ?? false);
        this.attackClip.push(clip === 'attackLight' || clip === 'attackHeavy');
        this.upperBodyClip.push(rig.combatClips?.[clip].upperBody === true);
      }
    }
  }

  /**
   * The current attack lasts `ms` (wind-up, active and recovery, from `ATTACK_STARTED`): fit its
   * clip to that length. The event can arrive before the snapshot (or prediction) starts the
   * attack, so a length with no attack playing is kept for the next one.
   */
  setActionLength(ms: number): void {
    const i = this.wantedIndex;
    if (i < 0 || !this.attackClip[i]) {
      this.pendingLengthMs = ms;
      return;
    }
    const action = this.combatActions[i]!;
    action.setEffectiveTimeScale(fitRate(action.getClip().duration, ms));
  }

  /** A blow landed without a stagger: a short flinch over whatever is playing. */
  flinch(): void {
    if (this.flinchIndex < 0 || !this.combatActions.length) return;
    this.flinchTime = 0;
    const action = this.combatActions[this.flinchIndex]!;
    action.reset();
    action.enabled = true;
  }

  /** Hold the pose still for `ms` (hit-stop). */
  hitStop(ms: number): void {
    this.frozen = Math.max(this.frozen, ms / 1000);
  }

  /**
   * Collapse a bone and everything skinned below it (a severed part, #40). Returns the bone's
   * world position (into `out`), or null when the rig has no such bone.
   */
  sever(boneName: string, out: Vector3): Vector3 | null {
    const name = PropertyBinding.sanitizeNodeName(boneName);
    const bone = this.model.getObjectByName(name) ?? this.model.getObjectByName(boneName);
    if (!bone || !(bone as Bone).isBone) return null;
    if (!this.severed.includes(bone as Bone)) this.severed.push(bone as Bone);
    this.model.updateMatrixWorld(true);
    return bone.getWorldPosition(out);
  }

  /** Restore every severed bone (the fighter got up again: a revive or a respawn). */
  unsever(): void {
    for (const bone of this.severed) bone.scale.setScalar(1);
    this.severed.length = 0;
  }

  /** The skinned model (combat presentation cuts severed pieces from it). */
  get body(): Object3D {
    return this.model;
  }

  /** Whether a bone has been severed. */
  isSevered(boneName: string): boolean {
    const name = PropertyBinding.sanitizeNodeName(boneName);
    return this.severed.some((b) => b.name === name || b.name === boneName);
  }

  /**
   * Where its chest is, or, for a body struck down whose fall is worked out only as it is drawn
   * (#326), was last drawn: its bones still have the clip's fall now, which may go another way.
   */
  liesAt(out: Vector3, chest: string): Vector3 | null {
    let own: Vector3 | null = null;
    this.model.traverse((o) => {
      own ??= (o as Partial<PosesBody>).lies ?? null;
    });
    return own ? out.copy(own) : this.boneWorldPosition(chest, out);
  }

  /** A bone's world position now (for wounds and where blood comes from), or null. */
  boneWorldPosition(boneName: string, out: Vector3): Vector3 | null {
    const name = PropertyBinding.sanitizeNodeName(boneName);
    const bone = this.model.getObjectByName(name) ?? this.model.getObjectByName(boneName);
    return bone ? bone.getWorldPosition(out) : null;
  }

  /**
   * Fade the whole character (a non-graphic downed or death treatment, #40). Below 1 its
   * materials draw transparent; the game's shader warm-up compiles that variant up front.
   */
  setOpacity(opacity: number): void {
    const o = Math.max(0, Math.min(1, opacity));
    if (o === this.opacityNow) return;
    const crossed = o < 1 !== this.opacityNow < 1;
    this.opacityNow = o;
    this.model.visible = o > 0.001;
    this.model.userData.opacity = o; // for the shades of its own under its feet
    if (crossed) {
      this.showDepthTwins(o < 1);
      this.drawAfterGround(o >= 1);
    }
    this.model.traverse((node) => {
      if (!(node instanceof Mesh) || node.userData.fchDepthTwin === true) return;
      const list = node.material as Material | Material[];
      for (const m of Array.isArray(list) ? list : [list]) {
        // The material's own look, kept the first time it fades (hair cards can be see-through).
        if (m.userData.fchOpacity === undefined) {
          m.userData.fchOpacity = m.opacity;
          m.userData.fchTransparent = m.transparent;
          m.userData.fchAlphaTest = m.alphaTest;
        }
        if (crossed) {
          m.transparent = o < 1 || m.userData.fchTransparent === true;
          // The ghost's rim keeps the faded silhouette readable (#251).
          setGhost(m, o < 1);
          m.needsUpdate = true;
        }
        // Cut-out cards (hair shells) stack several layers deep, so they fade faster, and their
        // cut moves with the fade so the strands keep their shape (the cut stays non-zero, so the
        // program does not change).
        const cut = (m.userData.fchAlphaTest as number | undefined) ?? 0;
        if (cut > 0) m.alphaTest = cut * Math.max(o * o, 0.01);
        m.opacity = (cut > 0 ? o * o : o) * ((m.userData.fchOpacity as number | undefined) ?? 1);
      }
    });
  }

  /**
   * Draw a thin line round the body in `color` (a scene colour), or stop with null (#296 round 12
   * reviews: a downed teammate whose ground ring would be mostly hidden). An inverted hull
   * (`outline-hull.ts`), about 2 px at 1x, with nothing over the body inside the line.
   */
  setOutline(color: Color | null): void {
    if (color === this.outlineNow || (color && this.outlineNow?.equals(color))) return;
    this.outlineNow = color;
    if (color && !this.hulls) {
      const material = hullMaterial(color);
      const sources: SkinnedMesh[] = [];
      this.model.traverse((node) => {
        if (node.userData.fchDepthTwin === true) return;
        if (hullSource(node as SkinnedMesh)) sources.push(node as SkinnedMesh);
      });
      this.hulls = {
        material,
        meshes: sources.map((mesh) => {
          const hull = makeHull(mesh, material);
          mesh.parent?.add(hull);
          return hull;
        }),
      };
    }
    if (!this.hulls) return;
    if (color) this.hulls.material.color.copy(color);
    for (const hull of this.hulls.meshes) hull.visible = color !== null;
  }

  /** The outline's hulls and their material, made the first time an outline is drawn. */
  private hulls: { material: MeshBasicMaterial; meshes: SkinnedMesh[] } | null = null;

  /**
   * Draw the solid parts after the ground and its contact shadows (#262). See-through ones, and all
   * of them while the body fades, keep their place among the other see-through things.
   */
  private drawAfterGround(solid: boolean): void {
    this.model.traverse((node) => {
      if (!(node instanceof Mesh) || node.userData.fchDepthTwin === true) return;
      const list = node.material as Material | Material[];
      const clear = (m: Material) => (m.userData.fchTransparent ?? m.transparent) === true;
      const after = solid && !(Array.isArray(list) ? list : [list]).some(clear);
      node.renderOrder = after ? CHARACTER_ORDER : 0;
    });
  }

  get opacity(): number {
    return this.opacityNow;
  }

  /**
   * Depth-only twins of the opaque parts, by part, made the first time the character fades. Every
   * part has one, shown or not, so a part an appearance shows later (another hair style) is never
   * drawn without one (#397 gate).
   */
  private depthTwins: Map<Mesh, Mesh> | null = null;

  /** Whether the twins are drawn: while the character fades. */
  private twinsOn = false;

  /** Whether the twins hide what lies on the ground under the body (a fallen body, #397). */
  private groundDepth = false;

  /**
   * A body lying on the ground, faded: its depth twins are drawn before the rings and shadows on
   * the ground, so those never shine through it (#397 blind review 1). Standing bodies faded for
   * the camera keep their see-through-pass twins, so what is behind them still shows.
   */
  setGroundDepth(on: boolean): void {
    if (on === this.groundDepth) return;
    this.groundDepth = on;
    for (const twin of this.depthTwins?.values() ?? []) this.styleTwin(twin);
  }

  private styleTwin(twin: Mesh): void {
    twin.material = this.groundDepth ? DEPTH_ONLY_ON_GROUND : DEPTH_ONLY;
    twin.renderOrder = this.groundDepth ? GROUND_DEPTH_TWIN_ORDER : DEPTH_TWIN_ORDER;
  }

  private showDepthTwins(on: boolean): void {
    this.twinsOn = on;
    if (on || this.depthTwins) this.syncDepthTwins();
  }

  /**
   * Give each opaque part a twin (the skinned body and the rigid parts riding its bones: the hair
   * on the head mount showed the ring through a faded head, #397 gate on 1f5dc754), and draw each
   * twin while the character fades and its part is shown. See-through layers (brows, stubble) never
   * hide what is under them; a material is judged by its own look, not by the fade.
   */
  private syncDepthTwins(): void {
    const twins = (this.depthTwins ??= new Map());
    const missing: Mesh[] = [];
    this.model.traverse((node) => {
      const mesh = node as Mesh;
      if (!mesh.isMesh || node.userData.fchDepthTwin === true || twins.has(mesh)) return;
      const list = mesh.material as Material | Material[];
      const clear = (m: Material) =>
        ((m.userData.fchTransparent as boolean | undefined) ?? m.transparent) === true;
      if ((Array.isArray(list) ? list : [list]).some(clear)) return;
      missing.push(mesh);
    });
    for (const mesh of missing) twins.set(mesh, this.makeDepthTwin(mesh));
    for (const [part, twin] of twins) twin.visible = this.twinsOn && part.visible;
  }

  private makeDepthTwin(mesh: Mesh): Mesh {
    let twin: Mesh;
    if ((mesh as SkinnedMesh).isSkinnedMesh) {
      const skinned = mesh as SkinnedMesh;
      const s = new SkinnedMesh(skinned.geometry, DEPTH_ONLY);
      s.bindMode = skinned.bindMode;
      s.bind(skinned.skeleton, skinned.bindMatrix);
      twin = s;
    } else twin = new Mesh(mesh.geometry, DEPTH_ONLY);
    twin.userData.fchDepthTwin = true;
    twin.name = `${mesh.name}_depth`;
    twin.position.copy(mesh.position);
    twin.quaternion.copy(mesh.quaternion);
    twin.scale.copy(mesh.scale);
    twin.frustumCulled = mesh.frustumCulled;
    twin.castShadow = false;
    twin.receiveShadow = false;
    this.styleTwin(twin);
    mesh.parent?.add(twin);
    return twin;
  }

  /** Show a player's appearance (colours, face, modular parts, height and build). */
  setAppearance(appearance: Appearance): void {
    const s = applyAppearance(this.model, appearance, this.rig.appearance);
    // Another style shown: its part gets a twin, and a hidden one's twin hides nothing.
    if (this.depthTwins) this.syncDepthTwins();
    this.model.scale.set(this.rig.scale * s.x, this.rig.scale * s.y, this.rig.scale * s.z);
    // A taller body takes longer strides: its gaits play slower for the same speed (#231).
    this.strideScale = s.z;
  }

  /** The combat clip playing and its weight (for debugging and tests). */
  get combatLayer(): { clip: CombatClip | null; weight: number; time: number } {
    const i = this.combatIndex;
    return {
      clip: i >= 0 ? COMBAT_CLIPS[i]! : null,
      weight: this.combatWeight,
      time: i >= 0 ? this.combatActions[i]!.time : 0,
    };
  }

  /** Current blended weights (for debugging and tests). */
  get currentWeights(): Readonly<LocomotionWeights> {
    return weightsRecord(this.weights);
  }

  update(input: LocomotionInput, dt: number): void {
    // Hit-stop: the pose holds; weights and clips resume where they were.
    if (this.frozen > 0) {
      this.frozen -= dt;
      dt = 0;
    }
    const layer = this.updateCombatLayer(input, dt);
    const airborne = input.mode === 'AIRBORNE';
    this.drawnMode = input.mode;
    if (airborne && !this.wasAirborne) this.actions.jump.reset().play();
    this.wasAirborne = airborne;
    blendWeightsInto(
      this.weights,
      targetWeightsInto(input, this.tuning, this.target, this.directional),
      blendRateFor(input, this.weights, this.tuning),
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
      const weight = this.weights[i]! * layer;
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
          const own = this.authoredSpeed[lead]! > 0 ? undefined : this.enterAt[i];
          const enter = typeof own === 'object' ? own[LOCOMOTION_STATES[lead]!] : own;
          action.time = (enter ?? from.time / from.getClip().duration) * action.getClip().duration;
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
    this.restoreAnimatedPose();
    this.mixer.update(dt);
    this.footPlanted = this.plantedNow(gait);
    this.saveAnimatedPose();
    this.clearance?.update();
    let authored = 0;
    for (let i = 0; i < STATE_COUNT; i++) if (this.authoredGait[i]) authored += this.weights[i]!;
    // A roll or a fall is fitted to the ground already (`body-ground.ts`): the soles stand aside.
    const onBody =
      this.combatIndex >= 0 &&
      this.bodyContact[this.combatIndex] === true &&
      this.combatWeight > 0.5;
    this.contact?.update(this.model, !airborne && !onBody, this.groundAt, dt, authored);
    if (!airborne) {
      let planted = 0;
      for (let i = 0; i < STATE_COUNT; i++) planted += this.plants[i]! * this.weights[i]!;
      this.contact?.plantFeet(this.groundAt, planted * layer);
    }
    for (let i = 0; i < this.severed.length; i++) this.severed[i]!.scale.setScalar(SEVERED_SCALE);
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
    this.contact.footprint(this.model, this.groundAt, out);
    const {
      stance = 0,
      tread = 0,
      low = 0,
      feetX,
      feetZ,
    } = this.model.userData as Partial<
      Record<'stance' | 'tread' | 'low' | 'feetX' | 'feetZ', number>
    >;
    // (Feet drawn elsewhere than this pose has them: the shade goes there.)
    if (feetX !== undefined && feetZ !== undefined) {
      const [x, z] = [out.x, out.z];
      this.root.getWorldPosition(footing);
      out.x = footing.x + feetX;
      out.z = footing.z + feetZ;
      if (this.groundAt)
        out.ground += (this.groundAt(out.x, out.z) ?? 0) - (this.groundAt(x, z) ?? 0);
    }
    out.apart = stance;
    // In a sneak it keeps the size it says itself.
    out.radius += (tread - out.radius) * low;
    return out;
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

  /** The movement mode this view was last drawn with (for tests and the debug probe). */
  get mode(): LocomotionInput['mode'] | null {
    return this.drawnMode;
  }

  /**
   * Whether the pose drawn last frame has a foot planted by its own gait cycle (#253). A jog and
   * a run have a flight phase (ADR 0053): both feet off the ground mid-stride on purpose, the
   * lower sole up to 19 cm up, so a frame drawn then says nothing about whether the figure
   * stands on the ground. False only in such a frame, or while gaits blend; a pose without an
   * authored cycle (idle, a still crouch) is always planted. For tests and the debug probe.
   */
  get planted(): boolean {
    return this.footPlanted;
  }

  /** `planted` for the pose the mixer has just posed, led by the gait at index `gait`. */
  private plantedNow(gait: number): boolean {
    if (gait < 0) return true;
    const duty = this.stanceDuty[gait]!;
    if (duty === 0) return true;
    // Mid-blend, a cycle with a longer flight still pulls the feet up.
    if (this.weights[gait]! < PLANTED_WEIGHT) return false;
    const action = this.actionList[gait]!;
    const duration = action.getClip().duration;
    if (!(duration > 0)) return true;
    // Each cycle starts at the left heel strike; the right foot's stance starts half a cycle on.
    // A foot counts from its strike until most of its stance is done: the heel lifts and the toe
    // peels away after that.
    const phase = (((action.time % duration) + duration) % duration) / duration;
    const left = phase;
    const right = phase >= 0.5 ? phase - 0.5 : phase + 0.5;
    const planted = duty * PLANTED_STANCE;
    return left < planted || right < planted;
  }

  /**
   * Drive the combat layer from this frame's action; returns the share of the pose left to
   * locomotion (1 when no combat clip plays).
   */
  private updateCombatLayer(input: LocomotionInput, dt: number): number {
    if (this.combatActions.length === 0) return 1;
    const clip = combatClipFor(input.action ?? 'NONE');
    const wanted = clip === null ? -1 : COMBAT_CLIPS.indexOf(clip);
    if (wanted !== this.wantedIndex) {
      this.wantedIndex = wanted;
      if (wanted >= 0) {
        if (this.combatIndex >= 0 && this.combatIndex !== wanted) {
          const old = this.combatActions[this.combatIndex]!;
          old.setEffectiveWeight(0);
          old.enabled = false;
        }
        const action = this.combatActions[wanted]!;
        action.reset();
        action.setEffectiveTimeScale(1);
        if (this.attackClip[wanted] && this.pendingLengthMs > 0) {
          action.setEffectiveTimeScale(fitRate(action.getClip().duration, this.pendingLengthMs));
        }
        this.pendingLengthMs = 0;
        action.enabled = true;
        this.combatIndex = wanted;
      }
    }
    this.combatWeight = blendCombatWeight(this.combatWeight, wanted >= 0, dt);
    // An upper-body clip (a block) leaves locomotion at full weight, so the legs keep stepping;
    // its own weight is scaled so the mixer's average gives it `combatWeight` of the torso.
    const upper = this.combatIndex >= 0 && this.upperBodyClip[this.combatIndex] === true;
    if (this.combatIndex >= 0) {
      const action = this.combatActions[this.combatIndex]!;
      const w = this.combatWeight;
      const weight = upper ? Math.min(UPPER_BODY_WEIGHT_MAX, w / Math.max(1e-6, 1 - w)) : w;
      if (w === 0 && wanted < 0) {
        action.setEffectiveWeight(0);
        action.enabled = false;
        this.combatIndex = -1;
      } else if (action.getEffectiveWeight() !== weight) {
        action.setEffectiveWeight(weight);
      }
    }
    // A flinch shows only over locomotion, not over another combat clip.
    let flinch = 0;
    if (this.flinchTime < FLINCH_SECONDS) {
      this.flinchTime += dt;
      flinch = this.combatIndex < 0 ? flinchWeight(this.flinchTime) : 0;
      const action = this.combatActions[this.flinchIndex]!;
      if (this.flinchTime >= FLINCH_SECONDS) {
        action.setEffectiveWeight(0);
        action.enabled = false;
      } else {
        action.setEffectiveWeight(flinch);
      }
    }
    return Math.max(0, 1 - (upper ? 0 : this.combatWeight) - flinch);
  }

  dispose(): void {
    // The outline's hull material is never disposed: disposing the last one releases the shared
    // hull program, and the next downed teammate's outline would compile it mid-fight (the
    // warm-up's stand-ins are disposed straight after compiling it).
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
    this.root.removeFromParent();
  }
}
