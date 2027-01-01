import { type Object3D, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { DOWNED_BODY_HEIGHT, DOWNED_MAX_PITCH, downedView } from './downed-view';
import { MAX_PITCH } from '@fch/protocol';
import { clamp, damp } from '@fch/shared';
import { setActiveCamera } from './active-camera';
import { type CameraCollider, MeshCameraCollider } from './camera-collider';
import { smoothDistance, type Vec3 } from './camera-rig';
import type { FramingView } from './fight-framing';
import { ClearSide } from './clear-side';
import { FightRoom, type Standing, type Thumbs } from './fight-room';

/**
 * Review builds only (`DEBUG_HANDLES` in `debug.ts`): read here without importing that module, so
 * the camera also loads under plain Node (the per-frame allocation fixture), where
 * `import.meta.env` is undefined.
 */
const REVIEW_HANDLES = Boolean(
  import.meta.env?.DEV || import.meta.env?.VITE_DEBUG_HANDLES === 'true',
);

/** Camera tunables (agent-chosen starting values). */
export interface CameraConfig {
  /** Height of the orbit pivot above the character's feet. */
  pivotHeight: number;
  distance: number;
  shoulder: number;
  fov: number;
  aimDistance: number;
  aimShoulder: number;
  aimFov: number;
  /** Camera "sphere" radius kept clear of geometry. */
  collisionRadius: number;
  minDistance: number;
  /** Smoothing rates (1/s). */
  pullInRate: number;
  pushOutRate: number;
  aimRate: number;
  shoulderRate: number;
  /** Minimum clearance above the ground under the camera. */
  groundClearance: number;
  /**
   * Framing as the boom is pulled in (by a wall or tree behind the player): at `minDistance` the
   * pivot is at `closePivotHeight` and the shoulder offset is scaled by `closeShoulderScale`,
   * easing back to the full rig as the boom extends. At 1 and `pivotHeight` nothing changes.
   */
  closePivotHeight: number;
  /**
   * The pivot while the player crouches (#333): under any roof they fit under, with room for the
   * collision sphere, before they can be there.
   */
  crouchPivotHeight: number;
  closeShoulderScale: number;
  /**
   * The boom's resting tilt (radians, negative = down), added to the look pitch: the camera
   * orbits the pivot at `look pitch + viewPitch`, so a negative value raises the camera and
   * frames the ground ahead. 0 on the landscape rig.
   */
  viewPitch: number;
  /**
   * How far below the look the camera itself points (radians, negative = down; #273). The
   * framing comes from the boom (`viewPitch`); the view only dips this much, and a lens shift
   * makes up the rest: the optical centre, where the crosshair is drawn, moves up the screen by
   * `tan(aimTilt - viewPitch) / tan(fov / 2)` (`crosshairNdcY`), which keeps the pivot at the
   * middle of the screen and the horizon where a camera tilted by `viewPitch` would put it. So
   * the crosshair is just below the horizon and its line meets the ground far ahead (about the
   * flashlight's reach), not at the player's feet. 0 on the landscape rig.
   */
  aimTilt: number;
  /**
   * The camera never comes closer than this to the player's body (#254): to the vertical
   * segment from the feet to `bodyTop` above them. When a tree or wall pulls the boom in past
   * it, the camera holds at this distance (inside the obstacle if it must; `OccluderFade` cuts a
   * window through what is then between the camera and the player). Owner-view shot 04: side-on
   * against a tree, the old rig put the camera in the player's head.
   */
  bodyClearance: number;
  bodyTop: number;
  /**
   * Trading blows (#310): the camera slides this much further over the shoulder and rises by
   * `fightPitch` (radians), and comes in to `fightDistance` of its distance, so the one struck
   * shows past the player. A sideways lens shift keeps
   * the player where they were on the screen, and the look (and so the aim) does not turn.
   */
  fightShoulder: number;
  fightPitch: number;
  fightDistance: number;
  /**
   * …and no further out than this share of its distance while an attacker stands too near the lens to
   * be seen (`FightRoom`): the player is never drawn under about 70% of their size in a fight.
   */
  roomDistance: number;
}

/**
 * How fast the fighting view comes and goes (1/s). It moves as a critically damped spring: from
 * rest, never past its place, all but there after a second (`FightView` starts it before the
 * first blow), and never faster than `rate / e` of the whole way a second. It goes back without
 * being noticed.
 */
const FIGHT_IN = 5.5;
const FIGHT_OUT = 4;
/** ... and calmly, where that is all it does in a fight (#484). */
const STILL_IN = 3;
const STILL_OUT = 2;
/** ... upright, where the picture is narrow, a little further off than else, all the time (share). */
const STILL_OFF = 0.1;
/** ... held sideways it also looks down a little more, over the player's shoulder (rad). */
const STILL_OVER = (-5 * Math.PI) / 180;
/** How fast the picture makes room, and out of a dodge, with the leap and not after it (1/s). */
const MAKE_ROOM = 5.5;
const MAKE_ROOM_FAST = 30;
/**
 * With two or more to make room for, whom it is made for changes with every blow: then the picture goes
 * slower (1/s), and not at all for less than this (NDC). It slid half a screen over and back in a second (#372).
 */
const ROOM_FOR_SEVERAL = 3;
const NOT_FOR_LESS = 0.12;
/** How soon a sprint counts as one (1/s). */
const SPRINT_RATE = 12;
/** One out of the picture this long gets no more room (s). */
const GIVE_UP = 0.5;
/**
 * The picture tips up or down no faster than this (rad/s: 0.55 degrees in a 30 fps frame), whatever
 * asks for it, and after making room it comes back at `TIP_BACK`: quicker, it reads as a nod.
 */
const TIP = (16.5 * Math.PI) / 180;
const TIP_BACK = (9 * Math.PI) / 180;
/** Less room than it has by this much (NDC), and it starts to come back. */
const LESS_ROOM = 0.04;
/** Who is not said to be of another height (m). */
const PLAYER_TALL = 1.8;
const BACK_IN = 10;
/** …sooner still while they do not strike. */
const BACK_LEFT = 30;
/** A leap: from this fast, past or away from each other, whole at twice that (m/s). */
const LEAP_FROM = 3.6;
/** Once the view has come round, the picture may stay slid by this much for them (NDC). */
const ROOM_AT_REST = { upright: 0.3, sideways: 0.1 } as const;
/** Where they will be this much later (s), as far as this at most (m), is what it makes room for. */
const LEAD = 0.14;
const LEAD_MOST = 1;
/** Behind the player on the view's line, someone is seen past them from this far to a side (m). */
const PAST_BACK = 0.5;
/** How fast the camera comes in behind a player who dodges past someone (1/s). */
const CENTRE = 12;

/** How far out the fighting buttons begin (NDC; pinned to `TOUCH_LAYOUTS` by a test). */
export const BUTTONS_AT = { upright: 0.27, sideways: 0.4 } as const;
/** The rest of the touch controls (`Thumbs`), pinned the same way. */
export const THUMBS: Readonly<Record<'upright' | 'sideways', Readonly<Thumbs>>> = {
  // The column and low numbers are the new button layout's (#325's text, for #393 and #397).
  upright: {
    buttons: BUTTONS_AT.upright,
    buttonsTop: -0.1,
    column: 0.54,
    columnTop: 0.16,
    low: 0.18,
    lowTop: -0.55,
    stick: 0.28,
    stickTop: -0.55,
  },
  sideways: {
    buttons: BUTTONS_AT.sideways,
    buttonsTop: -0.1,
    column: 0.44,
    columnTop: 0.2,
    low: 0.33,
    lowTop: -0.3,
    stick: 0.49,
    stickTop: 0.03,
  },
};

/** Move `s` ([0] value, [1] speed) towards `goal`: a critically damped spring's exact answer. */
function spring(s: Float64Array, goal: number, rate: number, dt: number): void {
  const off = s[0]! - goal;
  const pull = s[1]! + rate * off;
  const fade = Math.exp(-rate * dt);
  s[0] = goal + (off + pull * dt) * fade;
  s[1] = (s[1]! - rate * pull * dt) * fade;
  if (goal === 0 && Math.abs(s[0]!) < 1e-3) s.fill(0);
}

/**
 * Thin scenery (#277): the boom passes through tree trunks (the occluder fade cuts a window
 * through them) and is not pulled in by them. Only when the camera itself would sit inside a trunk
 * widened by `THIN_MARGIN` (bark filling the near plane) does it move to just in front of it, eased
 * at `THIN_EASE_RATE` (1/s) both ways, so walking past a row of trunks never makes it jump.
 */
export const THIN_MARGIN = 0.5;
export const THIN_EASE_RATE = 6;

/**
 * How fast the view goes down with a crouch under a roof (1/s): there before the body is (0.25 s). It moves as a
 * critically damped spring, or it sets off at full speed: over a third of the way in one frame.
 */
const CROUCH_RATE = 22;
/**
 * And in the open: with the body, a little after it. Ahead of it the figure shot up the picture, and
 * then sank back (#326).
 */
const SINK_RATE = 10;
/** How far down the head goes in a crouch (m), standing or sneaking. */
const HEAD_SINKS = 0.5;
/** How fast it comes back up, and tilts back once out from under a roof (1/s). */
const RISE_RATE = 12;
/** Heights on the way up at which it is checked against what they crawled under. */
const RISE_STEPS = 4;

export const DEFAULT_CAMERA: CameraConfig = {
  pivotHeight: 1.6,
  distance: 3.4,
  shoulder: 0.6,
  fov: 65,
  aimDistance: 1.7,
  aimShoulder: 0.5,
  aimFov: 42,
  collisionRadius: 0.25,
  minDistance: 0.35,
  pullInRate: 30,
  pushOutRate: 4,
  aimRate: 12,
  shoulderRate: 10,
  groundClearance: 0.2,
  closePivotHeight: 1.6,
  crouchPivotHeight: 1.05,
  closeShoulderScale: 1,
  viewPitch: 0,
  aimTilt: 0,
  bodyClearance: 0.6,
  bodyTop: 1.8,
  fightShoulder: 1.5,
  fightPitch: (-18 * Math.PI) / 180,
  fightDistance: 0.8,
  roomDistance: 1.14,
};

/**
 * The rig on a portrait screen (#211, reframed in #254; agent's choice). A phone held upright is
 * about 9:19.5, so the landscape rig's vertical field of view leaves a horizontal one of about
 * 33°: the character filled half the width, and the path ahead and the beam's pool were off
 * screen. Upright, the camera sits further back on a boom raised 14° above the pivot and looks
 * down by as much (`viewPitch`). Owner feedback on #254: a level view put the horizon at the
 * middle of a tall screen, so half of it was overcast sky, with the player low and to the left
 * and their feet under the stick. Now, at rest:
 * - the horizon sits at about the upper third (32% from the top), so the ground ahead, where
 *   threats come from, fills most of the screen;
 * - the player is about 23% of the height, from just below the centre (the crosshair stays
 *   clear above the head) to three quarters down, clear of the stick and the buttons;
 * - the player is near the centre, about 9% of the width to the side away from the buttons
 *   (0.3 m of shoulder offset; the scene mirrors it for left-handed touch controls): enough that
 *   the crosshair and the flashlight's pool show beside the head and body. A centred player hid
 *   the pool behind the body, where it read as a halo.
 * The landscape rig (desktop, a phone turned sideways) is unchanged.
 */
export const PORTRAIT_CAMERA: CameraConfig = {
  ...DEFAULT_CAMERA,
  pivotHeight: 2,
  distance: 4.8,
  roomDistance: 1.125,
  shoulder: 0.3,
  fov: 74,
  viewPitch: (-14 * Math.PI) / 180,
  // The crosshair's line from the raised camera meets level ground about 18 m ahead of the
  // player, the flashlight's radius, where the beam is aimed too (#273; agent's choice).
  aimTilt: (-8 * Math.PI) / 180,
  fightShoulder: 2,
  fightPitch: (-14 * Math.PI) / 180,
  aimDistance: 2.9,
  aimShoulder: 0.42,
  aimFov: 56,
  // Pulled in, a phone's narrow view would push the character off the left edge and look over
  // their head (#211): come down to shoulder height and close to the centre line instead.
  closePivotHeight: 1.45,
  closeShoulderScale: 0.3,
};

/**
 * Aspect ratios between which the rig blends from landscape to portrait (agent's choice): square
 * and wider use the landscape rig unchanged (desktop, a phone turned sideways), 0.6 and narrower
 * (any phone upright) the portrait one.
 */
export const PORTRAIT_BLEND = { from: 1, to: 0.6 } as const;

/**
 * How fast the rig follows a change of orientation (1/s, exponential): turning the phone eases
 * between the rigs over about half a second rather than cutting (#254). The first aspect ratio a
 * camera is given applies at once.
 */
export const PORTRAIT_BLEND_RATE = 6;

/** How far the rig is towards portrait (0 = landscape, 1 = portrait) for an aspect ratio. */
export function portraitAmount(aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) return 0;
  const t = clamp((PORTRAIT_BLEND.from - aspect) / (PORTRAIT_BLEND.from - PORTRAIT_BLEND.to), 0, 1);
  return t * t * (3 - 2 * t);
}

const BLENDED_KEYS = [
  'pivotHeight',
  'distance',
  'shoulder',
  'fov',
  'aimDistance',
  'aimShoulder',
  'aimFov',
  'aimTilt',
  'closePivotHeight',
  'crouchPivotHeight',
  'closeShoulderScale',
  'viewPitch',
  'fightShoulder',
  'fightPitch',
  'fightDistance',
  'roomDistance',
] as const satisfies readonly (keyof CameraConfig)[];

/** In a fight, the highest the look may tilt the view, radians: level (#393). */
export const FIGHT_LOOK_UP = 0;
/** How fast the view comes down to level as a fight starts, and back as it ends (1/s). */
const FIGHT_LEVEL_RATE = 3;

export interface CameraInput {
  /** Character feet position (interpolated). */
  focus: Vec3;
  yaw: number;
  pitch: number;
  aiming: boolean;
  /** +1 right shoulder, -1 left shoulder. */
  side: 1 | -1;
  /** An enemy is near, or blows are being traded (`FightView`). */
  fighting?: boolean;
  /** In a fight it stands still to the player (#484): none of the helpers moves it. */
  still?: boolean;
  /** How far the player is down in a crouch, in any unit: 0 (or nothing) is upright (#333). */
  low?: number;
  /** Something low is overhead: the boom may not rise behind them (#333). */
  roofed?: boolean;
  /** They strike, or are about to: whom at should be seen. */
  striking?: boolean;
  /** The nearest of those they fight, and the next (drawn feet): the picture makes room for them. */
  foe?: Standing | null;
  other?: Standing | null;
  /** How tall those two are (m); as the player, if not told. */
  foeTall?: number;
  otherTall?: number;
  /** Where the player's body is drawn, on the ground: in a lunge well away from `focus`. */
  body?: Standing | null;
  /**
   * They dodged past someone, by their right (1) or left (-1), who is now behind them, nearer the
   * camera: it stands behind the player and not over the shoulder.
   */
  past?: 1 | -1 | 0;
  /** They sprint, and neither dodge nor strike. */
  sprinting?: boolean;
  /** The player is down (#393): look down on the body, whatever the fight or the look did. */
  downed?: boolean;
}

/**
 * Over-the-shoulder camera with smoothing, aim mode, shoulder swap and collision. Collision is a
 * sphere swept through a `CameraCollider`: in game, the local predictor's Rapier world
 * (`PhysicsCameraCollider`). The math follows `camera-rig.ts` but works on scalars, so a frame
 * allocates nothing.
 */
/**
 * How long the view takes to go over to a downed player's, and back on waking, s (#393). In a
 * sixth of a second the player shrank by a quarter within four frames of a film (the supervisor:
 * 0.4 to 0.6 s). Going down it is slower still: in half a second it read as the camera falling over
 * (#484). The body is in the picture all the way.
 */
export const DOWN_EASE_S = 1.5;
const WAKE_EASE_S = 0.5;
const UP_FROM_UNDER_S = 0.15;

/**
 * Going down, the body's middle is kept at least this far inside the picture's edges (NDC, 1 the
 * edge), whatever the look was (tilted up at the sky, a fight's framing far to the side). Only
 * the middle: holding the ground round it too made the first frame turn up to 16 % of the
 * screen's height sideways on steep slopes, where a standing view does not show the ground
 * downhill; that edge now comes into the picture within 3 frames.
 */
const BODY_IN_VIEW = 0.9;
/**
 * ... and before anybody lies there (`UP_FROM_UNDER_S`) the ground this far before it, towards the camera (m),
 * is in the picture too: on a slope that falls away towards the camera it is well below the body.
 */
const GROUND_BEFORE = 0.8;

export class ThirdPersonCamera {
  readonly camera: PerspectiveCamera;
  /** The landscape rig (desktop, a phone turned sideways). */
  readonly config: CameraConfig;
  /** The portrait rig (a phone held upright). */
  readonly portrait: CameraConfig;
  /** The rig in use: `config` blended towards `portrait` by the aspect ratio (`setAspect`). */
  private readonly active: CameraConfig;
  /** How far the rig is towards portrait now, and where the aspect ratio says it should be. */
  private portraitT = 0;
  private portraitTarget = 0;
  private aspectKnown = false;
  private collider: CameraCollider | null = null;
  private currentDistance: number;
  /** How far it stands aside, so that nobody hides the player (told by the scene, #372). */
  readonly clear = new ClearSide();
  /**
   * [0]: `thinEntry`'s out-parameter. [1]: the eased limit thin scenery puts on the boom (#277;
   * the rig's distance when none). [2]: the boom's length this frame (the solid-scenery distance,
   * capped by [1]). In a typed array: a number field written every frame can box a double on the
   * heap (frame-allocations).
   */
  private readonly thin = new Float64Array(3);
  private aimBlend = 0;
  /** How far the view is down with a crouch (0..1). */
  private readonly crouch = new Float64Array(2);
  /** How low the player was, and whether they were on the way down to it, or stay there. */
  private wasLow = 0;
  private stays = false;
  /** How far the boom is held level under a roof (0..1). */
  private readonly level = new Float64Array(2);
  private readonly before = new Float64Array(1);
  /** How far off it is in a fight, of its resting distance, when nobody needs more room. */
  private readonly nearest = new Float64Array([DEFAULT_CAMERA.fightDistance]);
  /** Whether the standing view is still cut short by the roof they came out from under. */
  private beneath = false;
  /** The fighting view: [0] how far it is in (0..1), [1] how fast that changes (1/s). */
  private readonly fight = new Float64Array(2);
  /** How far a fight has brought the view down to level (0..1), eased gently (#393). */
  private readonly levelled = new Float64Array(2);
  /** How far it is in behind a player who dodged past someone (0..1), and how fast (1/s). */
  private readonly centre = new Float64Array(2);
  /** [0]: how long the nearest has been out of the picture (s). */
  private fled = false;
  private readonly lost = new Float64Array(1);
  /** What the ones they fight ask of the picture. */
  private readonly room = new FightRoom();
  /** The nearest to the player, (x, z), and how that changes, (x, z) a second. */
  private readonly going = new Float64Array(4);
  private readonly ahead = { x: 0, y: 0, z: 0 };
  private readonly thumbs: Thumbs = { ...THUMBS.sideways };
  /** How far the picture has slid to the right and up (NDC), and how fast (1/s). */
  private readonly slid = new Float64Array(2);
  /** Where it slides to (NDC). */
  private readonly slides = new Float64Array(1);
  private readonly lifted = new Float64Array(1);
  /** The room above has been made once for this dodge, and is coming back. */
  private spent = false;
  private wasPast = false;
  /** Whether the lens has been set at all: the first time, at once. */
  private set = false;
  /** How far out the camera is for them (0..1 of the way to `roomDistance`), and how fast (1/s). */
  private readonly out = new Float64Array(2);
  /** The optical centre's NDC offset to the side (see `fightShoulder`). */
  private lensSide = 0;
  /** The optical centre's NDC height (see `crosshairNdcY`). */
  private lensShift = 0;
  /**
   * How far the view has gone over to the one of a downed player (0..1, linear in time over
   * `DOWN_EASE_S`; eased at both ends where used), and the two aims blended between.
   */
  private down = 0;
  private readonly upright = new Quaternion();
  private readonly onBody = new Quaternion();
  /** Going down, how far the aim has had to turn ahead of the ease to keep the body in view. */
  private aimAhead = 0;
  private readonly bodyNdc = new Vector3();
  /** The view's real aspect ratio (width / height), as `setAspect` last gave it. */
  private aspect = 1;
  private shoulderBlend = 1;
  /** The position `update` returns; reused every frame (copy it to keep it). */
  private readonly result: Vec3 = { x: 0, y: 0, z: 0 };

  constructor(
    config: CameraConfig = DEFAULT_CAMERA,
    far = 300,
    portrait: CameraConfig = PORTRAIT_CAMERA,
  ) {
    this.config = config;
    this.portrait = portrait;
    this.active = { ...config };
    this.camera = new PerspectiveCamera(config.fov, 1, 0.05, far);
    // Yaw, then pitch, no roll: what lookAt along the view direction gives, set directly.
    this.camera.rotation.order = 'YXZ';
    this.currentDistance = config.distance;
    this.thin[1] = config.distance;
    this.thin[2] = config.distance;
  }

  /** Collide with this (null: nothing). */
  setCollider(collider: CameraCollider | null): void {
    this.collider = collider;
  }

  /**
   * Collide with these meshes through Three.js raycasts (`MeshCameraCollider`). For scenes
   * without a physics world; in game use `setCollider` with the predictor's world.
   */
  setCollidables(objects: Object3D[]): void {
    this.collider = objects.length ? new MeshCameraCollider(objects) : null;
  }

  /**
   * Set the view's aspect ratio, and with it the rig: the first time at once, afterwards (the
   * phone turned) eased over the next frames at `PORTRAIT_BLEND_RATE`.
   */
  setAspect(aspect: number): void {
    this.aspect = aspect;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.portraitTarget = portraitAmount(aspect);
    this.clear.upright = this.portraitTarget > 0.5;
    if (!this.aspectKnown) {
      this.aspectKnown = true;
      this.blendTo(this.portraitTarget);
    }
  }

  /** 0 on a landscape view, 1 on a portrait one (see `PORTRAIT_BLEND`), eased as it turns. */
  get portraitAmount(): number {
    return this.portraitT;
  }

  /**
   * Where the crosshair is on screen: the optical centre's height in normalized device
   * coordinates (0 = the middle, 1 = the top), where the camera looks (`viewDirection`) and the
   * flashlight, the aim and pings point. 0 on the landscape rig; upright, about 0.15 (42% of
   * the way down, just under the horizon at a third).
   */
  get crosshairNdcY(): number {
    return this.lensShift * (1 - this.downEase());
  }

  /**
   * `down` eased at both ends, at an even pace up and an even pace down (two parabolas): of the
   * curves that do, the one that changes the picture's speed least in any one frame (smoothstep's
   * peak is 1.5 times it).
   */
  private downEase(): number {
    const d = this.down;
    return d < 0.5 ? 2 * d * d : 1 - 2 * (1 - d) * (1 - d);
  }

  /**
   * Whether the body's middle is well inside the picture with the aim turned `turn` of the way
   * onto it, and the lens shift that much gone.
   */
  private bodyInView(focus: Vec3, turn: number): boolean {
    const { camera } = this;
    this.applyLensShift(1 - turn);
    camera.quaternion.slerpQuaternions(this.upright, this.onBody, turn);
    camera.updateMatrixWorld();
    const p = this.bodyNdc.set(focus.x, focus.y + DOWNED_BODY_HEIGHT, focus.z).project(camera);
    if (p.z >= 1 || Math.abs(p.x) > BODY_IN_VIEW || Math.abs(p.y) > BODY_IN_VIEW) return false;
    const before = this.before[0]!;
    if (Number.isNaN(before)) return true;
    const soon = Math.min(1, (this.down * DOWN_EASE_S) / UP_FROM_UNDER_S);
    this.groundBefore(focus, p).y = before;
    p.project(camera);
    return p.y >= -BODY_IN_VIEW - (1 - soon);
  }

  /** `out`: the spot on the ground before the body, towards the camera (its height is not set). */
  private groundBefore(focus: Vec3, out: Vector3): Vector3 {
    const { position } = this.camera;
    const x = position.x - focus.x;
    const z = position.z - focus.z;
    const share = GROUND_BEFORE / Math.max(GROUND_BEFORE, Math.hypot(x, z));
    return out.set(focus.x + x * share, focus.y, focus.z + z * share);
  }

  /** How high the ground is there (NaN: nobody knows). Once a picture. */
  private lookBefore(focus: Vec3): void {
    const { x, z } = this.groundBefore(focus, this.bodyNdc);
    const top = focus.y + 2;
    const far = this.collider?.castRay(x, top, z, 0, -1, 0, 4) ?? null;
    this.before[0] = far === null ? Number.NaN : top - far;
  }

  /**
   * How the last frame showed the ground round the player, for keeping someone else on it too
   * (`FightFraming`). `at`: the player; `yaw`: the look it was drawn with.
   */
  framing(at: { readonly x: number; readonly z: number }, yaw: number, out: FramingView): void {
    const dx = this.camera.position.x - at.x;
    const dz = this.camera.position.z - at.z;
    out.depth = Math.sin(yaw) * dx + Math.cos(yaw) * dz;
    out.side = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
    out.halfWidth = Math.tan(((this.camera.fov / 2) * Math.PI) / 180) * this.aspect;
    out.room =
      ROOM_AT_REST.sideways + (ROOM_AT_REST.upright - ROOM_AT_REST.sideways) * this.portraitT;
    const fight = this.fight[0]! * (1 - this.aimBlend);
    out.lens = this.lensSide - this.slid[0]! * fight;
    // Where it is sliding to: that much need not be turned.
    out.slid = this.room.want[0]! * fight;
    out.extra =
      this.boomLength - Math.min(this.boomLength, this.active.distance * this.nearest[0]!);
    out.buttons = this.shoulderBlend < 0 ? -1 : 1;
    out.clear = this.thumbs.buttons;
  }

  /** Room is made at `quick`, and given back gently: a step the other way is no reason to swing. */
  private make(s: Float64Array, goal: number, quick: number, back: number, dt: number): void {
    const more = Math.abs(goal) > Math.abs(s[0]!) || goal * s[0]! < 0;
    spring(s, goal, more ? quick : back, dt);
  }

  /** Room above the controls: made once for a dodge and given back once, never up and down again. */
  private raise(goal: number, past: boolean, half: number, dt: number): void {
    const { lifted } = this;
    if ((past && !this.wasPast) || (!past && lifted[0] === 0)) this.spent = false;
    this.wasPast = past;
    const now = lifted[0]!;
    if (goal < now - LESS_ROOM) this.spent = true;
    if (goal > now && !this.spent) lifted[0] = Math.min(goal, now + (TIP / half) * dt);
    else if (goal < now && this.spent) lifted[0] = Math.max(goal, now - (TIP_BACK / half) * dt);
  }

  /** Move the lens towards `goal`, no faster than the picture may tip. */
  private tip(goal: number, half: number, free: boolean, dt: number): void {
    if (free || !this.set || dt <= 0) this.lensShift = goal;
    else {
      const now = Math.atan(this.lensShift * half);
      const by = clamp(Math.atan(goal * half) - now, -TIP * dt, TIP * dt);
      this.lensShift = Math.tan(now + by) / half;
    }
    this.set = true;
  }

  /** Where the nearest will stand to the player in a moment (`ahead`). */
  private lead(foe: Standing, player: Standing, dt: number): void {
    const { ahead, going } = this;
    const x = foe.x - player.x;
    const z = foe.z - player.z;
    if (dt > 0) {
      const vx = (x - going[0]!) / dt;
      const vz = (z - going[1]!) / dt;
      // Another one, or put somewhere else.
      const same = Math.abs(vx) + Math.abs(vz) < 20;
      const k = 1 - Math.exp(-20 * dt);
      going[2] = same ? going[2]! + (vx - going[2]!) * k : 0;
      going[3] = same ? going[3]! + (vz - going[3]!) * k : 0;
    }
    going[0] = x;
    going[1] = z;
    const far = LEAD * Math.sqrt(going[2]! ** 2 + going[3]! ** 2);
    const t = far > LEAD_MOST ? (LEAD * LEAD_MOST) / far : LEAD;
    ahead.x = foe.x + going[2]! * t;
    ahead.y = foe.y;
    ahead.z = foe.z + going[3]! * t;
  }

  private blendTo(t: number): void {
    this.portraitT = t;
    for (const key of BLENDED_KEYS) {
      this.active[key] = this.config[key] + (this.portrait[key] - this.config[key]) * t;
    }
    for (const key of [
      'buttons',
      'buttonsTop',
      'column',
      'columnTop',
      'low',
      'lowTop',
      'stick',
      'stickTop',
    ] as const)
      this.thumbs[key] = THUMBS.sideways[key] + (THUMBS.upright[key] - THUMBS.sideways[key]) * t;
  }

  /** The rig in use for the current aspect ratio. */
  get rig(): Readonly<CameraConfig> {
    return this.active;
  }

  /**
   * Update the camera for this frame. Returns the final camera position (an object reused every
   * frame).
   */
  update(input: CameraInput, dt: number): Readonly<Vec3> {
    setActiveCamera(this.camera);
    // Down (#393): the view goes over to the downed one, and back on waking, over `DOWN_EASE_S`
    // (at once the first time): the look's tilt capped, the lens centred, the aim on the body. At
    // once, the picture jumped up to most of the screen's height in a frame.
    const looked = input.pitch;
    const { viewPitch: tilts } = this.active;
    if (input.downed) downedView(input, tilts);
    const goal = input.downed ? 1 : 0;
    this.down = !this.set
      ? goal
      : clamp(
          this.down +
            Math.sign(goal - this.down) * (dt / (input.downed ? DOWN_EASE_S : WAKE_EASE_S)),
          0,
          1,
        );
    if (Math.abs(this.down - goal) < 1e-9) this.down = goal;
    const downed = this.downEase();
    // (Looking up at the sky it is under them: out of there it is quick.)
    const level = Math.min(looked, 0);
    const out = input.downed ? Math.min(1, (this.down * DOWN_EASE_S) / UP_FROM_UNDER_S) : 0;
    const from = looked + (level - looked) * out;
    input.pitch = from + (Math.min(level, DOWNED_MAX_PITCH - tilts) - from) * downed;
    if (this.portraitT !== this.portraitTarget) {
      const t = damp(this.portraitT, this.portraitTarget, PORTRAIT_BLEND_RATE, dt);
      this.blendTo(Math.abs(t - this.portraitTarget) < 1e-4 ? this.portraitTarget : t);
    }
    const c = this.active;
    const collider = this.collider;
    this.aimBlend = damp(this.aimBlend, input.aiming ? 1 : 0, c.aimRate, dt);
    this.shoulderBlend = damp(this.shoulderBlend, input.side, c.shoulderRate, dt);
    const under = input.roofed === true || this.beneath;
    // It sets off up with the body. Waiting until they stood, their head went up the picture first and
    // then back down past where it had been (#326).
    const sunk = input.low ?? 0;
    if (sunk !== this.wasLow) this.stays = sunk > this.wasLow;
    this.wasLow = sunk;
    const low = this.stays || under;
    spring(this.crouch, low ? 1 : 0, under ? CROUCH_RATE : low ? SINK_RATE : RISE_RATE, dt);
    spring(this.level, under ? 1 : 0, under ? CROUCH_RATE : RISE_RATE, dt);
    // The spring's exact answer after `dt`, so it looks the same at any frame rate.
    // Who runs off from someone the picture has lost is on the road again, not in a fight: the view
    // from above had a conifer fill it for twice as long.
    const still = input.still === true;
    if (input.sprinting !== true || still) this.fled = false;
    else if (this.lost[0]! > GIVE_UP) this.fled = true;
    const fights = input.fighting === true && !this.fled;
    const comes = still ? STILL_IN : FIGHT_IN;
    spring(this.fight, fights ? 1 : 0, fights ? comes : still ? STILL_OUT : FIGHT_OUT, dt);
    const past = input.fighting === true && !still ? (input.past ?? 0) : 0;
    spring(this.centre, past !== 0 ? 1 : 0, past !== 0 ? CENTRE : FIGHT_IN, dt);
    const half = Math.tan(((c.fov / 2) * Math.PI) / 180);
    // Room as the last frame asked for it: it moves with the leap, and otherwise gently.
    const { want } = this.room;
    const vx = this.going[2]!;
    const vz = this.going[3]!;
    const leap = clamp((Math.sqrt(vx * vx + vz * vz) - LEAP_FROM) / LEAP_FROM, 0, 1);
    this.room.leap[0] = leap;
    this.room.dodge[0] = clamp(this.centre[0]!, 0, 1);
    const { sprint } = this.room;
    sprint[0] = damp(sprint[0]!, input.sprinting === true ? 1 : 0, SPRINT_RATE, dt);
    // Someone who has been out of the picture for a while, and not for a dodge or a blow, is given up.
    const { gone, given } = this.room;
    const busy = past !== 0 || input.striking === true;
    this.lost[0] = busy || gone[0]! < 0.5 ? 0 : this.lost[0]! + dt;
    given[0] = damp(given[0]!, this.lost[0]! > GIVE_UP ? 1 : 0, busy ? MAKE_ROOM_FAST : 4, dt);
    const hurry = past !== 0 ? 1 : leap;
    const quick = MAKE_ROOM + (MAKE_ROOM_FAST - MAKE_ROOM) * hurry;
    // Out of the way for a leap, the player is soon back in the middle.
    const back = past === 0 ? MAKE_ROOM : input.striking ? BACK_IN : BACK_LEFT;
    const { slides } = this;
    const several = input.other ? 1 - hurry : 0;
    if (Math.abs(want[0]! - slides[0]!) > NOT_FOR_LESS * several) slides[0] = want[0]!;
    this.make(
      this.slid,
      slides[0]!,
      quick + (ROOM_FOR_SEVERAL - quick) * several,
      back + (ROOM_FOR_SEVERAL - back) * several,
      dt,
    );
    this.raise(want[1]!, past !== 0, half, dt);
    this.room.down[2] = dt;
    this.room.up[0] = this.lifted[0]!;
    this.room.tall[0] = input.foeTall ?? PLAYER_TALL;
    this.room.tall[1] = input.otherTall ?? PLAYER_TALL;
    this.make(this.out, want[2]!, quick, MAKE_ROOM, dt);
    const fight = this.fight[0]! * (1 - this.aimBlend);
    const near = c.fightDistance + (still ? STILL_OFF * this.portraitT : 0);
    this.nearest[0] = near;
    const share = near + (c.roomDistance - near) * this.out[0]!;
    const restDistance =
      (c.distance + (c.aimDistance - c.distance) * this.aimBlend) * (1 - (1 - share) * fight);
    let distance = restDistance;
    // Review captures (#211) hold the boom short, as a wall behind the player would, to judge the
    // character at the closest gameplay distance. End-to-end and dev builds only.
    if (REVIEW_HANDLES) {
      const cap = (globalThis as { __FCH_CAMERA_BOOM__?: number }).__FCH_CAMERA_BOOM__;
      if (typeof cap === 'number' && cap >= 0) distance = Math.min(distance, cap);
    }
    const centre = this.centre[0]!;
    const over =
      fight * (c.fightShoulder * (1 - centre) + PAST_BACK * centre * (1 - this.room.beside[0]!)) -
      // (Also for a player who is down, when the fight is over.)
      this.clear.by[0]! * (1 - this.aimBlend);
    const shoulderMag = c.shoulder + (c.aimShoulder - c.shoulder) * this.aimBlend + over;
    const fov = c.fov + (c.aimFov - c.fov) * this.aimBlend;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    // The lens shift (#273): from the resting field of view, so the crosshair holds still on
    // screen as the view zooms in to aim. A view offset (not a hand-made matrix), so three.js
    // keeps it through every later `updateProjectionMatrix` and in the inverse used by rays.
    const across = (over * this.shoulderBlend) / (restDistance * half * this.aspect);
    const fightPitch = c.fightPitch + (still ? STILL_OVER * (1 - this.portraitT) : 0);
    const up = Math.tan(c.aimTilt - c.viewPitch - fightPitch * fight) / half;
    this.lensSide = across + this.slid[0]! * fight;
    this.tip(
      up + (this.lifted[0]! - this.room.down[0]!) * fight,
      half,
      input.aiming || this.aimBlend > 0.01,
      dt,
    );
    // Down (#393), the camera looks straight at the body (the aim below), so the lens shift goes
    // as the aim comes onto it: left in place, it carried the body off the screen's edge for the
    // first frames down (the fight's shift easing out; the combat lane's film c, 18 frames).
    this.applyLensShift(1 - downed);

    // Pivot above the feet; right vector and look direction (see camera-rig.ts).
    const px = input.focus.x;
    // In the open it goes down as far as the head does; only under a roof all the way (#326).
    const open = Math.max(c.crouchPivotHeight, c.pivotHeight - HEAD_SINKS);
    const sunken = open + (c.crouchPivotHeight - open) * Math.min(1, Math.max(0, this.level[0]!));
    const pivotHeight = c.pivotHeight + (sunken - c.pivotHeight) * this.crouch[0]!;
    const py = input.focus.y + pivotHeight;
    const pz = input.focus.z;
    // The boom orbits the pivot at the look plus `viewPitch`; the camera looks along the look
    // plus `aimTilt` (the same on the landscape rig, where both are 0).
    const viewPitch = c.viewPitch + fightPitch * fight;
    // In a fight the view never looks above level (#393: looking up, the camera sank under the
    // player's chest and saw the sky, the foe out of view). Eased with the fight itself.
    spring(this.levelled, fights && !input.aiming ? 1 : 0, FIGHT_LEVEL_RATE, dt);
    const look = input.pitch - this.levelled[0]! * Math.max(0, input.pitch - FIGHT_LOOK_UP);
    // Under a roof the whole view tilts up until the boom is level, or its edge would push the
    // camera onto their head.
    const lift = Math.max(0, -(look + viewPitch)) * this.level[0]!;
    const pitch = clamp(look + viewPitch + lift, -MAX_PITCH, MAX_PITCH);
    // The same number when the two tilts match (the landscape rig): reused rather than computed
    // again, because a second double handed to the camera's rotation was boxed on the heap every
    // frame (about 16 B a frame since #273; measured in #277). The upright rig still pays it.
    const aim =
      c.aimTilt === viewPitch ? pitch : clamp(look + c.aimTilt + lift, -MAX_PITCH, MAX_PITCH);
    const sinYaw = Math.sin(input.yaw);
    const cosYaw = Math.cos(input.yaw);
    const cosPitch = Math.cos(pitch);
    const rx = cosYaw;
    const rz = -sinYaw;
    const lx = -sinYaw * cosPitch;
    const ly = Math.sin(pitch);
    const lz = -cosYaw * cosPitch;

    // Sweep from the pivot (inside the character, always clear) out to the shoulder first, then
    // back along the boom, so walls beside the player also pull the camera in.
    const shoulder = shoulderMag * this.shoulderBlend;
    const side = Math.sign(shoulder);
    const sideLen = Math.abs(shoulder);
    let sideAllowed = sideLen;
    if (collider && sideLen > 1e-6) {
      const hit = collider.sweepSphere(
        px,
        py,
        pz,
        rx * side,
        0,
        rz * side,
        sideLen,
        c.collisionRadius,
      );
      if (hit !== null) sideAllowed = Math.min(sideLen, Math.max(0, hit));
    }
    const sx = px + rx * side * sideAllowed;
    const sz = pz + rz * side * sideAllowed;

    let allowed = distance;
    if (distance < 1e-6) {
      allowed = 0;
    } else if (collider) {
      const hit = collider.sweepSphere(sx, py, sz, -lx, -ly, -lz, distance, c.collisionRadius);
      if (hit !== null) allowed = Math.min(distance, Math.max(c.minDistance, hit));
    }
    // Out from under a roof and standing up, the view stays low until it can rise to the standing
    // one without meeting what they crawled under, unless it is itself cut short.
    this.beneath = false;
    if (collider && this.level[0]! > 0.01 && allowed === distance && distance > 1e-6) {
      const high = clamp(look + viewPitch, -MAX_PITCH, MAX_PITCH);
      for (let k = 1; k <= RISE_STEPS && !this.beneath; k++) {
        const t = k / RISE_STEPS;
        const up = Math.min(high, 0) * t + Math.max(high, 0);
        const flat = Math.cos(up);
        this.beneath =
          collider.sweepSphere(
            sx,
            input.focus.y + c.crouchPivotHeight + (c.pivotHeight - c.crouchPivotHeight) * t,
            sz,
            sinYaw * flat,
            -Math.sin(up),
            cosYaw * flat,
            distance,
            c.collisionRadius,
          ) !== null;
      }
    }
    // Going back to make room has its own ease (`make`).
    const pushOut = c.pushOutRate + (MAKE_ROOM_FAST - c.pushOutRate) * hurry * fight;
    this.currentDistance = Math.min(
      allowed,
      smoothDistance(this.currentDistance, allowed, dt, c.pullInRate, pushOut),
    );
    // Thin scenery (#277): no pull-in, only an eased step out of a trunk the camera would sit in.
    // Asked at the solid distance, so the answer holds while the camera stands in front of it.
    let thinTarget = restDistance;
    // (Nor for that in a fight: what stands there fades.)
    if (collider?.thinEntry && this.currentDistance > 1e-6 && !(still && fights)) {
      const thin = this.thin;
      if (collider.thinEntry(sx, py, sz, -lx, -ly, -lz, this.currentDistance, THIN_MARGIN, thin))
        thinTarget = Math.max(c.minDistance, thin[0]!);
    }
    // Eased only while it holds the boom shorter than the solid distance; otherwise it does not
    // show, and follows at once (the rig growing as the phone turns, or the first frame).
    const thinCap = this.thin[1]!;
    const binding = thinTarget < this.currentDistance || thinCap < this.currentDistance;
    // Written out rather than `smoothDistance`: one more non-inlined call returning a double
    // would box it on the heap every frame (frame-allocations test).
    const cap = binding
      ? thinCap + (thinTarget - thinCap) * (1 - Math.exp(-THIN_EASE_RATE * dt))
      : thinTarget;
    this.thin[1] = cap;
    const boom = Math.min(this.currentDistance, cap);
    this.thin[2] = boom;
    // How far the boom is extended (1 = full rig, 0 = at minDistance): pulled in, the pivot comes
    // down and the shoulder offset closes (see `closePivotHeight`), both towards the character,
    // inside the space the sweeps above found clear.
    const reach = clamp(
      (boom - c.minDistance) / Math.max(1e-6, restDistance - c.minDistance),
      0,
      1,
    );
    const pivotY =
      input.focus.y + c.closePivotHeight + (c.pivotHeight - c.closePivotHeight) * reach;
    const shoulderK = c.closeShoulderScale + (1 - c.closeShoulderScale) * reach;
    const pos = this.result;
    pos.x = px + (sx - px) * shoulderK - lx * boom;
    pos.y = Math.min(py, pivotY) - ly * boom;
    pos.z = pz + (sz - pz) * shoulderK - lz * boom;

    // Never inside the player (#254): out of the capsule round the body's axis, away from its
    // nearest point, or straight back along the view if the camera is on the axis.
    const axisY = input.focus.y + clamp(pos.y - input.focus.y, 0, c.bodyTop);
    const ox = pos.x - input.focus.x;
    const oy = pos.y - axisY;
    const oz = pos.z - input.focus.z;
    const away = Math.sqrt(ox * ox + oy * oy + oz * oz); // not Math.hypot: it allocates (frame-allocations test)
    if (away < c.bodyClearance) {
      if (away > 1e-4) {
        const k = c.bodyClearance / away;
        pos.x = input.focus.x + ox * k;
        pos.y = axisY + oy * k;
        pos.z = input.focus.z + oz * k;
      } else {
        const flat = Math.max(Math.sqrt(lx * lx + lz * lz), 1e-6);
        pos.x = input.focus.x - (lx / flat) * c.bodyClearance;
        pos.z = input.focus.z - (lz / flat) * c.bodyClearance;
      }
    }

    // Keep clear of the ground under the camera. Cast down from pivot height so
    // canopies above the player never count as "ground".
    if (collider) {
      const topY = Math.max(pos.y, py);
      const reach = topY - pos.y + c.groundClearance;
      const down = collider.castRay(pos.x, topY, pos.z, 0, -1, 0, reach);
      if (down !== null && down > 1e-4) {
        pos.y = Math.max(pos.y, topY - down + c.groundClearance);
      } else if (down !== null) {
        // The ray starts inside a solid (a rock or a log leaning over the camera): that is not
        // ground, and taking it as ground lifted the camera to pivot height over the player's
        // head (#277). Look down from the camera itself instead.
        const near = collider.castRay(pos.x, pos.y, pos.z, 0, -1, 0, c.groundClearance);
        if (near !== null && near > 1e-4) pos.y = Math.max(pos.y, pos.y - near + c.groundClearance);
      }
    }

    this.camera.position.set(pos.x, pos.y, pos.z);
    // Looking along the look pitch plus `aimTilt` (#273): Euler angles, without lookAt's matrix →
    // quaternion → Euler round trip each frame. The boom (lx, ly, lz) is steeper; the lens shift
    // keeps the pivot at the middle of the screen.
    this.camera.rotation.set(aim, input.yaw, 0);
    const foe = input.fighting === true && !still ? (input.foe ?? null) : null;
    if (foe) this.lead(foe, input.focus, dt);
    else this.going.fill(0);
    const buttons = this.shoulderBlend < 0 ? -1 : 1;
    if (foe) {
      const { from } = this.room;
      from[0] = pos.x;
      from[1] = pos.y;
      from[2] = pos.z;
      from[3] = sinYaw;
      from[4] = cosYaw;
      from[5] = Math.sin(aim);
      from[6] = Math.cos(aim);
      from[7] = half;
      from[8] = half * this.aspect;
      from[9] = across;
      from[10] = up;
    }
    this.room.look(
      buttons,
      input.body ?? input.focus,
      foe && this.ahead,
      input.other ?? null,
      this.thumbs,
    );
    if (foe) {
      want[0]! *= buttons;
      // From how far too near they are, to how far along its way out the camera should be.
      const way = c.distance * (c.roomDistance - c.fightDistance);
      want[2] = clamp(this.out[0]! + want[2]! / (way * cosPitch), 0, 1);
    }
    // Down (#393): wherever the boom put it (above the ground, clear of trunks, pulled in or
    // not), the camera looks at the body, so it is always in view, seen from above; going down
    // and waking, the aim turns between the look and the body as the lens shift goes.
    if (downed > 0) {
      this.upright.copy(this.camera.quaternion);
      this.camera.lookAt(input.focus.x, input.focus.y + DOWNED_BODY_HEIGHT, input.focus.z);
      if (downed < 1) {
        this.onBody.copy(this.camera.quaternion);
        // Going down, the aim turns at least as far as keeps the body well inside the picture (a
        // look tilted up at the sky, a fight's framing far to the side), and never back.
        if (input.downed) this.lookBefore(input.focus);
        let turn = input.downed ? Math.max(downed, this.aimAhead) : downed;
        if (input.downed && !this.bodyInView(input.focus, turn)) {
          let lo = turn;
          let hi = 1;
          for (let i = 0; i < 8; i++) {
            const mid = (lo + hi) / 2;
            if (this.bodyInView(input.focus, mid)) hi = mid;
            else lo = mid;
          }
          turn = hi;
        }
        this.aimAhead = input.downed ? turn : 0;
        this.applyLensShift(1 - turn);
        this.camera.quaternion.slerpQuaternions(this.upright, this.onBody, turn);
      }
    }
    if (downed === 0 || downed === 1) this.aimAhead = 0;
    return pos;
  }

  /**
   * Keep the projection's view offset at `lensShift` (in units where the screen is 2 high). Also
   * puts it back after something else cleared it (review captures pose a centred camera).
   *
   * `setViewOffset` sets the camera's aspect to `fullWidth / fullHeight`, so the full and view
   * sizes carry the real aspect ratio (2·aspect wide, 2 high). A square size would squash the
   * picture sideways on a phone held upright (the supervisor's review of #276). A new aspect
   * (`setAspect`) re-applies it.
   */
  private applyLensShift(share = 1 - this.downEase()): void {
    const s = this.lensShift * share;
    const side = -this.lensSide * this.aspect * share;
    const view = this.camera.view;
    if (Math.abs(s) < 1e-6 && Math.abs(side) < 1e-6) {
      if (view?.enabled) this.camera.clearViewOffset();
      return;
    }
    const aspect = this.aspect;
    const width = 2 * aspect;
    if (
      view?.enabled &&
      Math.abs(view.offsetY - s) < 1e-6 &&
      Math.abs(view.offsetX - side) < 1e-6 &&
      Math.abs(view.fullWidth - width) < 1e-9 &&
      this.camera.aspect === aspect
    )
      return;
    this.camera.setViewOffset(width, 2, side, s, width, 2);
  }

  /**
   * Current distance from the shoulder point back to the camera. At `minDistance` the boom is
   * fully blocked: the camera holds there rather than entering the character's head.
   */
  get boomLength(): number {
    return this.thin[2]!;
  }

  /** How far each of the helpers has moved the view by now, for measuring (#484; debug builds). */
  get moved(): Record<string, number> {
    return {
      view: this.fight[0]!,
      slid: this.slid[0]!,
      up: this.lifted[0]! - this.room.down[0]!,
      out: this.out[0]!,
      centre: this.centre[0]!,
      clear: this.clear.by[0]!,
      boom: this.thin[2]!,
      solid: this.currentDistance,
      shoulder: this.shoulderBlend,
      level: this.levelled[0]!,
    };
  }

  get aimAmount(): number {
    return this.aimBlend;
  }
}
