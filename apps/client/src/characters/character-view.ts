import type { PosesBody } from './flashlight-hold';
import { Vector3 } from 'three';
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
  COMBAT_CLIPS,
  type CombatClip,
  combatClipFor,
  fitRate,
  flinchWeight,
  FLINCH_SECONDS,
} from './combat-pose';
import { Inertializer } from './inertia';
import { QUATERNIUS_GAIT_BONES } from './gait';
import { DodgeStep, type DodgeTravel } from './dodge-step';
import { BodyPace } from './body-pace';
import { HeadPace } from './head-pace';
import { crumplesFrom, goesBackFrom } from './fall-clip';
import { FallsClear } from './falls-clear';
import { hinge } from './elbow';
import { Lies } from './lies';
import { BodyRests, laysItself } from './body-rests';
import { StickPace } from './stick-pace';
import { ArmsThrown } from './arms-thrown';
import { HitJolt } from './hit-jolt';
import { LegRig } from './leg-rig';
import { LungeFeet } from './lunge-feet';
import { OnGuard } from './on-guard';
import { SteadyWeapon } from './steady-weapon';
import { type NearBody, WeaponTuck } from './weapon-tuck';
import { FeetDown } from './feet-down';
import { HitStep } from './hit-step';
import type { SwingClip } from './swing';
import { GuardShock } from './guard-shock';
import { onGuardClip } from './guard-pose';
import { type GripFrame, gripFrame } from './grip';
import { BlowBody, type BlowClock } from './blow-body';
import { JOIN, type SwingAim, type SwingDrive, SwingLayer, type SwingTarget } from './swing-layer';
import { applyAppearance } from './appearance';
import { BodySphere } from './body-sphere';
import { IN_THE_WAY, setGhost } from './ghost-rim';
import { Opening } from './opening';
import { hullMaterial, hullSource, makeHull } from './outline-hull';
import { Sway } from './sway';
import { StandsOff } from './stands-off';
import { TurnCap } from './turn-cap';
import type { CharacterRig, ClipSource, OptionalLocomotionState } from './rigs';
import { findSoles, GroundContact, type GroundAt } from './ground-contact';
import { ArmClearance } from './arm-clearance';
import { roomAhead } from './room-ahead';
import { FootPlant } from './foot-plant';
import { BodySkin } from './body-skin';
import { type Arm, ArmStop, type Leg, type Trunk } from './arm-stop';
import { ClawRaise } from './claw-raise';
import { ClawReach } from './claw-reach';
import { CutThrough } from './cut-through';
import { StickReach } from './stick-reach';
import { StickStop } from './stick-stop';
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
    if (src.guard) resolved = onGuardClip(source, resolved, rig.facing);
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

/** No second hit-stop within this long of the first one's start (s). */
const PAUSE_AGAIN = 0.16;
/**
 * How fast a struck body gives way during a hit pause (of its normal speed). (At 0.4 one who swung in the
 * very picture of the blow was on the way round before anyone saw them give; from 0.6 the body leaves the
 * hand that struck it.)
 */
const PAUSED_JOLT = 0.5;
/** ... and struck by a fist, which is off them already. */
const PAUSED_BY_A_FIST = 0.85;
/** Going over backwards, a body keeps this much of the last blow's own bend. */
const JOLT_IN_A_FALL = 0.35;
/** ... and of one that lands as it already goes. */
const FELLED_JOLT = 0.6;
/** Struck in a blow of its own, a body gives way by this much of what it would. */
const STRIKING_GIVES = 0.7;
/** ... and by more while it only draws back for it, its weight on the way back anyway: the phase until then. */
const WINDING_GIVES = 1.15;
const WINDS_UP = 0.35;
/** A blow that does not stagger throws the arms by this much of what one does that does. */
const THROWN = 0.6;
/** What a weapon gives a body that it only goes by, of the strength of a blow. */
const BRUSHED = 0.5;
/** A body struck on its way into a claw gives the rest of it within so long (s), or not at all. */
const OWED_FOR = 0.4;
/** ... by this much of it: the hips have gone already. */
const OWES = 0.8;
/** ... and in the middle of a blow of its own that meets nobody, at this share. */
const FLAILING_JOLT = 0.5;
/** From a stand the legs join a swing this many times faster than the rest: a foot must lift before it travels. */
const LEGS_FIRST = 1.9;
/** A swing begun out of a run this fast (m/s) has a foot still far out in front; the run counts on, fading by this (m/s²). */
const RUNS_IN = 2;
const STOPS = 20;

/** What gives way to a blow, from the waist up (`HitJolt`). */
/** From this speed on the legs walk under a blow or a guard (m/s); a body is taken over in so long (s). */
const WALKS = 0.25;
const dueAt = new Vector3();
const way = new Vector3();
/** Out of a blow's reach, somebody within this still counts as whom it was meant for (m). */
const AHEAD_WITHIN = 2.6;
const TAKES_OVER = 0.12;
/** With no more than this until the next one lands (s) it is drawn back, whoever is still to be reached. */
const DRAWS_BACK_IN = 0.15;
/** ... or as long as there is until it lands, up to this. */
const TAKES_OVER_MOST = 0.2;
/** The arm with the flashlight strikes nobody: it has so long to come up with the blow (s). */
const LIGHT_ARM = 0.2;
/** A fist that has met nobody yet stays out until this phase of its blow. */
const STAYS_OUT = 1.7;
const JOLT_BONES = ['Abdomen', 'Torso', 'Chest', 'Neck', 'Head'] as const;

/** What the legs play under a dodge's own steps. */
const STILL: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };

const weaponAxis = new Vector3();
const rightward = new Vector3();
const chest = new Vector3();
const UPWARD = new Vector3(0, -1, 0);
const footing = new Vector3();

/** A body whose own blow lands within this long is not held by one it takes (s). */
const DUE = 0.35;
/** Back to standing or walking, a pose that is far off takes up to this long (s): nothing waits. */
const NO_HURRY = 0.45;
/** Struck down bent double it gives way: its fall at this pace, and into it over so long (s). */
const GIVES_WAY = { rate: 0.65, join: 0.34 };
/** From this phase on a drawn weapon is on its way to its target, whatever way round it comes. */
const COMES_DOWN = 0.8;
/** Fully drawn back, and the blow has gone through (phases of a swing). */
const DRAWN_BACK = 0.45;
/** Between these phases of its blow one who claws turns into it; then back towards where it faced. */
const STRIKES_OUT = 0.45;
const LANDS = 1.02;
/** From this phase of its blow one who claws stands up out of it again. */
const STANDS_UP = 2.05;
const GONE_THROUGH = 2.05;
/** Until this phase a strike still has its weight going forward. */
const THROUGH = 2;
/** Out of there into a new chain it takes this long (s): the body has come furthest forward. */
const JOIN_THROUGH = 0.2;
/** Fully drawn back (a phase of a swing). */
const LOADED = 0.45;
/** How far a creature's claws reach past the fist (m). */
const CLAWS = 0.12;
/**
 * ... and how much further off one of a person's size stands to strike (m): its arm goes straight for that,
 * and the two are not one body. Knee-high it claws at a leg, and a giant's blow ends as far as it reaches.
 */
const ARMS_LENGTH = 0.09;
/** This much taller or shorter than a person (a share), and nothing of that is left. */
const OTHER_SIZE = 0.2;

/** One rendered character: a skinned clone of the rig with its own mixer. */
const STRAFE_LEFT = LOCOMOTION_STATES.indexOf('strafeLeft');
const STRAFE_RIGHT = LOCOMOTION_STATES.indexOf('strafeRight');
const BACKPEDAL = LOCOMOTION_STATES.indexOf('backpedal');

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
  /** How far each looping gait's whole cycle carries the body (m, at the rig's own size). */
  private readonly strides = new Float64Array(STATE_COUNT);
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
  /** The attack in progress was drawn as a swing of its own, to its end. */
  private swung = false;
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
  /** Authored swings (#310); null for a rig without them. */
  private readonly swings: SwingLayer | null = null;
  private weaponLength = 0;
  /** Strikes with a stick from the feet up (#310), instead of the swings' own poses. */
  private readonly blows: BlowBody | null = null;
  static fromTheFeet = true;
  private readonly weaponGrip: GripFrame | null;
  private readonly weaponHand: Object3D | undefined;
  private readonly aimed: SwingTarget = { distance: 0, bearing: 0, after: 0 };
  /** Joins any two animations without a jump (#310). */
  private readonly joins: Inertializer;
  private readonly jolt: HitJolt | null;
  private readonly thrown: ArmsThrown | null;
  /** How fast it lately went over the ground (m/s), and whether its swing began out of a run. */
  private lastPace = 0;
  private ranIn = false;
  private readonly pace: BodyPace | null;
  private readonly headPace: HeadPace | null;
  /** After a blow: no foot slides, it steps. */
  private readonly plant: FootPlant | null;
  private readonly dodge: DodgeStep | null;
  private readonly tuck: WeaponTuck | null;
  private readonly steady: SteadyWeapon | null;
  /** Who a held weapon could be standing in; null: nobody is asked about. */
  bodiesNear: (() => readonly NearBody[]) | null = null;
  private due: Trunk | null = null;
  private readonly stickReach: StickReach | null;
  private readonly cutThrough: CutThrough | null;
  private readonly stickPace: StickPace | null;
  /** Its feet as a blow steps in from a stand. */
  private readonly lunge: LungeFeet | null;
  /** Its legs' part in a hit; null for a rig without the bones. */
  private readonly step: HitStep | null;
  private readonly guard: OnGuard | null;
  private readonly shock: GuardShock | null;
  /** A blow is about to be shown: its stagger waits this long for it (s). */
  private awaiting = 0;
  private readonly flinchIndex = COMBAT_CLIPS.indexOf('flinch');
  private flinchTime = Number.POSITIVE_INFINITY;
  /** Seconds of hit-stop left: the pose holds still. */
  private frozen = 0;
  /** Seconds since the last hit-stop began. */
  private sincePause = Number.POSITIVE_INFINITY;
  /** Bones severed (#40): held collapsed after every mixer update. */
  private readonly severed: Bone[] = [];
  /** What the fades ask for: a treatment's, and the view's. */
  private treated = 1;
  inTheWay = 1;
  /** Where it lets the player show through, and how far it does (0..1). */
  readonly opening = new Opening();
  private opens = false;
  private readonly sphere: BodySphere | null;
  private opacityNow = 1;
  private outlineNow: Color | null = null;
  /** Keeps the soles on the ground (null for a rig without feet). */
  private readonly contact: GroundContact | null;
  /** Keeps the arms out of the body (null for a rig without the bones). */
  private readonly clearance: ArmClearance | null;
  private readonly armStop: ArmStop | null;
  private readonly strikingArm: Arm | null;
  /** Brings its claws onto the skin they hurt; null: it strikes with a weapon, or its fists. */
  private clawReach: ClawReach | null = null;
  private clawRaise: ClawRaise | null = null;
  private standsOff: StandsOff | null = null;
  private turnCap: TurnCap | null = null;
  private readonly turns: LegRig | null;
  private feetDown: FeetDown | null = null;
  private readonly stickStop: StickStop | null;
  /** Hips to head, for the arms of others to stop at. */
  readonly trunk: Trunk | null;
  /** It sways while it waits (`swayAs`). */
  private sway: Sway | null = null;
  /** Struck down, it lands clear of who stands there (`fallsClear`). */
  private clear: FallsClear | null = null;
  /** Struck down, it is the legs, the trunk and the head that come to lie on the ground. */
  private readonly rests: BodyRests | null;
  /** Struck down, its shade lies under it. */
  private readonly lies: Lies | null;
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
  /**
   * The body has been through an update: its bones hold a pose that was drawn, not the one it
   * was built in (#440's blows set off from it). The pose itself is saved from the start (#326).
   */
  private posed = false;
  /** The terrain height under a point; null treats the ground as flat at the root's height. */
  groundAt: GroundAt = null;
  /** Where one looks at it from: on guard both its legs are to show. */
  seenFrom: Vector3 | null = null;

  constructor(
    rig: CharacterRig,
    source: Object3D,
    clips: Record<LocomotionState, AnimationClip>,
    tuning: LocomotionTuning = DEFAULT_LOCOMOTION_TUNING,
    combatClips?: Record<CombatClip, AnimationClip>,
    swings?: Readonly<Record<string, SwingClip>>,
  ) {
    this.rig = rig;
    this.tuning = tuning;
    const model = cloneSkinned(source);
    this.model = model;
    this.weaponGrip = gripFrame(model);
    this.weaponHand = model.getObjectByName(PropertyBinding.sanitizeNodeName('Hand.R'));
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
    this.sphere = BodySphere.of(model, source);
    this.joins = new Inertializer(
      this.bones,
      (b) => /^(Hips|UpperLeg|LowerLeg|Foot)/.test(b.name),
      (b) => /^(UpperArm|LowerArm)/.test(b.name),
      (b) => /^(Shoulder|UpperArm|LowerArm|Hand)\.?L$/.test(b.name),
    );
    const named = (name: string) =>
      this.bones.find((b) => b.name === name || b.name === PropertyBinding.sanitizeNodeName(name));
    if (swings) {
      const lower = (rig.lowerBody ?? []).map((n) => PropertyBinding.sanitizeNodeName(n));
      this.swings = new SwingLayer(named, swings, lower, {
        hips: 'Hips',
        waist: 'Abdomen',
        arm: PropertyBinding.sanitizeNodeName('UpperArm.R'),
      });
    }
    const spine = JOLT_BONES.map(named).filter((b): b is Object3D => b !== undefined);
    this.jolt = spine.length === JOLT_BONES.length ? new HitJolt(spine) : null;
    const hips = named(QUATERNIUS_GAIT_BONES.hips);
    const legs = QUATERNIUS_GAIT_BONES.legs.map((leg) => leg.map(named));
    this.step =
      hips && legs.every((leg) => leg.every(Boolean))
        ? new HitStep(new LegRig(hips, legs as unknown as LegRig['legs']), this.root, this.model)
        : null;
    this.guard = this.step
      ? new OnGuard(this.root, new LegRig(hips!, legs as unknown as LegRig['legs']))
      : null;
    this.lunge = this.step
      ? new LungeFeet(
          this.root,
          new LegRig(hips!, legs as unknown as LegRig['legs']),
          findSoles(
            source,
            QUATERNIUS_GAIT_BONES.legs.map((l) => l[2]),
          )?.points.map((p) => p[1]) ?? null,
        )
      : null;
    this.plant = this.step
      ? new FootPlant(new LegRig(hips!, legs as unknown as LegRig['legs']))
      : null;
    this.pace = this.step
      ? new BodyPace(this.root, new LegRig(hips!, legs as unknown as LegRig['legs']))
      : null;
    this.turns = this.step ? new LegRig(hips!, legs as unknown as LegRig['legs']) : null;
    const [waist, top] = [named('Abdomen'), named('Head')];
    this.headPace = this.step && waist && top ? new HeadPace(this.root, waist, top) : null;
    const forearm = named('LowerArm.R');
    this.tuck =
      forearm && this.weaponHand ? new WeaponTuck(this.root, forearm, this.weaponHand) : null;
    this.steady = this.weaponHand ? new SteadyWeapon(this.root, this.weaponHand) : null;
    const arms = ['UpperArm.L', 'UpperArm.R'].map(named);
    this.shock = arms[0] && arms[1] ? new GuardShock(arms[1], arms[0]) : null;
    const thrown = ['L', 'R'].map((s) =>
      [`UpperArm.${s}`, `LowerArm.${s}`, `Hand.${s}`].map(named),
    );
    this.thrown = thrown.every((arm) => arm.every(Boolean))
      ? new ArmsThrown(thrown as unknown as ConstructorParameters<typeof ArmsThrown>[0])
      : null;
    this.dodge =
      this.step && hips && spine.length === JOLT_BONES.length && arms.every(Boolean)
        ? new DodgeStep(
            this.root,
            new LegRig(hips, legs as unknown as LegRig['legs']),
            spine,
            arms as Object3D[],
          )
        : null;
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
      if (this.authoredSpeed[i]! > 0 && this.looping[i])
        this.strides[i] = (this.authoredSpeed[i]! * own.getClip().duration) / this.clipRates[i]!;
      this.stanceDuty[i] = src.pose ? 0 : (rig.gaits?.find((g) => g.name === src.clip)?.duty ?? 0);
    }
    this.contact = rig.feet ? GroundContact.create(source, model, rig.feet) : null;
    const strikers = ['.L', '.R'].map((s) =>
      ['UpperArm', 'LowerArm', 'Hand'].map((b) => named(b + s)),
    );
    this.armStop = strikers.every((a) => a.every(Boolean))
      ? new ArmStop(strikers as unknown as Arm[])
      : null;
    this.strikingArm = this.armStop ? (strikers[1] as unknown as Arm) : null;
    this.stickStop =
      this.strikingArm && this.weaponGrip
        ? new StickStop(this.strikingArm, (share, out) => this.weaponAt(share, out))
        : null;
    this.cutThrough =
      this.strikingArm && this.weaponGrip
        ? new CutThrough(this.root, this.strikingArm, (share, out) => this.weaponAt(share, out))
        : null;
    this.stickPace =
      this.strikingArm && this.weaponGrip
        ? new StickPace(this.root, this.strikingArm, (share, out) => this.weaponAt(share, out))
        : null;
    this.stickReach =
      this.strikingArm && this.weaponGrip
        ? new StickReach(this.strikingArm, (share, out) => this.weaponAt(share, out))
        : null;
    const head = named('Head');
    const limbs = ['.L', '.R'].map((s) =>
      ['UpperLeg', 'LowerLeg', 'Foot'].map((b) => named(b + s)),
    );
    this.trunk =
      hips && head
        ? {
            hips,
            head,
            skin: BodySkin.create(source, model),
            ...(limbs.every((l) => l.every(Boolean)) ? { legs: limbs as unknown as Leg[] } : {}),
          }
        : null;
    this.rests =
      this.trunk && [...strikers, ...legs].every((a) => a.every(Boolean)) && !laysItself(model)
        ? new BodyRests(model, this.trunk, strikers as unknown as Arm[], legs as unknown as Arm[])
        : null;
    this.lies = this.trunk && new Lies(this.trunk.hips, this.trunk.head);
    this.weights[LOCOMOTION_STATES.indexOf('idle')] = 1;
    this.actions.idle.setEffectiveWeight(1);
    if (
      swings &&
      this.step &&
      this.strikingArm &&
      this.weaponGrip &&
      spine.length === JOLT_BONES.length
    ) {
      this.mixer.update(0);
      // (What the clips have just written they do not write again while it stays the same: put back to
      // the pose it was built in, those bones would keep that one, and its blows start crooked.)
      this.saveAnimatedPose();
      const ends = findSoles(
        source,
        QUATERNIUS_GAIT_BONES.legs.map((l) => l[2]),
      );
      this.blows = new BlowBody(
        this.root,
        new LegRig(hips!, legs as unknown as LegRig['legs']),
        {
          hips: hips!,
          spine: spine.slice(0, 3),
          neck: spine[3]!,
          head: spine[4]!,
          right: this.strikingArm,
          left: strikers[0] as unknown as Arm,
        },
        this.weaponGrip,
        ends?.points.map((p, i) => [...p, ends.tips[i]!]),
      );
    }
    this.clearance = rig.armClearance ? ArmClearance.create(source, model, rig.armClearance) : null;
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

  /** From now on it lands clear of whoever it is struck down by. */
  fallsClear(): void {
    if (this.trunk) this.clear ??= new FallsClear(this.trunk);
  }

  /** From now on it sways from side to side while it stands and waits; `seed`: not in step with others. */
  swayAs(seed: number): void {
    const { trunk } = this;
    if (!trunk || this.sway) return;
    let back: Object3D | null = trunk.head;
    while (back?.parent && !back.parent.name.startsWith('Hips')) back = back.parent;
    if (back?.parent) this.sway = new Sway(this.root, back, trunk.head, seed);
  }

  /** A blow landed without a stagger: a short flinch over whatever is playing. */
  flinch(): void {
    // A body that steps and gives way needs no stock flinch: it tipped every hit the same way.
    if (this.step || this.flinchIndex < 0 || !this.combatActions.length) return;
    this.flinchTime = 0;
    const action = this.combatActions[this.flinchIndex]!;
    action.reset();
    action.enabled = true;
  }

  /**
   * This fighter's attack began on the authority (`ATTACK_STARTED`). True when it has a swing of
   * its own to draw; a local player's is driven by prediction instead (`LocomotionInput.swing`).
   */
  startSwing(drive: SwingDrive): boolean {
    if (!this.swings?.has(drive.motion)) return false;
    this.swings.announce(drive);
    return true;
  }

  /** The authority confirmed the local player's swing (`SwingLayer.confirm`). */
  confirmSwing(): void {
    this.swings?.confirm();
  }

  /** How the sim carries a dodge (`dodge-travel.ts`): with it, one is drawn as a spring step. */
  set dodgeTravel(travel: DodgeTravel | null) {
    if (this.dodge) this.dodge.travel = travel;
  }

  /** It draws a dodge with its own legs, not the rig's roll. */
  private get springs(): boolean {
    return this.dodge !== null && this.dodge.travel !== null;
  }

  /** Finds what this fighter's strikes are about to hit: swings are drawn to touch it. */
  set swingAim(aim: SwingAim | null) {
    if (!this.swings) return;
    this.swings.aim =
      aim &&
      ((strike, closing, keep) => {
        const target = aim(strike, closing, keep);
        if (!target) return null;
        // In the body's own size: a taller one reaches further, a creature's stand-in as far as it is
        // drawn.
        const own = this.rig.scale / this.model.scale.z / (this.root.parent?.scale.y ?? 1);
        this.aimed.metre = own;
        this.aimed.id = target.id;
        this.aimed.late = target.late ?? 0;
        this.aimed.onward = target.onward;
        this.aimed.runs = (target.runs ?? 0) * own;
        this.aimed.behind = target.behind === true;
        this.aimed.distance = target.distance * own;
        this.aimed.bearing = target.bearing;
        this.aimed.after = target.after;
        this.aimed.height = target.height === undefined ? undefined : target.height * own;
        this.aimed.radius = target.radius === undefined ? undefined : target.radius * own;
        return this.aimed;
      });
  }

  /** The held weapon reaches this far past the fist (m); 0: nothing is held. */
  setWeaponLength(metres: number): void {
    if (metres === this.weaponLength) return;
    this.weaponLength = metres;
    if (metres > 0) this.swings?.setWeapon(metres);
    if (this.blows && metres > 0) this.blows.stick = metres;
  }

  /** It strikes with its claws: they reach a little past the fist. */
  useClaws(): void {
    const size = this.root.getWorldScale(footing).y;
    if (this.step) this.step.size = Math.min(1, size);
    const other = Math.abs(size - 1) / OTHER_SIZE;
    this.swings?.setWeapon(CLAWS + ARMS_LENGTH * Math.max(0, 1 - other));
    if (this.swings) this.swings.drags = true;
    if (!this.strikingArm || !this.weaponGrip) return;
    this.clawReach ??= new ClawReach(this.root, this.strikingArm, this.weaponGrip.point);
    if (this.trunk) this.standsOff ??= new StandsOff(this.trunk);
    const left = this.root.getObjectByName('UpperArmL') ?? null;
    this.clawRaise ??= new ClawRaise(this.root, this.strikingArm, left);
    if (this.trunk && left)
      this.turnCap ??=
        this.turns && new TurnCap(this.root, this.turns, [left, this.strikingArm[0]]);
    if (this.turns) this.feetDown ??= new FeetDown(this.root, this.turns);
  }

  /** Where on a body its claws land, in the world, while such a blow does; else false. */
  clawAt(out: Vector3): boolean {
    if (!this.clawReach?.active) return false;
    out.copy(this.clawReach.at);
    return true;
  }

  /** The palm of the hand it strikes with, in the world (tests). */
  palmAt(out: Vector3): Vector3 {
    this.weaponHand!.updateWorldMatrix(true, false);
    return out.copy(this.weaponGrip!.point).applyMatrix4(this.weaponHand!.matrixWorld);
  }

  /** Its hips as last drawn, in the world; false without a skeleton. */
  hipsAt(out: Vector3): boolean {
    if (!this.trunk) return false;
    out.setFromMatrixPosition(this.trunk.hips.matrixWorld);
    return true;
  }

  /** The middle of its trunk as last drawn, in the world; false without one. */
  chestAt(out: Vector3): boolean {
    if (!this.trunk) return false;
    out.setFromMatrixPosition(this.trunk.hips.matrixWorld);
    out.lerp(chest.setFromMatrixPosition(this.trunk.head.matrixWorld), 0.5);
    return true;
  }

  /** Its head as last drawn, in the world; false without one. */
  headAt(out: Vector3): boolean {
    if (!this.trunk) return false;
    out.setFromMatrixPosition(this.trunk.head.matrixWorld);
    return true;
  }

  /** The held weapon, or the fist it strikes with, from the palm (0) to its end (1), in the world; false without one. */
  weaponAt(along: number, out: Vector3): boolean {
    const { weaponGrip: grip, weaponHand: hand } = this;
    // (With something in the fist that it strikes with as a fist, it is that.)
    const punches = this.blows?.active === true && this.blows.bare;
    const bare = punches || this.weaponLength <= 0;
    if (!grip || !hand || (bare && !punches)) return false;
    hand.updateWorldMatrix(true, false);
    out.copy(grip.point).applyMatrix4(hand.matrixWorld);
    weaponAxis.copy(bare ? grip.along : grip.axis).transformDirection(hand.matrixWorld);
    out.addScaledVector(weaponAxis, along * (bare ? this.blows!.length : this.weaponLength));
    return true;
  }

  /** Its weapon is on the way to a hit the sim lands: what the hit shows waits for `landSwing`. */
  get striking(): boolean {
    return this.swings?.striking ?? false;
  }

  /** Its weapon is past the top of its way, and coming at whom it is aimed at. */
  get comesDown(): boolean {
    return (this.swings?.drawnPhase ?? 4) >= COMES_DOWN;
  }

  /** The authority says the blow its weapon is on the way to lands. */
  expectHit(): void {
    this.swings?.expectHit();
  }

  /** It stands in the pause of a hit, and will go on round from there. */
  get staysOnHit(): boolean {
    return this.blows?.staysOnHit === true;
  }

  /** Its weapon still has a blow to land on whom it is not aimed at: asked for frame by frame. */
  goesOnTo(trunk: Trunk): void {
    this.due ??= trunk;
  }

  private trunkOf(id: number | undefined): Trunk | null {
    if (id === undefined || !this.bodiesNear) return null;
    const near = this.bodiesNear();
    for (let i = 0; i < near.length; i++) if (near[i]!.id === id) return near[i]!.trunk ?? null;
    return null;
  }

  /** The nearest about it, in reach or not; `ahead` is the least cosine to where it faces. */
  private trunkNear(ahead: number): Trunk | null {
    if (!this.bodiesNear) return null;
    const { x, z } = this.root.getWorldPosition(dueAt);
    way.set(0, 0, -1).transformDirection(this.root.matrixWorld);
    let least = AHEAD_WITHIN;
    let best: Trunk | null = null;
    const near = this.bodiesNear();
    for (let i = 0; i < near.length; i++) {
      const b = near[i]!;
      const d = Math.hypot(b.x - x, b.z - z);
      if (!b.trunk || d >= least || (b.x - x) * way.x + (b.z - z) * way.z < ahead * d) continue;
      least = d;
      best = b.trunk;
    }
    return best;
  }

  /** The hit its weapon was on the way to is being shown. */
  landSwing(): void {
    this.swings?.land();
  }

  /** The swing playing (tests, the debug probe). */
  get swing(): SwingLayer['state'] {
    return this.swings?.state ?? null;
  }

  /** Which way its blow sweeps: 1 to its right, -1 to its left, 0 neither. */
  get sweeps(): number {
    return this.swings?.across ?? 0;
  }

  /** Its fist comes from so far round to the right of whom it strikes (rad); null: it strikes with none. */
  get fistFrom(): number | null {
    return this.blows?.comesFrom ?? null;
  }

  /** ... and up at them from below: it lifts them, wherever it lands. */
  get fistRises(): boolean {
    return this.blows?.comesUp ?? false;
  }

  /** An authored swing is playing (its settle included). */
  get swinging(): boolean {
    return this.swings?.playing ?? false;
  }

  /** A light blow has its feet: they stay, and step after the body, and nothing else is to move them (#310). */
  get steps(): boolean {
    return this.step?.holds ?? false;
  }

  /** How far the arm with the light goes along with a blow of the other, armed or not (0..1). */
  get freesLightArm(): number {
    return this.swinging ? 1 : 0;
  }

  /** How far round to its left a blow it took has its chest now (radians). */
  get twisted(): number {
    return this.jolt?.turned ?? 0;
  }

  /** Its blow is posed whole, from the feet up, and not a stock clip's. */
  get fromItsFeet(): boolean {
    return this.blows?.active ?? false;
  }

  /** Whom its swing is aimed at (an entity id). */
  get aimedAt(): number | undefined {
    return this.swings?.at;
  }

  /** How long the sim still winds up for its blow (s). */
  get windsUp(): number {
    return this.swings?.windsUp ?? 0;
  }

  /**
   * Whom its blow is on its way to, until it has landed. They stay its target if the word comes meanwhile
   * that they fall: struck down by it they were nobody's any more in the very picture of it, and the fist
   * went straight ahead past their head (#310).
   */
  get strikesAt(): number | undefined {
    return this.swings?.onItsWayTo;
  }

  /** Its blow goes on through whom it hits, to others in its way. */
  get goesThrough(): boolean {
    return this.swings?.goesThrough ?? false;
  }

  /** Its weapon is still on the way round to the others its blow hits. */
  get goesRound(): boolean {
    const { swings, cutThrough } = this;
    if (!swings || !cutThrough) return false;
    return cutThrough.goesOn(swings.current) ? swings.goesThrough || cutThrough.active : false;
  }

  /** Counts the authored swings begun, to tell one from the next. */
  get swingsBegun(): number {
    return this.swings?.current ?? 0;
  }

  /** Its weapon goes on out of one blow round into the next. */
  get chaining(): boolean {
    return this.swings?.chained ?? false;
  }

  /**
   * A blow landed, travelling along world (x, z), `strength` 0..1: the body gives way. `folds`: it is bent
   * over it, struck in the belly; `again`: it reels from another one yet, and goes back half a step.
   */
  struck(
    x: number,
    z: number,
    strength: number,
    swing = 0,
    folds = false,
    again = false,
    fist = false,
  ): void {
    this.turnedBy = swing;
    this.clear?.struck(x, z);
    // (Its own weight is on the way into a blow: it is stopped by this one more than it is moved.)
    // (Word that they fall may come before the blow is seen to land: then the fall throws them.)
    // (Its blow done with, it is thrown like anybody: it went on getting up out of it as if nothing was.)
    const claws = this.swings?.drags === true;
    const own = this.swings?.playing === true && !(claws && this.swings.giveUp());
    const winds = own && claws && this.swings!.drawnPhase < WINDS_UP;
    const moves = this.fallsBack ? FELLED_JOLT : winds ? WINDING_GIVES : own ? STRIKING_GIVES : 1;
    this.jolt?.hit(x, z, strength * moves, swing, folds && this.fallsBack === null, fist, own);
    this.gives = fist ? PAUSED_BY_A_FIST : PAUSED_JOLT;
    this.byAFist = fist;
    this.owes = own && claws && !this.fallsBack ? OWED_FOR : 0;
    if (this.owes > 0) {
      this.owed.set(x, strength, z);
      this.owedFolds = folds;
    }
    if (!own && !this.fallsBack && !(this.weaponLength > 0) && !this.dodge?.active)
      this.thrown?.hit(swing, THROWN * Math.min(1, strength));
    if (this.step) this.step.groundAt = this.groundAt;
    if (!this.fallsBack) this.step?.hit(x, z, Math.min(1, strength) * moves, swing, again);
    this.plant?.hit();
    if (this.step) this.guard?.hit(this.step.gaveWay, this.step.comesHome);
    this.awaiting = 0;
  }

  /**
   * Struck on the last stretch of a claw of its own, it can give with the hips only, or that would miss: for so
   * long yet (s) it owes the rest, from the picture its own has landed in.
   */
  private owes = 0;
  /** The blow it owes that for: which way (x, z), how hard (y), and whether into the belly. */
  private readonly owed = new Vector3();
  private owedFolds = false;
  private givesTheRest(dt: number): void {
    this.owes -= dt;
    if (this.fallsBack || (this.swings?.playing === true && !this.swings.giveUp())) return;
    this.owes = 0;
    const { x, y, z } = this.owed;
    this.jolt?.goesOn(x, z, y * OWES, this.turnedBy, this.owedFolds);
    this.thrown?.hit(this.turnedBy, THROWN * Math.min(1, y));
  }

  /** How fast it gives way in the pause of the last blow. */
  private gives = PAUSED_JOLT;
  /** A fist gave it. */
  private byAFist = false;

  /** Whether it goes over backwards (null: it stands). */
  private fallsBack: boolean | null = null;
  /** Bent double as it was struck down: so far into the fall over its knees it begins (s). */
  private crumples: number | null = null;

  /** Which way the last blow turned it (see `struck`). */
  private turnedBy = 0;

  /**
   * A weapon on its way to somebody else, along world (x, z), goes by through where it stands: it is pushed
   * aside a little, and no harm done. (Reeling from a blow it has better reasons to move.)
   */
  brushed(x: number, z: number, twist: number): void {
    if (this.fallsBack !== null || this.jolt?.active || this.step?.active) return;
    this.jolt?.hit(x, z, BRUSHED, twist);
    if (this.step) this.step.groundAt = this.groundAt;
    this.step?.hit(x, z, BRUSHED, twist);
    // (As for a fist: the hips give in a blow of its own as well, and its claw still gets there.)
    this.byAFist = true;
  }

  /** Something is in its hand that it strikes with, and no fist. */
  get wields(): boolean {
    return this.weaponLength > 0 && !(this.blows?.active === true && this.blows.bare);
  }

  /** It caught the blow just shown on its guard (`strength` 0..1). */
  caught(strength: number): void {
    this.shock?.hit(strength);
  }

  /** The blow just shown staggers it. */
  stumble(): void {
    this.step?.stagger();
    if (this.step) this.guard?.stagger(this.step.comesHome);
    // One with a weapon keeps hold of it and of themselves: the next blow comes out of there. And in a
    // dodge the body is under way already.
    if (this.weaponLength > 0 || this.dodge?.active) return;
    this.jolt?.stagger();
    this.thrown?.hit(this.turnedBy);
  }

  /** A blow has landed but its weapon is still on the way: no reeling for up to `seconds`. */
  awaitBlow(seconds: number): void {
    // The authority shoves it already: its feet hold from here on.
    this.plant?.hit();
    this.awaiting = seconds;
  }

  /** Hold the pose still for `ms` (hit-stop). */
  hitStop(ms: number): void {
    // One swing through two bodies is one pause, not one after the other (#310).
    // (Nor is a blow stopped a second time on its way through, by one its own fighter takes.)
    if (this.sincePause < PAUSE_AGAIN || this.blows?.comesThrough) return;
    // Its own blow is due by the sim's clock, which does not stop: held now, it would have to
    // make the time up and be there in two frames. The body still gives (`struck`).
    if (this.swings?.due(DUE)) return;
    // (What a fist has waited on them already is part of the pause: any longer, and it pushes.)
    const lain = this.blows?.bare ? this.blows.lain : 0;
    this.frozen = Math.max(this.frozen, ms / 1000 - lain);
    this.sincePause = 0;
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
    this.treated = Math.max(0, Math.min(1, opacity));
    this.fadeTo(this.treated * this.inTheWay);
  }

  /** Fade it on top of that because it stands in the way of the view (1: it does not). */
  setInTheWay(opacity: number): void {
    if (opacity === this.inTheWay) return;
    this.inTheWay = opacity;
    this.fadeTo(this.treated * opacity);
  }

  /** Whether its `opening` is open at all: the body stays solid round it. */
  setOpens(opens: boolean): void {
    if (opens === this.opens) return;
    this.redraw(this.opacityNow, opens);
  }

  private fadeTo(o: number): void {
    if (o !== this.opacityNow) this.redraw(o, this.opens);
  }

  /**
   * Have its see-through look built before it first fades, which would link its programs in that very
   * picture (#372). `build` compiles what the model shows. The solid look goes first: three.js keeps
   * the uniforms of the look it built last, and only those of the faded one have both.
   */
  readyToFade(build: (model: Object3D) => void): void {
    if (this.opacityNow < 1 || this.opens) return;
    build(this.model);
    this.redraw(0.5, false);
    try {
      build(this.model);
    } finally {
      this.redraw(1, false);
    }
  }

  private redraw(o: number, opens: boolean): void {
    const through = o < 1 || opens;
    const crossed = through !== (this.opacityNow < 1 || this.opens);
    this.opacityNow = o;
    this.opens = opens;
    this.model.visible = o > 0.001;
    this.model.userData.opacity = o; // for the shades of its own under its feet
    if (crossed) {
      this.showDepthTwins(through);
      this.drawAfterGround(!through);
    }
    this.model.traverse((node) => {
      if (!(node instanceof Mesh) || node.userData.fchDepthTwin === true) return;
      const list = node.material as Material | Material[];
      for (const m of Array.isArray(list) ? list : [list]) {
        // The material's own look, kept the first time it fades (hair cards can be see-through).
        if (m.userData.fchOpacity === undefined) {
          m.userData.fchOpacity = m.opacity;
          m.userData.fchTransparent = m.transparent;
        }
        if (crossed) {
          m.transparent = through || m.userData.fchTransparent === true;
          m.needsUpdate = true;
        }
        // A downed body's rim keeps its faded silhouette readable (#251); a teammate merely in the way
        // is dim (#310), and an enemy who is stays solid but for an opening (#372).
        setGhost(m, through, this.treated >= 1 ? IN_THE_WAY : undefined, this.opening);
        m.opacity = o * ((m.userData.fchOpacity as number | undefined) ?? 1);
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

  /** Depth-only twins of the opaque skinned parts, made the first time the character fades. */
  private depthTwins: SkinnedMesh[] | null = null;

  private showDepthTwins(on: boolean): void {
    if (!this.depthTwins) {
      if (!on) return;
      const sources: SkinnedMesh[] = [];
      this.model.traverse((node) => {
        const mesh = node as SkinnedMesh;
        if (!mesh.isSkinnedMesh || !mesh.visible || node.userData.fchDepthTwin === true) return;
        const list = mesh.material as Material | Material[];
        // See-through layers (brows, stubble) never hide what is under them.
        if ((Array.isArray(list) ? list : [list]).some((m) => m.transparent)) return;
        sources.push(mesh);
      });
      this.depthTwins = sources.map((mesh) => {
        const twin = new SkinnedMesh(mesh.geometry, DEPTH_ONLY);
        twin.userData.fchDepthTwin = true;
        twin.name = `${mesh.name}_depth`;
        twin.bindMode = mesh.bindMode;
        twin.bind(mesh.skeleton, mesh.bindMatrix);
        twin.position.copy(mesh.position);
        twin.quaternion.copy(mesh.quaternion);
        twin.scale.copy(mesh.scale);
        twin.frustumCulled = mesh.frustumCulled;
        twin.boundingSphere = mesh.boundingSphere;
        twin.castShadow = false;
        twin.receiveShadow = false;
        twin.renderOrder = DEPTH_TWIN_ORDER;
        // A body may pick its level of detail just before it is drawn, in the geometry both share.
        // Without that the twin has whatever the last body left, and tears holes in this one (#372).
        twin.onBeforeRender = mesh.onBeforeRender.bind(mesh);
        mesh.parent?.add(twin);
        return twin;
      });
    }
    for (const twin of this.depthTwins) twin.visible = on;
  }

  /** Show a player's appearance (colours, face, modular parts, height and build). */
  setAppearance(appearance: Appearance): void {
    const s = applyAppearance(this.model, appearance, this.rig.appearance);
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
    const real = dt;
    this.sincePause += dt;
    if (this.frozen > 0) {
      this.frozen -= dt;
      // (A fist is off them in the very picture the pause ends in.)
      dt = this.blows?.bare === true ? Math.max(0, -this.frozen) : 0;
      // (The blow that fells them is the one they fall from: held, they gave way, stood, and then fell.)
      if (input.action === 'DEFEATED') dt = real;
    }
    this.dodge?.watch(input, this.swings?.playing);
    const layer = this.updateCombatLayer(input, dt, real);
    const b =
      this.blows && !this.blows.active && CharacterView.fromTheFeet ? this.swings?.blow : null;
    if (b && this.strikesWhole(b.motion) && this.posed && this.blows!.isNew(b)) {
      // It sets off from the body as it was drawn, whatever drew it; what a hit bends it by is still
      // to come on top.
      this.jolt?.without();
      this.blows!.take(b.motion);
      this.joins.look();
    }
    const blow = this.swings?.blow;
    const fromTheFeet = CharacterView.fromTheFeet && !!blow && this.strikesWhole(blow.motion);
    const surge = this.swings?.lead(dt, !fromTheFeet) ?? 0;
    // On the move, the pause is the upper body's: the sim keeps carrying the body, and legs that
    // stopped would be dragged along (#310).
    const paused = dt;
    if (this.swings?.playing && this.swings.legWeight < 0.02 && this.combatIndex < 0) dt = real;
    const airborne = input.mode === 'AIRBORNE';
    const standing =
      !airborne &&
      (input.speed < 0.25 || this.step?.active === true || this.swings?.playing === true);
    this.stands += ((standing ? 1 : 0) - this.stands) * (1 - Math.exp(-real * 9));
    this.shades = 1 - Math.exp(-real * 18);
    this.drawnMode = input.mode;
    if (airborne && !this.wasAirborne) this.actions.jump.reset().play();
    this.wasAirborne = airborne;
    blendWeightsInto(
      this.weights,
      targetWeightsInto(
        input.action === 'DODGE' && this.springs ? STILL : input,
        this.tuning,
        this.target,
        this.directional,
      ),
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
      // The blended pose steps as far as its gaits' own steps, weighted: at the leading gait's rate
      // alone, the feet of a half-pushed stick slid by up to a third of its speed (#310).
      let ahead = 0;
      let aside = 0;
      for (let i = 0; i < STATE_COUNT; i++) {
        const w = this.weights[i]!;
        if (w === 0) continue;
        const cycle = w * this.strides[i]!;
        if (i === STRAFE_LEFT) aside += cycle;
        else if (i === STRAFE_RIGHT) aside -= cycle;
        else if (i === BACKPEDAL) ahead -= cycle;
        else ahead += cycle;
      }
      const cycle = Math.sqrt(ahead * ahead + aside * aside) * this.strideScale;
      const own = this.clipRates[gait]! / duration;
      const perMetre = 1 / Math.max(1e-6, cycle);
      gaitRate = Math.min(1.6 * own, Math.max(0.5 * own, input.speed * perMetre));
      // Quicker still while the body gets ahead of itself for a blow.
      gaitRate = Math.max(0, Math.min(2.4 * own, gaitRate + surge * perMetre));
      if (this.step) gaitRate *= this.step.stride;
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
    this.posed = true;
    this.swings?.carry();
    // (The legs walk on in the hit pause; the blow stays on whoever it struck.)
    const blows = this.strikeFromTheFeet(input, paused, real);
    if (!blows) this.swings?.apply();
    // (A blow from the feet has the body press on in the hit pause: it does not stand still.)
    this.joins.update(blows ? real : dt);
    if (blows) {
      this.jolt?.update(dt > 0 ? dt : real * this.gives);
      this.blows!.steady(dt, this.jolt?.active === true);
      this.settleOnGround(input, dt, real, layer, airborne);
      this.step?.waits(real);
      this.guard?.waits();
      this.plant?.see();
      // What holds the other moves to a pace goes on from here once they are back.
      this.pace?.see();
      this.headPace?.update(real, true, 1, false);
      this.stickPace?.update(real, true, 1);
      return;
    }
    this.sway?.update(
      input.speed < 0.2 && (input.action ?? 'NONE') === 'NONE' && !this.swings?.playing,
      dt,
    );
    // (After the joins: they would hold it back at first, and then hurry.)
    if (this.trunk) this.trunk.speed = input.speed;
    if (this.swings?.goesFurther)
      this.swings.carryFurther(
        this.trunk && this.bodiesNear
          ? roomAhead(this.root, this.trunk, this.bodiesNear())
          : undefined,
      );
    // A struck body starts to give in the hit pause itself: only the rest of it holds still.
    const giving = dt > 0 ? dt : real * this.gives;
    if (this.owes > 0) this.givesTheRest(real);
    this.step?.goes(input.speed);
    // One who claws stands on both feet once it has struck.
    const back =
      this.feetDown !== null &&
      this.swings?.playing === true &&
      this.swings.drawnPhase >= STANDS_UP;
    const goes = input.speed > 0.25;
    // (Pushed that fast by a blow, its feet are the blow's.)
    if (airborne || input.action === 'DEFEATED' || (goes && input.action === 'STAGGER'))
      this.feetDown?.drop();
    else this.feetDown?.update(giving, back && !goes, !back && this.swings?.playing === true, goes);
    if (this.step?.active) {
      const action = input.action ?? 'NONE';
      const spent = this.swung && !this.swings?.playing;
      const free = action === 'NONE' || action === 'STAGGER' || action === 'BLOCK' || spent;
      this.step.update(
        giving,
        free && !airborne && !this.swings?.playing,
        action === 'STAGGER',
        this.byAFist && this.swings?.playing === true && !airborne,
      );
    }
    const guards = input.action === 'BLOCK';
    if (guards) this.guard?.hold();
    if (this.guard?.active)
      this.guard.update(
        giving,
        (guards || (input.action ?? 'NONE') === 'NONE') &&
          input.speed < 0.25 &&
          !airborne &&
          !this.swings?.playing,
      );
    if (this.swings) this.lunge?.update(this.swings, real);
    this.dodge?.update(dt, input.speed < 0.25 && input.action !== 'DEFEATED' && !airborne, real);
    // Struck in a strike of its own at nobody: the two together would throw the head.
    const flails =
      this.swings?.playing === true && !this.swings.aimed && this.swings.drawnPhase < 1;
    this.jolt?.update(flails ? giving * FLAILING_JOLT : giving, this.swings?.playing === true);
    this.shock?.update(giving);
    if (this.thrown?.active)
      this.thrown.update(
        giving,
        !this.swings?.playing &&
          !airborne &&
          ((input.action ?? 'NONE') === 'NONE' || input.action === 'STAGGER'),
      );
    const phase = this.swings?.playing ? this.swings.drawnPhase : 4;
    this.pace?.update(
      real,
      !airborne &&
        input.action !== 'DEFEATED' &&
        (this.step?.active === true || this.swings?.playing === true || this.joins.active),
      phase < GONE_THROUGH && (phase >= DRAWN_BACK || (this.step?.active !== true && !this.ranIn)),
      !this.swings?.playing && this.dodge?.active !== true,
      phase < LOADED,
      input.action === 'DEFEATED',
    );
    this.headPace?.update(real, !airborne && input.action !== 'DEFEATED', phase);
    this.clearance?.update(real);
    const strikes = this.swings?.playing === true && input.action !== 'DEFEATED';
    // (Reeling into somebody, its arms stop at them too.)
    const reels = this.step?.active === true;
    if (this.cutThrough && this.weaponLength > 0 && this.swings) {
      const { onward, current } = this.swings;
      const due = this.swings.landedOn ? this.due : null;
      if (onward !== undefined || due || this.cutThrough.active)
        this.cutThrough.update(real, onward, current, due, this.swings.across);
    }
    if (this.stickReach && this.weaponLength > 0 && this.bodiesNear) {
      const aims = this.swings?.playing && this.swings.aimed && !this.cutThrough?.active;
      const at = aims ? this.swings!.at : undefined;
      if (at !== undefined || this.due || this.stickReach.active)
        this.stickReach.update(real, this.trunkOf(at), this.swings?.drawnPhase ?? 4, this.due);
    }
    this.due = null;
    const held = this.swings?.aimed === true && this.weaponLength > 0 ? this.stickReach : null;
    held?.mark();
    if (input.action !== 'DEFEATED' && (strikes || this.turnCap?.active))
      this.turnCap?.update(real, strikes && phase > STRIKES_OUT && phase < LANDS);
    if (this.standsOff && this.bodiesNear)
      this.standsOff.update(
        real,
        input.action !== 'DEFEATED' && !airborne,
        this.bodiesNear(),
        phase >= STANDS_UP && phase < 4,
      );
    if (this.clawRaise && (strikes || this.clawRaise.active))
      this.clawRaise.update(
        real,
        this.swings?.playing ? this.swings.drawnPhase : null,
        this.swings?.stepsIn === true,
      );
    if (this.armStop && this.bodiesNear && (strikes || reels || this.armStop.active))
      this.armStop.update(real, strikes || reels, this.bodiesNear());
    held?.straighten(held.share);
    if (this.clawReach && this.bodiesNear && (strikes || this.clawReach.active))
      this.clawReach.update(
        real,
        this.swings?.aimed === true,
        this.swings?.drawnPhase ?? 4,
        this.bodiesNear(),
        this.swings?.secondsToGo ?? 0,
      );
    if (this.clawRaise && this.armStop && (this.swings?.playing || this.clawReach?.active)) {
      hinge(this.armStop.arms[0]!, 1);
      hinge(this.armStop.arms[1]!, -1);
    }
    if (this.stickStop && this.weaponLength > 0 && this.swings?.aimed && this.bodiesNear)
      this.stickStop.update(this.swings.drawnPhase, this.swings.across, this.bodiesNear());
    if (this.swings?.playing) this.cutThrough?.seen();
    const resting = (input.action ?? 'NONE') === 'NONE' && !this.swings?.playing;
    if (this.steady && this.weaponGrip && this.weaponLength > 0)
      this.steady.update(dt, resting && !airborne, this.weaponGrip.axis);
    if (this.tuck && this.bodiesNear && this.weaponGrip && this.weaponLength > 0) {
      this.tuck.update(dt, resting, input.speed, this.bodiesNear(), this.weaponGrip.axis);
    }
    if (this.stickStop && this.weaponLength > 0 && this.trunk?.skin) {
      const swing = this.swings;
      this.stickStop.clearOwn(
        real,
        this.trunk.skin,
        this.root.getWorldDirection(rightward).cross(UPWARD),
        input.action !== 'DEFEATED' && (!swing?.playing || swing.drawnPhase > 2.2),
      );
    }
    if (this.weaponLength > 0)
      this.stickPace?.update(real, !airborne && input.action !== 'DEFEATED', phase);
    this.settleOnGround(input, dt, real, layer, airborne);
  }

  /** The whole body has a way of its own for this blow, with what it holds. */
  private strikesWhole(motion: string): boolean {
    return BlowBody.knows(motion) && (this.weaponLength > 0 || BlowBody.isBare(motion));
  }

  /** Its blows with a stick or its fists, posed whole; false while something else has the body. */
  private strikeFromTheFeet(input: LocomotionInput, dt: number, real: number): boolean {
    const { blows, swings } = this;
    if (!blows || !swings) return false;
    const action = input.action ?? 'NONE';
    // Somebody it hit is still ahead of the stick: neither a blow it takes nor its own next one takes
    // it away before it is there. (They bled with the stick a metre off.)
    const owes = this.due !== null && blows.goesOnRound;
    const free =
      CharacterView.fromTheFeet &&
      (this.weaponLength > 0 || blows.bare || BlowBody.isBare(swings.blow?.motion)) &&
      input.mode !== 'AIRBORNE' &&
      (action === 'NONE' ||
        action === 'LIGHT_ATTACK' ||
        (action === 'HEAVY_ATTACK' && !!swings.blow && this.strikesWhole(swings.blow.motion)) ||
        (action === 'STAGGER' && ((swings.playing && blows.landsNext) || owes)));
    const was = blows.active;
    if (!free) {
      // Whatever has it now takes it over from the blow or the guard as it was drawn, legs and all.
      if (was && action !== 'DEFEATED') {
        const broken = action === 'STAGGER' || action === 'DODGE';
        const seconds = action === 'DODGE' ? JOIN.dodge : JOIN.action;
        this.joins.request(seconds, 1, broken, false, false, NO_HURRY);
      }
      blows.drop();
      blows.follows();
      return false;
    }
    const b = swings.blow;
    // (A heavy blow on its way back, or one it was knocked out of, is not taken up again.)
    const next = owes && b !== null && blows.isNew(b);
    const waits = next && b.left > DRAWS_BACK_IN;
    const known = b && !waits && BlowBody.knows(b.motion) && (blows.active || b.left > 0);
    const clock = known ? (b as BlowClock) : null;
    if (clock) {
      const c = clock as {
        trunk: Trunk | null;
        due: number | undefined;
        passes: Trunk | null | undefined;
        nearest: Trunk | null | undefined;
        holds: boolean;
      };
      c.trunk = this.trunkOf(swings.at);
      c.passes = clock.at ? null : this.trunkNear(0.6);
      // (A fist before somebody stays out for as long as the sim may still say that it hits.)
      if (c.passes && BlowBody.isBare(b!.motion) && b!.left === 0)
        c.holds = swings.drawnPhase < STAYS_OUT;
      // (With somebody before it, it will be at them.)
      c.nearest = clock.at || c.passes ? null : this.trunkNear(-1);
      c.due = undefined;
      if (this.due && swings.landedOn) {
        const at = this.root.worldToLocal(this.due.hips.getWorldPosition(dueAt));
        c.due = Math.atan2(-at.x, -at.z);
      }
    }
    this.due = null;
    // The legs are a walk's, unless a blow steps in from a stand.
    // (With the stick that step is the blow's own all the way: taken for a walk, a third of its lunge was gone.)
    const own = b && swings.ownStep && !BlowBody.isBare(b.motion) ? 1 : swings.legWeight;
    const walks = clock || waits ? 1 - own : input.speed > WALKS ? 1 : 0;
    // (Struck itself meanwhile it does not hang in the pause: there is no time left for that.)
    const goes = owes && action === 'STAGGER' ? real : dt;
    blows.groundAt = this.groundAt;
    blows.seenFrom = this.seenFrom;
    const began = blows.update(clock, goes, real, walks, input.speed);
    if (blows.active) {
      this.joins.cancel();
      if (began) {
        const time = Math.max(TAKES_OVER, Math.min(TAKES_OVER_MOST, (clock?.left ?? 0) - 0.01));
        // (The feet of a fist begin from where they stand, and lift before they travel.)
        const haste = BlowBody.isBare(b?.motion) ? Infinity : 1;
        this.joins.request(time, haste, false, false, true, undefined, false, LIGHT_ARM / time);
        // (Reeling back, it has a way of its own to go on with.)
        if (blows.wasUpright) this.joins.atOnce();
      }
      return true;
    }
    if (was) {
      this.joins.request(JOIN.locomotion, 1, false, false, false, NO_HURRY);
      if (input.speed < WALKS) {
        this.step?.forgets();
        this.plant?.watch();
      }
    }
    return false;
  }

  /** The soles on the ground, whoever posed the body; then what hangs off it. */
  private settleOnGround(
    input: LocomotionInput,
    dt: number,
    real: number,
    layer: number,
    airborne: boolean,
  ): void {
    let authored = 0;
    for (let i = 0; i < STATE_COUNT; i++) if (this.authoredGait[i]) authored += this.weights[i]!;
    // A swing's legs are authored on flat ground too, heels and steps included.
    let swingLegs = this.blows?.active ? this.blows.legWeight : (this.swings?.legWeight ?? 0);
    if (this.dodge?.active) swingLegs = Math.max(swingLegs, this.dodge.share);
    authored += (1 - authored) * swingLegs;
    // A roll or a fall is fitted to the ground already (`body-ground.ts`): the soles stand aside.
    const onBody =
      this.combatIndex >= 0 &&
      this.bodyContact[this.combatIndex] === true &&
      this.combatWeight > 0.5;
    let rests = 0;
    if (onBody && !airborne && this.trunk && this.groundAt) {
      // (Where the body is: that is a step or two from where it stood.)
      this.trunk.hips.getWorldPosition(footing);
      const under = this.groundAt(footing.x, footing.z);
      if (Number.isFinite(under))
        rests = (under - this.root.getWorldPosition(footing).y) / this.root.scale.y;
    }
    // A blow stands its feet on the ground itself: settled as well, the one worked against the other.
    const stands = this.blows?.active && !airborne ? this.blows.legWeight : 0;
    this.contact?.update(
      this.model,
      !airborne && !onBody,
      this.groundAt,
      dt,
      authored,
      rests,
      stands,
    );
    if (this.clear && this.bodiesNear)
      this.clear.update(dt, input.action === 'DEFEATED', this.model, this.bodiesNear());
    this.rests?.update(
      input.action === 'DEFEATED' && !airborne,
      this.model,
      this.groundAt,
      dt,
      this.fallsBack === true,
    );
    this.lies?.update(
      input.action === 'DEFEATED' && !airborne,
      this.root.scale.y,
      this.groundAt,
      dt,
    );
    this.model.userData.lies = this.lies?.share ?? 0; // for a shade of its own under its trunk
    if (!airborne) {
      let planted = 0;
      for (let i = 0; i < STATE_COUNT; i++) planted += this.plants[i]! * this.weights[i]!;
      this.contact?.plantFeet(this.groundAt, planted * layer * (1 - swingLegs));
    }
    // Over where the ground has put it: measured by the held foot, the body would stay up with it.
    if (this.plant?.active) {
      if (airborne || input.action === 'DEFEATED' || input.action === 'DODGE') this.plant.drop();
      else {
        this.root.getWorldPosition(footing);
        const ground = this.groundAt?.(footing.x, footing.z) ?? footing.y;
        const strikes = this.blows?.active === true && this.blows.bare;
        // (Or the one it catches itself with, struck: held where it stood, it caught nothing.)
        const own = this.blows?.active === true;
        const steps = own ? this.blows!.stepsWith : (this.step?.stepsWith ?? -1);
        const lasts = steps < 0 ? 0 : own ? this.blows!.stepsFor(steps) : this.step!.stepsFor;
        const thrown = own || steps < 0 ? 0 : this.step!.stepsAt;
        this.plant.groundAt = this.groundAt;
        this.plant.update(
          real,
          ground,
          this.root.scale.y,
          input.speed,
          steps,
          lasts,
          strikes,
          thrown,
        );
      }
    }
    for (let i = 0; i < this.severed.length; i++) this.severed[i]!.scale.setScalar(SEVERED_SCALE);
    if (this.weaponHand) this.lies?.layDown(this.weaponHand, this, this.groundAt);
    this.sphere?.update();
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

  /** 1 while it stands or strikes, 0 on the move; eased, for its shade (`GroundContact.footprint`). */
  private stands = 1;
  /** How long its shade is for its width, and how much nearer to now's it comes this frame. */
  private shade = 1;
  private shades = 1;

  /** Where the feet stand now, for the contact shadow (`height` Infinity for a rig without feet). */
  footprint(out: Footprint): Footprint {
    if (!this.contact) {
      out.height = Number.POSITIVE_INFINITY;
      return out;
    }
    this.contact.footprint(
      this.model,
      this.groundAt,
      this.drawnMode === 'AIRBORNE',
      out,
      this.stands,
    );
    // (A foot is set out in two or three pictures; the shade must not jump after it.)
    this.shade += (out.long! - this.shade) * this.shades;
    this.shades = 0;
    out.long = this.shade;
    const {
      stance = 0,
      tread = 0,
      low = 0,
    } = this.model.userData as Partial<Record<'stance' | 'tread' | 'low', number>>;
    out.apart = stance;
    // In a sneak it keeps the size it says itself.
    out.radius += (tread - out.radius) * low;
    this.lies?.footprint(this.groundAt, out);
    out.shown = this.inTheWay * (this.lies?.dark ?? 1);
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
  private updateCombatLayer(input: LocomotionInput, dt: number, real: number): number {
    const action = input.action ?? 'NONE';
    const attacking = action === 'LIGHT_ATTACK' || action === 'HEAVY_ATTACK';
    if (this.swings) {
      const other = (action !== 'NONE' && !attacking) || input.mode === 'AIRBORNE';
      const standing = !this.swings.playing;
      const legs = this.swings.legWeight;
      const was = this.swings.current;
      const through = !standing && this.swings.drawnPhase < THROUGH;
      const join = this.swings.update(
        input.swing,
        attacking,
        other,
        input.speed,
        dt,
        real,
        action === 'STAGGER',
      );
      const began = this.swings.playing && this.swings.current !== was;
      if (began) this.ranIn = this.lastPace > RUNS_IN;
      this.lastPace = Math.max(input.speed, this.lastPace - STOPS * real);
      if (join > 0) {
        const walking = Math.max(legs, this.swings.legWeight) < 0.02;
        // A spring off the ground out of a swing: the arm trails after the legs, which
        // step on their own. Any quicker and the weapon whirls right round in two frames.
        if (action === 'DODGE' && this.springs && !this.swings.playing)
          this.joins.request(JOIN.dodge, 1, true, false, false, NO_HURRY);
        else
          this.joins.request(
            began && through && !this.swings.chained ? Math.max(join, JOIN_THROUGH) : join,
            walking ? Infinity : standing ? LEGS_FIRST : 1,
            action === 'STAGGER',
            // (A new chain begun in the last blow of the old one goes on from it just the same.)
            began && (this.swings.chained || through),
            began,
            action === 'STAGGER' ? NO_HURRY : undefined,
            began && through && !this.swings.chained,
          );
      }
      // The sim's attack may outlast the drawn one by a frame or a snapshot: it is still that one.
      if (this.swings.playing) this.swung = true;
      else if (!attacking || (input.swing === null && !standing)) this.swung = false;
    }
    if (this.combatActions.length === 0) return 1;
    // An attack with a swing of its own does not play the rig's stock clip.
    // A stagger is the legs' and spine's own while they play it, and waits for its blow.
    this.awaiting = Math.max(0, this.awaiting - real);
    const own =
      (attacking && (this.swings?.playing || this.swung)) ||
      (action === 'STAGGER' && (this.step?.active || this.awaiting > 0)) ||
      (action === 'DODGE' && this.springs);
    const clip = own ? null : combatClipFor(action);
    let wanted = clip === null ? -1 : COMBAT_CLIPS.indexOf(clip);
    // Struck down from the front it goes over backwards, and does not change its mind on the way.
    if (action !== 'DEFEATED') this.fallsBack = null;
    else {
      if (this.fallsBack === null) {
        // (Just straightening up, they went on up with that speed, feet and all, before they fell.)
        this.joins.halt();
        // (As they are bent: one who is double goes on down. One who only stands low, struck from the front,
        // goes over backwards: that other fall had them whirl half round on the way down to lie off whoever
        // struck them.)
        this.crumples = this.clear?.isBentOver(this.root)
          ? crumplesFrom(this.clear.headOf(this.model))
          : null;
        const bent = this.crumples !== null;
        // (From where it is seen: a layer may have held it lower than the animation had it.)
        this.fallsBack = this.clear?.fallsBack(this.root, this.bodiesNear?.(), bent) ?? false;
        if (bent) this.clear!.seenFrom(this.model);
        // (One felled in its own blow strikes at nobody: what brought its hand to them had held it there,
        // out in the air, while the rest of him fell, and then let go of it in one picture.)
        const blow = this.clawReach?.active || this.clawRaise?.active;
        // (It falls from where it was drawn, its lean off others in it: that lean goes, or it is there twice.
        // The head left the fist by 20 cm in the very picture it landed in.)
        if (bent || blow || this.turnCap?.active) {
          this.joins.look();
          this.standsOff?.drop();
        }
        this.turnCap?.drop();
        this.clawReach?.drop();
        this.clawRaise?.drop();
        // (The fall bends its back as well: together they broke it.)
        if (this.fallsBack) this.jolt?.leaves(JOLT_IN_A_FALL);
      }
      if (this.fallsBack) wanted = COMBAT_CLIPS.indexOf('defeatedBack');
    }
    const changed = wanted !== this.wantedIndex;
    const bent = input.action === 'DEFEATED' && this.crumples !== null;
    if (changed) {
      this.wantedIndex = wanted;
      if (wanted >= 0) {
        if (this.combatIndex >= 0 && this.combatIndex !== wanted) {
          const old = this.combatActions[this.combatIndex]!;
          old.setEffectiveWeight(0);
          old.enabled = false;
        }
        const action = this.combatActions[wanted]!;
        action.reset();
        if (input.action === 'DEFEATED')
          action.time =
            this.crumples ??
            (this.fallsBack && this.clear ? goesBackFrom(this.clear.headOf(this.model)) : 0);
        action.setEffectiveTimeScale(bent ? GIVES_WAY.rate : 1);
        if (this.attackClip[wanted] && this.pendingLengthMs > 0) {
          action.setEffectiveTimeScale(fitRate(action.getClip().duration, this.pendingLengthMs));
        }
        this.pendingLengthMs = 0;
        action.enabled = true;
        this.combatIndex = wanted;
      }
    }
    // On or off at once: `joins` carries the body from one to the other.
    const on = wanted >= 0 ? 1 : 0;
    if (changed || on !== this.combatWeight) {
      // (A swing has joins of its own.)
      if (!this.swings?.playing)
        this.joins.request(
          bent ? GIVES_WAY.join : on ? JOIN.action : JOIN.locomotion,
          1,
          false,
          false,
          bent,
          on ? undefined : NO_HURRY,
          bent,
        );
      this.combatWeight = on;
    }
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
