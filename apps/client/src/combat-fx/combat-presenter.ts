/**
 * Combat presentation (#40): turns the authority's combat events into what the player sees and
 * feels. It never decides an outcome: damage, blocks, parries and defeats come from the sim
 * (`ENTITY_DAMAGED`, `ATTACK_PARRIED`, `ATTACK_STARTED`, `ENTITY_DEFEATED`), and the fighters'
 * combat actions (attack, block, dodge, stagger, defeated) animate from the snapshot.
 *
 * Every gore decision goes through `resolveGoreTreatment` with the fighter's own rules: a
 * player's `gore-policy` (by age band) or a creature's `gore-profile`. Nothing here reads an age
 * band or a content id; it shows exactly the treatment it is given.
 *
 * Everything drawn is pooled and allocated at load: particles (blood, sparks, embers), ground
 * decals (splats, pools), wound caps and a few severed pieces. `warmUpExtras` shows the game's
 * shader warm-up one of everything (faded bodies and severed pieces included), so no program
 * compiles mid-play.
 */
import { DEFAULT_COMBAT } from '@fch/sim';
import { PLAYER_HEIGHT } from './swing-aim';
import { blowSound, type CombatFeedbackDef } from '@fch/content';
import type { EntityId, HitLocation, SimEvent } from '@fch/protocol';
import {
  AdditiveBlending,
  type Bone,
  type Camera,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { CharacterView } from '../characters/character-view';
import { stickToBones } from '../characters/stick-reach';
import { setLampCeiling } from '../engine/look/lamp-ceiling';
import { setGhostRim } from '../characters/ghost-rim';
import type { CharacterRig } from '../characters/rigs';
import type { Strike } from '../characters/swing-layer';
import { asBlood } from './blood-surface';
import { DecalPool } from './decals';
import { dropTexture, mistTexture, splatTextures, woundNormalTexture } from './fx-textures';
import {
  type BodyTreatment,
  type GoreEvent,
  type GoreRules,
  type GoreSettings,
  hitSeverity,
  resolveGoreTreatment,
} from './gore-treatment';
import {
  impactFeel,
  type ImpactSettings,
  nudgeAt,
  SHAKE_SECONDS,
  shakeOffset,
} from './impact-feel';
import { ParticlePool } from './particles';
import type { Footprint } from '../engine/contact-shadows';
import { FlyingPiece } from './flying-piece';
import { buildSeveredPiece, findBone } from './severed-parts';
import type { Blows } from './fighters';
import type { Announced, BlowKind } from './swing-for';
import { sampleTrail, SwingTrail, trailMaterial } from './swing-trail';

/** A fighter's gore rules and colours (from its policy or profile). */
export interface FighterGore {
  readonly rules: GoreRules;
  readonly bloodColor: string;
  readonly woundColor: string;
  /** Blood in the air at LIGHT and FULL blood (#251); absent: `bloodColor`. */
  readonly sprayColor?: string;
  /** Share of droplets thrown back out of the entry at LIGHT and FULL blood (#251). */
  readonly entrySplash?: number;
}

/** What the presenter needs of a drawn fighter. */
export interface PresentedFighter {
  /** Placed at the fighter's position each frame. */
  readonly root: Object3D;
  readonly character: CharacterView | null;
  readonly rig: CharacterRig | null;
  readonly gore: FighterGore;
  readonly healthMax: number;
  /** How blows with and on it sound (#487); absent: as on a creature of flesh. */
  readonly blows?: Blows;
  /** The authority shows it down (`DEFEATED`); when it is up again its treatment is undone. */
  readonly defeated: boolean;
  /**
   * Down but still revivable (a player whose bleed-out is running): its body fades only a little.
   * Absent or false: dead, and its body fades deep.
   */
  readonly revivable?: boolean;
}

export interface CombatPresenterOptions {
  /**
   * The scene colour an unlit effect needs to show `hex` on the screen, through the post stack's
   * exposure, tone mapping and grade (#251). Absent: `hex` as it is. Asked once per colour.
   */
  screenColor?(hex: string): Color;
  /** The drawn fighter for an entity, or null when it is not drawn. */
  fighter(id: EntityId): PresentedFighter | null;
  /** Play a sound (content id) at a place in the world, now. */
  sound?: (id: string, at: Vector3, gain: number) => void;
  /** What an attack sounds like where it lands (#487): `ATTACK_STARTED`'s `move` and `step`. */
  blowFor?: (move: string | undefined, step: number | undefined) => BlowKind | undefined;
  /** Everyone drawn as a fighter: whoever of them is down is shown so, told of it or not. */
  fighterIds?: () => Iterable<EntityId>;
  /** The local player's entity. */
  localId(): EntityId | undefined;
  /** Terrain height (NaN before the world loads). */
  groundAt(x: number, z: number): number;
  settings(): GoreSettings & ImpactSettings;
  /** Give new objects the scene's look (its fog), as everything else in the world has. */
  applyLook?: (root: Object3D) => void;
  /** Where the local player's cut-away overlay goes (none in tests). */
  overlayParent?: HTMLElement | null;
  /** Randomness for spread (presentation only; the sim's RNG is never used here). */
  random?: () => number;
  /**
   * How readable feedback is on a small screen (#251, the `combat-feedback` content): sizes in
   * screen space, the block flash, the downed body's rim and the block's nudge. Absent: effects at
   * their world size only, no flash, no rim, no nudge floor.
   */
  feedback?: CombatFeedback;
  /** The swing to draw for `ATTACK_STARTED`'s `move` and `step` (#310), when content names one. */
  swingFor?: (
    move: string | undefined,
    step: number,
  ) => { motion: string; flat: boolean } | undefined;
  /** Whether `ATTACK_STARTED`'s `move` can take a part off (#310). Absent: every one can. */
  seversWith?: (move: string | undefined) => boolean;
  /** How that attack sweeps, to draw it onto what it is about to hit (`strikeFor`). */
  strikeFor?: (e: Announced) => Strike | undefined;
}

/** What the presenter reads of the `combat-feedback` content. */
export type CombatFeedback = Omit<CombatFeedbackDef, 'id'>;

/** Agent's choice, tuned by eye. */
/** A flat swing passes at this height, whoever ducks under it (m above the feet, #333). */
const FLAT_HEIGHT = DEFAULT_COMBAT.flatHeightFraction * PLAYER_HEIGHT;
const FADE_DELAY = 0.5;
const FADE_SECONDS = 1.1;
/** One seen standing is given this long (s) for the word of the blow that put it down. */
const WORD_COMES = 0.5;
/**
 * How far a faded body fades (#296 round 12 review: at 0.22 a downed teammate read as a head and a
 * faint outline, and nobody saves what they cannot see). A body that can still be revived stays
 * nearly solid; a dead one keeps the deep fade.
 */
const FADE_FLOOR = 0.22;
const REVIVABLE_FADE_FLOOR = 0.88;
const CUT_AWAY_HOLD = 1.4;
const SPURT_SECONDS = 1.3;
const MAX_PIECES = 8;
const PIECE_LIFE = 40;
/**
 * A severed part goes off flat, the way of the blow (m/s), and hardly up: thrown up it rose over the
 * head and hung there for the better part of a second like a balloon (#372).
 */
const THROWN = 3.2;
const THROWN_UP = 0.9;
const DROP_SPEED = 3.2;
/** Blood on the ground against its colour: a little lighter, as the ground shows through it (#310). */
const GROUND_SHADE = 1.5;
/** A torch at arm's length lights it no further: brighter, its red washed out to pink (#310). */
const GROUND_LAMP = 12;
/** A pool comes out from under a body once it has fallen, and goes on spreading (s). */
const POOL_AFTER = 0.9;
const POOL_SPREADS = 9;
/**
 * A wound's spray: a short cone (half-angle, rad) glancing off the struck surface, droplets that live
 * at most `DROP_LIFE` s (a quick, readable impact, not a shower), and a mist puff at the wound.
 */
const SPRAY_CONE = 0.42;
/**
 * The cone's axis: this much on along the blow, this much swept sideways round the body, this
 * much up. It leaves from the wound, `FLANK` m towards the sweep: so its widest drop just clears the
 * body instead of crossing it. (At 10 cm a punch to the chin bled beside the neck.)
 */
const GLANCE_ON = 0.6;
const GLANCE_SIDE = 0.8;
const GLANCE_UP = 0.35;
/**
 * From a wound on the far side of the body it leaves this much back towards who struck, and for the rest
 * sideways: on along the blow it came out through the body, and lay over its back like stickers.
 */
const GLANCE_BACK = 0.25;
const FLANK = 0.04;
/**
 * Adult blood that has to read on a phone (#251, LIGHT and FULL blood only). Mostly small round
 * drops and a few short streaks, each from its own point near the wound and a moment after the
 * blow (so the hit flash comes first), at speeds spread about 3x, arcing down. How many, their
 * floors, streaks and shades are content (`combat-feedback.adultDrops`); without it, two per
 * droplet at the level's floor.
 */
const VIVID_CONE = 0.6;
const VIVID_DELAY = [0.012, 0.06] as const;
const VIVID_LIFE = [0.35, 0.6] as const;
const VIVID_SCATTER = 0.08;
/**
 * The entry splash: back out toward the attacker, up, and out to the swing's side, so it clears
 * the struck body's silhouette from the attacker's camera. A little slower than the exit.
 */
const SPLASH_BACK = 0.55;
const SPLASH_UP = 0.55;
const SPLASH_SIDE = 0.6;
const SPLASH_SPEED = 0.85;
const DROP_LIFE = 0.35;
const MIST_LIFE = 0.3;
/** Droplets in the air: a little greyer than the profile's colour, so they never read pink. */
const AIR_DESATURATE = 0.3;
/** At most this many droplets of a spray leave a mark on the ground. */
const MAX_DROP_DECALS = 3;
/**
 * How far in front of the hit bone the body's surface is (m), at scale 1: blood starts on the
 * skin facing the blow, not inside the body or in the air before it.
 */
const SURFACE_DEPTH: Readonly<Record<HitLocation, number>> = {
  HEAD: 0.09,
  TORSO: 0.12,
  LEGS: 0.07,
};

/** With its hips this low a body struck down has come to lie (m)... */
const LIES = 0.3;
/** ...and this long after it has, however it is drawn (s). */
const FALLEN = 1.2;

interface BodyState {
  treatment: BodyTreatment;
  t: number;
  /** Its pool, until that shows; -1 without one. */
  pool: number;
  /** Taken from its state, over already: no blow was seen to put it down. */
  found?: boolean;
  /** It stood when it was struck down, and has yet to come to lie (#487: that is heard). */
  falls?: boolean;
}

interface Spurt {
  id: EntityId;
  bone: Bone;
  color: Color;
  /** The droplets' smallest on-screen size (by the blood level shown). */
  minPx: number;
  t: number;
}

const scratch = new Vector3();
const scratch2 = new Vector3();
const dir = new Vector3();
const coneAxis = new Vector3();
const coneSide = new Vector3();
const coneUp = new Vector3();
const drop = new Vector3();
const shade = new Color();
const splashAxis = new Vector3();
const splashSide = new Vector3();
const splashUp = new Vector3();

/** Who struck, for the events a landing blow brings; null for any other event. */
function blowFrom(e: SimEvent): EntityId | null {
  switch (e.type) {
    case 'ENTITY_DAMAGED':
    case 'ENTITY_STAGGERED':
    case 'ATTACK_PARRIED':
    case 'ATTACK_EVADED':
    case 'ENTITY_DEFEATED':
      return e.sourceId;
    default:
      return null;
  }
}

/** A blow the sim has landed and the drawn weapon has not. */
interface Waiting {
  readonly event: SimEvent;
  /** Whom it hurts. */
  readonly on: EntityId | null;
  age: number;
  /** The swing it belongs to: by now its holder may be drawn in the next one. */
  readonly swing: number;
  /** Where the weapon was on the frame before, fist and tip. */
  readonly fist: Vector3;
  readonly tip: Vector3;
  /** Its blow was over by the time the word of it came. */
  late: boolean;
  /** Its striker was knocked out of the blow before the weapon got to them (`cutOff`). */
  cut: boolean;
  /** The weapon has been looked for on its way to them on a frame before this one. */
  looked: boolean;
  /** It came nearest them on the frame before, and has drawn away all this one. */
  gone: boolean;
}

/** The longest a landed blow waits for the drawn weapon (s). */
const MAX_WAIT = 0.2;
/** ... and for one that goes on through the body before it, the pause on that one included (s). */
const PASSES_WITHIN = 0.35;
/** A weapon this near the target's middle (m, level) is on its body. */
const TOUCHING = 0.35;
/** Even the lightest blow drives a guard this far (share of the heaviest). */
const CAUGHT = 0.55;
/** A weapon this near somebody's bones is on them (m); and one going away from here has passed them. */
const ON_THEM = 0.19;
const PASSES = 0.7;
const BRUSHES = 0.55;
/** Stopped at whom it is aimed at, it is brought the last of the way: this near (m), or so long (s). */
const NEARLY = 0.25;
const SETTLES = 0.05;
/** The places between two frames it is looked for at: it goes the better part of a metre in one. */
const BETWEEN = 4;
/** The one that fells them throws the back this much further than the heaviest they stand. */
const FELLS = 1.4;
/** A blow this soon after another finds the body still reeling (s). */
const REELS = 1;
/**
 * ... and how much further each next one moves it. The second swings back across what the first
 * left, which carries it further by itself.
 */
const REELING = [1, 1.05, 1.4];
/**
 * The same blow from the same side again, and the body gives way another way: how much of it goes
 * across, how much back, and how far the shoulders turn with it. The first is the blow's own.
 */
const WAYS = [
  { across: 0.4, back: 1, turns: 1 },
  { across: 0.1, back: 1.05, turns: 0.3 },
  { across: 0.95, back: 0.7, turns: -0.6 },
] as const;
/** From the same side: within so much of where the last one came from (rad). */
const SAME_SIDE = 0.7;
/** How deep in a body the mark of a blow sits (m from its middle): just under the skin. */
const SKIN = 0.16;
/** The part of a swing that leaves a smear, in its phases. */
const TRAIL_FROM = 0.45;
const TRAIL_TO = 2.1;
const weaponPoint = new Vector3();
const guardFrom = new Vector3();
const guardTo = new Vector3();
const travel = new Vector3();
const push = new Vector3();
const boneFrom = new Vector3();
const boneTo = new Vector3();
const core = new Vector3();
/** A body is no thicker than this round its bones (m, a person's size). */
const THICKEST = 0.36;
/** The burst is no further from the skin than this (m). */
const OFF_SKIN = 0.05;
/** Further than this from the weapon (m), a hit is not where the weapon is. */
const BY_IT = 0.04;
const onWeapon = new Vector3();
const touched = new Vector3();
/** How far `at` is from the line between `from` and `to` (m). */
function offLine(at: Vector3, from: Vector3, to: Vector3): number {
  onWeapon.subVectors(to, from);
  const along = touched.subVectors(at, from).dot(onWeapon) / (onWeapon.lengthSq() || 1);
  return touched.addScaledVector(onWeapon, -Math.min(1, Math.max(0, along))).length();
}
/** A flash clears the body it is on by this much, towards the camera (m). */
const FLASH_NEARER = 0.35;
/**
 * The flash of a wound on the far side of the body it is on is drawn over that body, or it would show
 * on whoever stands behind: from the middle, this much is the body and its pack (m). Its blood is not:
 * the body hides that until it comes out beside it.
 */
const OVER_OWN = 0.5;

/**
 * `at` on the body as it is drawn, where the stick from `fist` to `tip` is nearest: one who reels or
 * bends is not above their feet. False: there is no such body.
 */
function whereItTouches(
  target: PresentedFighter,
  fist: Vector3,
  tip: Vector3,
  at: Vector3,
): boolean {
  const trunk = target.character?.trunk;
  if (!trunk?.skin) return false;
  const away = stickToBones(trunk, fist, tip, at, core);
  if (away < 1e-3) return true;
  push.subVectors(at, core).divideScalar(away);
  // From the bones out: from the stick in, an arm or a knee held out would come first.
  trunk.skin.pose();
  trunk.skin.noArms = true;
  const out = trunk.skin.toSkin(core, push, THICKEST);
  trunk.skin.noArms = false;
  // (One bent over: the line from hips to head runs through the air, and it is the skin next to the
  // stick itself.)
  if (out > 0) at.copy(core).addScaledVector(push, out);
  trunk.skin.bring(at, out > 0 ? OFF_SKIN : 0);
  // On an arm it stops short of the trunk: then it is where the weapon is on them. (The chest behind
  // flashed, 26 cm from the stick.)
  let least = offLine(at, fist, tip);
  if (least < BY_IT) return true;
  for (let along = 0.2; along < 1.01; along += 0.2) {
    onWeapon.lerpVectors(fist, tip, along);
    touched.copy(onWeapon);
    trunk.skin.bring(touched, 0);
    const off = touched.distanceTo(onWeapon);
    if (off >= least) continue;
    least = off;
    at.copy(touched);
  }
  return true;
}

const isPlace = ({ x, y, z }: Vector3): boolean =>
  Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);

export class CombatPresenter {
  /** Blows landed by the authority whose drawn weapon is still on its way (#310). */
  private readonly waiting: Waiting[] = [];
  /** The local player's swing that the authority's newest blow of theirs is (`swingsBegun`). */
  private blowTold = 0;
  /**
   * The hit being shown is one the weapon goes on from: on its way to the one it is aimed at, or
   * already in the next swing. Neither has landed with it, and neither stops for it.
   */
  private inPassing = false;
  /**
   * The hit being shown is one the drawn weapon never got to: its striker was staggered first. It
   * shows on the skin facing the striker, without the flash, which belongs where a weapon is (#310).
   */
  private unseen = false;
  private readonly trails = new Map<EntityId, SwingTrail>();
  /** Who was hit when, and how many blows in a row that made (0: the first). */
  private readonly reeling = new Map<
    EntityId,
    { at: number; nth: number; from: number; across: number; way: number }
  >();
  private clock = 0;
  /** Where the last frame was seen from, and how much nearer to there the hit being shown is drawn (m). */
  private readonly eye = new Vector3();
  private over = 0;
  private readonly trailMaterial: MeshBasicMaterial;
  private readonly trailColor = new Color('#cfd6d8');
  readonly root = new Group();
  private readonly options: CombatPresenterOptions;
  private readonly random: () => number;
  private readonly blood: ParticlePool;
  /** Adult blood's hard-edged drops (#251, LIGHT and FULL); MINIMAL blood stays in `blood`. */
  private readonly drops: ParticlePool;
  private readonly mist: ParticlePool;
  private readonly vividMist = new Color();
  /** Blood sprays shown so far (tests and captures: droplets are gone within `DROP_LIFE`). */
  private sprays = 0;
  /** Sprays shown per fighter, so a review capture can wait for one fighter's blood. */
  private readonly bled = new Map<EntityId, number>();
  private readonly sparks: ParticlePool;
  /** The light flash where a blow meets a block or a parry (#251). */
  private readonly flash: ParticlePool;
  private readonly flashColor = new Color();
  private readonly hitFlashColor = new Color();
  private readonly hurtFlashColor = new Color();
  /** The view's height in CSS px, for effects' smallest on-screen size. */
  private screenHeight = 0;
  private readonly decals: DecalPool;
  private readonly capGeometry = new SphereGeometry(1, 12, 8);
  private readonly capNormal = woundNormalTexture();
  private readonly capMaterials = new Map<string, MeshStandardMaterial>();
  private readonly colors = new Map<string, Color>();
  private readonly ownMaterials: Material[] = [];
  private readonly bodies = new Map<EntityId, BodyState>();
  private readonly caps = new Map<EntityId, Mesh[]>();
  private readonly pieces: FlyingPiece[] = [];
  private readonly spurts: Spurt[] = [];
  private readonly sparkColor = new Color('#ffcf7a');
  private readonly emberColor = new Color('#ff7a2f');
  private shakeT = SHAKE_SECONDS;
  private shakeStrength = 0;
  /** The way the last felt blow travelled. */
  private readonly nudge = new Vector3();
  private readonly shake = { yaw: 0, pitch: 0, roll: 0 };
  private overlay: HTMLDivElement | null = null;
  private overlayT = -1;

  constructor(options: CombatPresenterOptions) {
    this.options = options;
    this.random = options.random ?? Math.random;
    const dropMap = dropTexture();
    // Blood in the air: unlit, so a droplet shows its colour whatever the light. Lit, the night's
    // grey sky reflection on a speck that small outweighs its colour (it reads as ash). The post
    // stack still tone-maps it (`toneMapped` only affects a material drawn straight to the
    // screen): adult blood asks `screenColor` for the colour that survives that (#251).
    const bloodMaterial = new MeshBasicMaterial({
      map: dropMap,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    // Adult blood's drops (#251): the same program, a nearly hard-edged dot (a drop, not a petal).
    const dropsMaterial = new MeshBasicMaterial({
      map: dropTexture(64, 0.8),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    // The mist off a wound: the same program (same map flags), thinner.
    const mistMaterial = new MeshBasicMaterial({
      map: mistTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.5,
    });
    // Sparks and embers: their own light.
    const sparkMaterial = new MeshBasicMaterial({
      map: dropMap,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    // The block's flash: a soft glow, bright enough for the bloom, on whoever is hit and
    // behind whoever stands before them; it lasts a fraction of a second. The sparks' program, another map.
    const flashMaterial = new MeshBasicMaterial({
      map: mistTexture(),
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    this.trailMaterial = trailMaterial(mistTexture());
    this.ownMaterials.push(this.trailMaterial);
    const splat = splatTextures();
    // Wet: a soft sheen and the rim's relief. Glossier, the moon's highlight washes it pale.
    const decalMaterial = new MeshStandardMaterial({
      map: splat.map,
      normalMap: splat.normalMap,
      normalScale: new Vector2(0.35, 0.35),
      transparent: true,
      depthWrite: false,
      roughness: 0.85,
      metalness: 0,
      // A flat pool at a grazing angle otherwise mirrors the pale fog and sky and reads as milk.
      envMapIntensity: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    asBlood(decalMaterial);
    setLampCeiling(decalMaterial, { knee: 0, max: GROUND_LAMP });
    this.ownMaterials.push(
      bloodMaterial,
      dropsMaterial,
      mistMaterial,
      sparkMaterial,
      flashMaterial,
      decalMaterial,
    );
    this.decals = new DecalPool(decalMaterial, {
      capacity: 48,
      groundAt: options.groundAt,
      lifeSeconds: 45,
    });
    this.blood = new ParticlePool(bloodMaterial, {
      capacity: 384,
      gravity: 9.8,
      drag: 0.55,
      fade: 'SHRINK',
      groundAt: options.groundAt,
    });
    this.drops = new ParticlePool(dropsMaterial, {
      capacity: 256,
      gravity: 9.8,
      drag: 0.7,
      fade: 'SHRINK',
      groundAt: options.groundAt,
    });
    this.mist = new ParticlePool(mistMaterial, {
      capacity: 32,
      gravity: 0.4,
      drag: 0.02,
      fade: 'PUFF',
    });
    this.sparks = new ParticlePool(sparkMaterial, {
      capacity: 160,
      gravity: 6,
      drag: 0.3,
      fade: 'DIM',
      groundAt: options.groundAt,
      bounce: 0.35,
    });
    this.flash = new ParticlePool(flashMaterial, {
      capacity: 8,
      gravity: 0,
      drag: 1,
      fade: 'FLASH',
      nearer: FLASH_NEARER,
    });
    this.flash.mesh.renderOrder = 10;
    const fb = options.feedback;
    if (fb) {
      this.flashColor.set(fb.blockFlash.color).multiplyScalar(fb.blockFlash.strength);
      this.hitFlashColor.set(fb.hitFlash.color).multiplyScalar(fb.hitFlash.strength);
      const hurt = fb.hurtFlash ?? fb.hitFlash;
      this.hurtFlashColor.set(hurt.color).multiplyScalar(hurt.strength);
      setGhostRim(fb.fadeRim);
    }
    this.root.name = 'combat-fx';
    this.blood.mesh.name = 'blood';
    this.mist.mesh.name = 'blood-mist';
    this.drops.mesh.name = 'blood-drops';
    this.flash.mesh.name = 'block-flash';
    this.decals.mesh.name = 'blood-decals';
    this.root.add(
      this.decals.mesh,
      this.mist.mesh,
      this.blood.mesh,
      this.drops.mesh,
      this.sparks.mesh,
      this.flash.mesh,
    );
    if (options.overlayParent) {
      const div = document.createElement('div');
      div.dataset.testid = 'cut-away';
      div.setAttribute('aria-hidden', 'true');
      Object.assign(div.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        background: 'radial-gradient(ellipse at center, rgba(5,6,8,0.55), rgba(5,6,8,0.97))',
        opacity: '0',
      } satisfies Partial<CSSStyleDeclaration>);
      options.overlayParent.appendChild(div);
      this.overlay = div;
    }
  }

  /** Live particle and decal counts (tests, the e2e check). */
  get stats(): {
    blood: number;
    sprays: number;
    sparks: number;
    flashes: number;
    decals: number;
    pieces: number;
  } {
    return {
      blood: this.blood.count + this.drops.count,
      sprays: this.sprays,
      sparks: this.sparks.count,
      flashes: this.flash.count,
      decals: this.decals.count,
      pieces: this.pieces.length,
    };
  }

  /** The view's height in CSS px (effects have a smallest size on the screen, #251). */
  setViewport(height: number): void {
    this.screenHeight = height > 0 ? height : 0;
  }

  /** How many times `id` has bled (tests and review captures). */
  bledCount(id: EntityId): number {
    return this.bled.get(id) ?? 0;
  }

  /** Present a batch of the authority's events. */
  handle(events: readonly SimEvent[]): void {
    for (const e of events) {
      this.note(e);
      if (!this.waits(e)) this.present(e);
    }
    for (const e of events) if (e.type === 'ENTITY_STAGGERED') this.cutOff(e.entityId);
  }

  /** Everyone's last attack, and of each hurt the attack it came from: it may be shown in the next (#487). */
  private readonly attacks = new Map<EntityId, BlowKind | undefined>();
  private readonly hurtBy = new WeakMap<SimEvent, BlowKind>();

  private note(e: SimEvent): void {
    if (e.type === 'ATTACK_STARTED')
      this.attacks.set(e.entityId, this.options.blowFor?.(e.move, e.step));
    const from = blowFrom(e);
    const by = from === null ? undefined : this.attacks.get(from);
    if (by) this.hurtBy.set(e, by);
  }

  /** The sound of a blow, by what strikes, what is struck and how hard (#487). */
  private soundOf(
    e: SimEvent,
    attacker: PresentedFighter | null,
    target: PresentedFighter,
    at: Vector3,
    how: { caught: boolean; lethal: boolean },
  ): void {
    const { sounds } = this.options.feedback ?? {};
    if (!sounds) return;
    const by = this.hurtBy.get(e);
    const strikes = by?.strikes ?? attacker?.blows?.unarmed;
    const { struck = 'FLESH', caught = 'ARMS' } = target.blows ?? {};
    const strength = how.lethal ? 'kill' : (by?.strength ?? 'light');
    const id = strikes && blowSound(sounds.blows, strikes, how.caught ? caught : struck, strength);
    if (id) this.options.sound?.(id, at, 1);
    else if (!how.caught) this.options.sound?.(sounds.blow, at, 1);
  }

  /**
   * `id` is staggered: its drawn weapon stops where it is, and goes no further round to those its blow
   * hit beyond it. Those hits are shown at once, not when its next swing begins: a flash came five
   * pictures late, a metre from the stick (#310).
   */
  private cutOff(id: EntityId): void {
    for (const w of this.waiting) if (blowFrom(w.event) === id) w.cut = true;
  }

  /**
   * A blow whose drawn weapon has not reached the target yet waits for it (#310), so everything it
   * shows lands with the weapon. What follows on the same body keeps its place behind it. The sim
   * sweeps through several bodies in a tenth of a second; the drawn weapon stops at the first and
   * goes on from there, and each of the others is hit as it gets to them.
   */
  private waits(e: SimEvent): boolean {
    const from = blowFrom(e);
    if (from === null) return false;
    const on = 'entityId' in e ? e.entityId : null;
    const by = this.options.fighter(from)?.character;
    const queued = this.waiting.some((w) => w.on === on && blowFrom(w.event) === from);
    if (!queued && !by?.striking && !(by?.swinging && by.weaponAt(1, weaponPoint))) return false;
    by?.expectHit();
    // The snapshot may say so first: the one struck does not reel before it is touched.
    if (e.type === 'ENTITY_DAMAGED')
      this.options.fighter(e.entityId)?.character?.awaitBlow(PASSES_WITHIN);
    const swing = from === this.options.localId() ? this.blowTold : (by?.swingsBegun ?? 0);
    const w: Waiting = {
      event: e,
      on,
      age: 0,
      fist: new Vector3(),
      tip: new Vector3(),
      swing,
      late: by !== undefined && by !== null && swing !== by.swingsBegun,
      cut: false,
      looked: false,
      gone: false,
    };
    by?.weaponAt(0, w.fist);
    by?.weaponAt(1, w.tip);
    this.waiting.push(w);
    return true;
  }

  private showWaiting(dt: number): void {
    const { waiting } = this;
    for (let i = 0; i < waiting.length; i++) {
      const w = waiting[i]!;
      w.age += dt;
      const coming = this.onItsWay(w);
      if (coming && !w.cut) continue;
      // Off the list before it is shown: one that throws is not tried again in every frame (#310).
      waiting.splice(i--, 1);
      try {
        if (coming || w.gone) {
          // (The weapon will not get to them now: they reel and bleed from the side it came from.)
          this.inPassing = true;
          this.unseen = true;
        } else {
          const by = this.options.fighter(blowFrom(w.event)!)?.character;
          this.inPassing = by?.swingsBegun !== w.swing || (by.striking && w.age < MAX_WAIT);
        }
        this.present(w.event);
      } finally {
        this.unseen = false;
        this.inPassing = false;
      }
    }
  }

  /**
   * Whether the weapon drawn for `w` has yet to get to the one it hurts: it is shown on the frame
   * the weapon touches them, or as it draws away from the nearest it comes.
   */
  private onItsWay(w: Waiting): boolean {
    const by = this.options.fighter(blowFrom(w.event)!)?.character;
    if (!by) return false;
    const striking = by.striking && by.swingsBegun === w.swing;
    const trunk = w.on === null ? null : this.options.fighter(w.on)?.character?.trunk;
    if (!trunk || !by.weaponAt(0, guardFrom) || !by.weaponAt(1, guardTo))
      return striking && w.age < MAX_WAIT;
    let gap = Infinity;
    let nearest = 0;
    for (let i = 0; i <= BETWEEN; i++) {
      boneFrom.lerpVectors(w.fist, guardFrom, i / BETWEEN);
      boneTo.lerpVectors(w.tip, guardTo, i / BETWEEN);
      const d = stickToBones(trunk, boneFrom, boneTo, weaponPoint, core);
      if (d >= gap) continue;
      gap = d;
      nearest = i;
    }
    w.fist.copy(guardFrom);
    w.tip.copy(guardTo);
    // On them; or the nearest it came lies within this frame: on the next it is well past.
    // (The one it is aimed at: as it stops at them. While it goes round, it may still come.)
    const at = !striking && w.on === by.aimedAt && w.swing === by.swingsBegun;
    // The word of it came once its blow was over, and the next was on its way: that one has yet to land.
    // (Told in time, a second body still waits for the stick to come round to it, in the next blow too.)
    if (w.late && w.on === by.aimedAt) return false;
    const near =
      w.swing !== by.swingsBegun ? Infinity : by.goesRound ? BRUSHES : striking ? PASSES : Infinity;
    // (Before the blow comes down it may go by the one it is aimed at, on its way up and back: it has
    // yet to come. A face flashed three frames ahead of the stick.)
    const coming = striking && w.on === by.aimedAt;
    // (Nor has it passed the next one while it stands on the first: it only gives there a little.)
    const passed = nearest < BETWEEN && gap < near && !coming && !by.staysOnHit;
    // (Nearest as the frame before ended, it has been drawn away since: shown now it would flash in
    // the air behind the weapon. A runner just come into the end of a blow was flashed half a metre
    // off it.)
    w.gone = passed && nearest === 0 && w.looked && gap >= ON_THEM;
    w.looked = true;
    if (
      (gap < ON_THEM && (!coming || by.comesDown)) ||
      (at && (gap < NEARLY || w.age > SETTLES)) ||
      passed
    )
      return false;
    if (!by.swinging || w.age >= (striking ? MAX_WAIT : PASSES_WITHIN)) return false;
    // (Cut off, it goes no further: they are shown at once.)
    if (!w.cut && (w.on !== by.aimedAt || !striking)) by.goesOnTo(trunk);
    return true;
  }

  private present(e: SimEvent): void {
    const from = blowFrom(e);
    if (from !== null && !this.inPassing) this.options.fighter(from)?.character?.landSwing();
    switch (e.type) {
      case 'ENTITY_DAMAGED':
        this.damaged(e);
        break;
      case 'ENTITY_STAGGERED':
        this.options.fighter(e.entityId)?.character?.stumble();
        break;
      case 'ATTACK_PARRIED':
        this.parried(e);
        break;
      case 'ATTACK_STARTED':
        this.attackStarted(e);
        break;
      case 'ENTITY_DEFEATED':
        this.down(e.entityId, { kind: 'DOWNED' });
        break;
      default:
        break;
    }
  }

  /** Whose last attack can take nothing off (`seversWith`). */
  private readonly blunt = new Set<EntityId>();

  /** The local player's swings are drawn from prediction; everyone else's start here. */
  private attackStarted(e: Extract<SimEvent, { type: 'ATTACK_STARTED' }>): void {
    if (this.options.seversWith?.(e.move) === false) this.blunt.add(e.entityId);
    else this.blunt.delete(e.entityId);
    const character = this.options.fighter(e.entityId)?.character;
    if (!character) return;
    const local = e.entityId === this.options.localId();
    if (local) {
      character.confirmSwing();
      this.blowTold = character.swingsBegun;
    }
    const swing = this.options.swingFor?.(e.move, e.step ?? 0);
    const strike = local ? undefined : this.options.strikeFor?.(e);
    const drawn =
      swing !== undefined &&
      (local ||
        character.startSwing({
          motion: swing.motion,
          ...(swing.flat ? { height: FLAT_HEIGHT } : {}),
          windup: e.windupMs / 1000,
          active: e.activeMs / 1000,
          recovery: e.recoveryMs / 1000,
          elapsed: 0,
          id: e.tick,
          early: false,
          ...(strike ? { strike } : {}),
        }));
    if (!drawn) character.setActionLength(e.windupMs + e.activeMs + e.recoveryMs);
  }

  private damaged(e: Extract<SimEvent, { type: 'ENTITY_DAMAGED' }>): void {
    const target = this.options.fighter(e.entityId);
    if (!target) return;
    const attacker = e.sourceId === null ? null : this.options.fighter(e.sourceId);
    const settings = this.options.settings();
    const event: GoreEvent = {
      kind: 'HIT',
      damage: e.amount,
      healthMax: target.healthMax,
      hitLocation: e.hitLocation ?? 'TORSO',
      damageType: e.damageType ?? 'PHYSICAL',
      blocked: e.blocked === true,
      lethal: e.health !== undefined && e.health <= 0,
      severs: e.sourceId === null || !this.blunt.has(e.sourceId),
    };
    const t = resolveGoreTreatment(target.gore.rules, settings, event);
    const at = this.hitPoint(target, event.hitLocation, attacker);
    this.over = this.overOwn(target, at);
    this.blowDirection(target, attacker, dir);
    // (Whoever is struck down falls that way, #326.)
    if (!event.blocked) target.root.userData.blow = { x: dir.x, z: dir.z };
    const severity = hitSeverity(e.amount, target.healthMax);
    const fb = this.options.feedback;
    if (event.blocked) {
      this.onGuard(target, attacker, at);
      target.character?.caught(CAUGHT + (1 - CAUGHT) * severity);
    }
    if (t.sparks > 0) {
      this.burst(this.sparks, at, dir, t.sparks, this.sparkColor, 4.5, 0.012, fb?.sparkMinPx);
      if (!this.unseen) this.flashAt(at);
    }
    if (t.embers > 0) this.burst(this.sparks, at, dir, t.embers, this.emberColor, 2.2, 0.02);
    if (event.blocked || e.amount > 0)
      this.soundOf(e, attacker, target, at, { caught: event.blocked, lethal: event.lethal });
    // A blow that lands flashes small and pale at the wound, whatever the blood (#251).
    // One the player takes is told apart from one they give: both may land in one picture (#310).
    if (!event.blocked && e.amount > 0 && !this.unseen) {
      const mine = fb?.hurtFlash !== undefined && e.entityId === this.options.localId();
      if (mine) this.flashAt(at, fb.hurtFlash, this.hurtFlashColor);
      else this.flashAt(at, fb?.hitFlash, this.hitFlashColor);
    }
    if (t.spray > 0) {
      const minPx = t.blood === 'NONE' ? 0 : (fb?.bloodMinPx[t.blood] ?? 0);
      const mistPx = t.blood === 'NONE' ? 0 : (fb?.mistMinPx[t.blood] ?? 0);
      // LIGHT and FULL blood read on a phone (#251): the profile's air colour as it should look
      // on the screen, a share back out of the entry, drops after the flash. MINIMAL blood (a
      // teen player's, or Reduce gore) keeps its spray exactly as it was.
      const gore = target.gore;
      if (t.blood === 'LIGHT' || t.blood === 'FULL') {
        this.vividSpray(
          at,
          dir,
          t.spray,
          t.splat,
          gore.bloodColor,
          this.screenColor(gore.sprayColor ?? gore.bloodColor),
          severity,
          minPx,
          mistPx,
          gore.entrySplash ?? 0,
        );
      } else {
        this.spray(at, dir, t.spray, t.splat, gore.bloodColor, severity, minPx, mistPx);
      }
      this.bled.set(e.entityId, (this.bled.get(e.entityId) ?? 0) + 1);
    }
    this.over = 0;
    if (t.sever) this.sever(e.entityId, target, t.sever, attacker);
    if (!event.blocked && t.sever === null && e.health !== undefined && e.health > 0) {
      target.character?.flinch();
    }
    // The body gives way along the blow; a guard only rocks (#310).
    if (e.amount > 0 || event.blocked)
      this.giveWay(
        e.entityId,
        target,
        e.sourceId,
        event.blocked ? 0.25 : event.lethal && t.sever === null ? FELLS : 0.6 + 0.4 * severity,
      );
    const local = this.options.localId();
    const feel = impactFeel(
      {
        damage: e.amount,
        healthMax: target.healthMax,
        blocked: event.blocked,
        parried: false,
        local: e.entityId === local ? 'VICTIM' : e.sourceId === local ? 'ATTACKER' : 'NONE',
      },
      settings,
      this.options.feedback?.blockNudge,
    );
    // (On its way through several, the weapon stops at none of them: they do.)
    const stops = !this.inPassing && attacker?.character?.goesThrough !== true;
    this.feel(feel.hitStopMs, feel.shake, target, stops ? attacker : null);
  }

  /**
   * The struck body goes the way the weapon was going (a swing from the right knocks it left, one
   * from above folds it), and away from the attacker.
   */
  private giveWay(
    id: EntityId,
    target: PresentedFighter,
    from: EntityId | null,
    strength: number,
  ): void {
    const trail = from === null ? undefined : this.trails.get(from);
    const across = (from === null ? null : this.options.fighter(from))?.character?.sweeps ?? 0;
    const last = this.reeling.get(id);
    // Where it came from, as the struck body sees it.
    const came = Math.atan2(dir.x, dir.z) - target.root.rotation.y;
    const same =
      last?.across === across && Math.cos(came - last.from) > Math.cos(SAME_SIDE) && across !== 0;
    const way = same ? (last.way + 1) % WAYS.length : 0;
    push.copy(dir);
    let twist = 0;
    if (across !== 0) {
      // Across the attacker's view, the way the sim sweeps the blow, and a little away.
      const { across: side, back, turns } = WAYS[way]!;
      push.multiplyScalar(back);
      push.x -= dir.z * across * side;
      push.z += dir.x * across * side;
      twist = -across * turns;
    } else if (trail?.travel(travel)) {
      const flat = Math.hypot(travel.x, travel.z);
      if (-travel.y > flat) push.negate();
      else if (flat > 0.05) {
        // On its way round the weapon may already be coming back: it never pulls them closer.
        const along = (travel.x * dir.x + travel.z * dir.z) / flat;
        const back = Math.min(0, along);
        push.multiplyScalar(0.25);
        push.x += travel.x / flat - dir.x * back;
        push.z += travel.z / flat - dir.z * back;
        // Which side of the line between them it crossed from: it turns the shoulders too.
        twist = Math.sign(dir.z * travel.x - dir.x * travel.z);
      }
    }
    // Every blow that follows quickly on another moves the body further.
    const now = this.clock;
    const nth = last && now - last.at < REELS ? last.nth + 1 : 0;
    this.reeling.set(id, { at: now, nth, from: came, across, way });
    target.character?.struck(
      push.x,
      push.z,
      strength * REELING[Math.min(nth, REELING.length - 1)]!,
      twist,
    );
  }

  /** How much nearer to the camera a wound at `at` is drawn, for its own body not to hide it (m). */
  private overOwn(target: PresentedFighter, at: Vector3): number {
    const { x, z } = target.root.position;
    const ex = this.eye.x - x;
    const ez = this.eye.z - z;
    const behind = -((at.x - x) * ex + (at.z - z) * ez) / (Math.hypot(ex, ez) || 1);
    return behind > 0 ? behind + OVER_OWN * Math.abs(target.root.scale.x) : 0;
  }

  /** A brief flash at `at`, sized on the screen: a block's or parry's, or a landed hit's. */
  private flashAt(
    at: Vector3,
    flash = this.options.feedback?.blockFlash,
    color = this.flashColor,
  ): void {
    if (!flash || flash.px <= 0 || flash.strength <= 0) return;
    this.flash.spawn({
      x: at.x,
      y: at.y,
      z: at.z,
      vx: 0,
      vy: 0,
      vz: 0,
      life: flash.seconds,
      size: 0,
      stretch: 0,
      color,
      minPx: flash.px,
      nearer: this.over,
    });
  }

  private parried(e: Extract<SimEvent, { type: 'ATTACK_PARRIED' }>): void {
    const { entityId: defenderId, sourceId: attackerId } = e;
    const defender = this.options.fighter(defenderId);
    if (!defender) return;
    const attacker = this.options.fighter(attackerId);
    const at = this.hitPoint(defender, 'TORSO', attacker, true);
    this.blowDirection(defender, attacker, dir).negate();
    this.soundOf(e, attacker, defender, at, { caught: true, lethal: false });
    this.burst(
      this.sparks,
      at,
      dir,
      26,
      this.sparkColor,
      5.5,
      0.012,
      this.options.feedback?.sparkMinPx,
    );
    this.flashAt(at);
    defender.character?.caught(CAUGHT);
    const local = this.options.localId();
    const feel = impactFeel(
      {
        damage: 0,
        healthMax: defender.healthMax,
        blocked: false,
        parried: true,
        local:
          defenderId === local ? 'ATTACKER' : attackerId === local ? 'VICTIM' : ('NONE' as const),
      },
      this.options.settings(),
      this.options.feedback?.blockNudge,
    );
    this.feel(feel.hitStopMs, feel.shake, defender, attacker);
  }

  private feel(
    hitStopMs: number,
    shake: number,
    a: PresentedFighter,
    b: PresentedFighter | null,
  ): void {
    if (hitStopMs > 0) {
      a.character?.hitStop(hitStopMs);
      b?.character?.hitStop(hitStopMs);
    }
    if (shake > 0 && (this.shakeT >= SHAKE_SECONDS || shake >= this.shakeStrength)) {
      this.shakeT = 0;
      this.shakeStrength = shake;
      this.nudge.copy(dir);
    }
  }

  /** How long each fighter seen standing has been down since without a word of it (s). */
  private readonly stood = new Map<EntityId, number>();

  /**
   * Whoever is down is shown so by their own rules, whether or not the word of it came while they
   * were drawn (#326): it may have come before their figure did (still loading, a late join, back in
   * range). Then it is over already: no fall, no new pool.
   */
  private findDowned(dt: number): void {
    const ids = this.options.fighterIds?.();
    if (!ids) return;
    for (const id of ids) {
      const fighter = this.options.fighter(id);
      if (!fighter?.character) continue;
      if (!fighter.defeated) {
        this.stood.set(id, 0);
        continue;
      }
      if (this.bodies.has(id)) continue;
      const waited = (this.stood.get(id) ?? Infinity) + dt;
      this.stood.set(id, waited);
      if (waited < WORD_COMES) continue;
      const { rules } = fighter.gore;
      const { body } = resolveGoreTreatment(rules, this.options.settings(), { kind: 'DOWNED' });
      this.bodies.set(id, { treatment: body, t: FADE_DELAY + FADE_SECONDS, pool: -1, found: true });
    }
  }

  /** A fighter went down (or died): its body treatment, by its rules. */
  private down(id: EntityId, event: GoreEvent): void {
    const fighter = this.options.fighter(id);
    if (!fighter) return;
    // (The word of it comes after all: they lie there already.)
    if (this.bodies.get(id)?.found && fighter.defeated) return;
    const t = resolveGoreTreatment(fighter.gore.rules, this.options.settings(), event);
    const body: BodyState = {
      treatment: t.body,
      t: 0,
      pool: -1,
      falls: this.hipsOver(fighter) > LIES,
    };
    this.bodies.set(id, body);
    if (t.pool > 0) {
      const p = fighter.root.position;
      // The pool spreads from under the body once it has fallen.
      const color = this.groundColor(fighter.gore.bloodColor);
      const yaw = this.random() * Math.PI * 2;
      body.pool = this.decals.add(p.x, p.z, t.pool, color, yaw, POOL_SPREADS, POOL_AFTER);
    }
    if (t.body === 'CUT_AWAY' && id === this.options.localId() && this.overlay) this.overlayT = 0;
  }

  /** How high its hips are over the ground, for a body of a person's size (m). */
  private hipsOver(fighter: PresentedFighter): number {
    const { x, y, z } = fighter.root.position;
    const hips = fighter.character?.trunk?.hips.getWorldPosition(scratch);
    if (!hips) return 0;
    const ground = this.options.groundAt(hips.x, hips.z);
    const under = Number.isNaN(ground) ? this.options.groundAt(x, z) : ground;
    return (hips.y - (Number.isNaN(under) ? y : under)) / (Math.abs(fighter.root.scale.y) || 1);
  }

  /** A caught blow meets the weapon held against it, not the body behind: `at` moves there. */
  private onGuard(target: PresentedFighter, attacker: PresentedFighter | null, at: Vector3): void {
    const guard = target.character;
    if (!guard?.weaponAt(0, guardFrom) || !guard.weaponAt(1, guardTo)) return;
    if (!attacker?.character?.clawAt(weaponPoint)) weaponPoint.copy(at);
    guardTo.sub(guardFrom);
    const along = weaponPoint.sub(guardFrom).dot(guardTo) / (guardTo.lengthSq() || 1);
    at.copy(guardFrom).addScaledVector(guardTo, Math.min(0.9, Math.max(0.3, along)));
  }

  /**
   * Where on the target a blow lands (world space, into a shared scratch vector). Always a place: with
   * no sound answer from the bones, at their chest's height over where they stand (#310).
   */
  private hitPoint(
    target: PresentedFighter,
    location: HitLocation,
    attacker: PresentedFighter | null,
    guard = false,
  ): Vector3 {
    const at = this.touchPoint(target, location, attacker, guard);
    if (isPlace(at)) return at;
    for (const f of [target, attacker])
      if (f && isPlace(f.root.position)) {
        at.copy(f.root.position).y += 1.2;
        return at;
      }
    return at.set(0, 1.2, 0);
  }

  private touchPoint(
    target: PresentedFighter,
    location: HitLocation,
    attacker: PresentedFighter | null,
    guard: boolean,
  ): Vector3 {
    const bone = target.rig?.hitBones?.[location];
    const at =
      bone && target.character?.boneWorldPosition(bone, scratch2)
        ? scratch2
        : scratch2.copy(target.root.position).setY(target.root.position.y + 1.2);
    // Where the drawn weapon touches the body, when it is a swing that put it there (#310).
    const from = this.unseen ? null : attacker?.character;
    if (!guard && from?.swinging) {
      // Claws go to a place on the body themselves.
      if (from.clawAt(weaponPoint)) return at.copy(weaponPoint);
      if (from.weaponAt(0, guardFrom) && from.weaponAt(1, guardTo))
        if (whereItTouches(target, guardFrom, guardTo, at)) return at;
      let least = TOUCHING;
      const { x, z } = target.root.position;
      for (let along = 0.2; along <= 1; along += 0.1) {
        if (!from.weaponAt(along, weaponPoint)) break;
        const d = Math.hypot(weaponPoint.x - x, weaponPoint.z - z);
        if (d >= least) continue;
        least = d;
        at.copy(weaponPoint);
      }
      if (least < TOUCHING) {
        // On the body that is hit, never out by the one hitting: the fist's end of the weapon is
        // the nearest part when the two stand close.
        const skin = SKIN * Math.abs(target.root.scale.x);
        if (least > skin) {
          at.x = x + ((at.x - x) * skin) / least;
          at.z = z + ((at.z - z) * skin) / least;
        }
        return at;
      }
    }
    // On the skin facing the blow; a guarded blow meets the forearms, in front of the body.
    this.blowDirection(target, attacker, dir);
    const depth = SURFACE_DEPTH[location] * Math.abs(target.root.scale.x);
    // (A weapon that is drawn short of the body, or past it: on the side it is nearest to.)
    if (!guard && from?.swinging) {
      let least = Number.POSITIVE_INFINITY;
      for (let along = 0.2; along <= 1; along += 0.1) {
        if (!from.weaponAt(along, weaponPoint)) break;
        const x = at.x - weaponPoint.x;
        const z = at.z - weaponPoint.z;
        const d = Math.hypot(x, z);
        if (d >= least || d < 1e-3) continue;
        least = d;
        dir.set(x / d, 0, z / d);
      }
    }
    at.addScaledVector(dir, guard ? -0.32 : -depth);
    return at;
  }

  /** The direction a blow travels (attacker → target, level), into `out`. */
  private blowDirection(
    target: PresentedFighter,
    attacker: PresentedFighter | null,
    out: Vector3,
  ): Vector3 {
    if (attacker) {
      out.subVectors(target.root.position, attacker.root.position).setY(0);
    } else {
      // The target's back: it was hit from the front.
      const yaw = target.root.rotation.y;
      out.set(Math.sin(yaw), 0, Math.cos(yaw));
    }
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    return out.normalize();
  }

  private burst(
    pool: ParticlePool,
    at: Vector3,
    direction: Vector3,
    count: number,
    color: Color,
    speed: number,
    size: number,
    minPx = 0,
  ): void {
    const r = this.random;
    for (let i = 0; i < count; i++) {
      const s = speed * (0.45 + 0.75 * r());
      pool.spawn({
        x: at.x + (r() - 0.5) * 0.08,
        y: at.y + (r() - 0.5) * 0.08,
        z: at.z + (r() - 0.5) * 0.08,
        vx: (direction.x + (r() - 0.5) * 1.1) * s,
        vy: (0.35 + r() * 0.9) * s * 0.6,
        vz: (direction.z + (r() - 0.5) * 1.1) * s,
        life: 0.35 + r() * 0.6,
        size: size * (0.6 + r() * 0.9),
        stretch: 0.035,
        color,
        minPx,
      });
    }
  }

  /**
   * A wound's spray: droplets in a short cone off the struck surface's flank (on along the blow,
   * swept a little round the body the way a swing travels, and tipped up), stretched along their
   * motion and falling, a soft mist where the blow landed, and a few small marks on the ground
   * where droplets come down. `splat` is the marks' size (none at MINIMAL blood).
   */
  private spray(
    at: Vector3,
    direction: Vector3,
    count: number,
    splat: number,
    bloodHex: string,
    severity: number,
    minPx: number,
    mistPx: number,
  ): void {
    const r = this.random;
    this.sprays++;
    const air = this.airColor(bloodHex);
    this.color(bloodHex);
    // The swing's sweep: a right-handed blow travels to the attacker's left.
    coneSide.set(direction.z, 0, -direction.x);
    const ox = at.x + coneSide.x * FLANK - direction.x * 0.02;
    const oz = at.z + coneSide.z * FLANK - direction.z * 0.02;
    const on = this.over > 0 ? -GLANCE_BACK : GLANCE_ON;
    coneAxis
      .set(direction.x * on, GLANCE_UP, direction.z * on)
      .addScaledVector(coneSide, GLANCE_SIDE)
      .normalize();
    coneSide.set(-coneAxis.z, 0, coneAxis.x).normalize();
    coneUp.crossVectors(coneSide, coneAxis);
    const speed = DROP_SPEED * (0.55 + 0.45 * severity);
    const marks = splat > 0 ? Math.min(MAX_DROP_DECALS, Math.max(1, Math.round(count / 5))) : 0;
    const every = marks > 0 ? Math.max(1, Math.floor(count / marks)) : 0;
    let left = marks;
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const c = SPRAY_CONE * Math.sqrt(r());
      drop
        .copy(coneAxis)
        .multiplyScalar(Math.cos(c))
        .addScaledVector(coneSide, Math.cos(a) * Math.sin(c))
        .addScaledVector(coneUp, Math.sin(a) * Math.sin(c));
      const s = speed * (0.6 + 0.6 * r());
      const x = ox + (r() - 0.5) * 0.03;
      const y = at.y + (r() - 0.5) * 0.03;
      const z = oz + (r() - 0.5) * 0.03;
      this.blood.spawn({
        x,
        y,
        z,
        vx: drop.x * s,
        vy: drop.y * s,
        vz: drop.z * s,
        life: DROP_LIFE * (0.6 + 0.4 * r()),
        size: 0.026 + 0.016 * r(),
        stretch: 0.08,
        color: air,
        minPx,
      });
      // Where this droplet would come down (ballistic, drag ignored but for a shortened reach).
      if (left > 0 && i % every === 0) {
        left = this.markLanding(x, y, z, drop, s, splat, bloodHex) ? left - 1 : left;
      }
    }
    this.mistPuffs(ox, oz, at.y, count >= 8 ? 2 : 1, 0.14 + 0.08 * severity, air, mistPx);
  }

  /**
   * Adult blood (#251, LIGHT and FULL): `count × VIVID_DROPS` hard-edged drops in `air` (already
   * the scene colour that shows the profile's spray colour on the screen). Most are small and
   * round, a few are short streaks; each starts from its own point near the wound, a moment
   * after the blow, at speeds spread about 3x, and arcs down. The first `splash` share leaves
   * back out of the entry toward the attacker; the rest leave the far flank as the spray always
   * has. One small, darker mist puff. Ground marks stay `bloodHex`, drying darker.
   */
  private vividSpray(
    at: Vector3,
    direction: Vector3,
    count: number,
    splat: number,
    bloodHex: string,
    air: Color,
    severity: number,
    minPx: number,
    mistPx: number,
    splash: number,
  ): void {
    const r = this.random;
    this.sprays++;
    this.color(bloodHex);
    const look = this.options.feedback?.adultDrops;
    const n = count * (look?.perDroplet ?? 2);
    coneSide.set(direction.z, 0, -direction.x);
    const splashed = Math.round(n * splash);
    splashAxis
      .set(-direction.x * SPLASH_BACK, SPLASH_UP, -direction.z * SPLASH_BACK)
      .addScaledVector(coneSide, SPLASH_SIDE)
      .normalize();
    splashSide.set(-splashAxis.z, 0, splashAxis.x).normalize();
    splashUp.crossVectors(splashSide, splashAxis);
    const ex = at.x - direction.x * 0.03;
    const ez = at.z - direction.z * 0.03;
    const ox = at.x + coneSide.x * FLANK - direction.x * 0.02;
    const oz = at.z + coneSide.z * FLANK - direction.z * 0.02;
    const on = this.over > 0 ? -GLANCE_BACK : GLANCE_ON;
    coneAxis
      .set(direction.x * on, GLANCE_UP, direction.z * on)
      .addScaledVector(coneSide, GLANCE_SIDE)
      .normalize();
    coneSide.set(-coneAxis.z, 0, coneAxis.x).normalize();
    coneUp.crossVectors(coneSide, coneAxis);
    const speed = DROP_SPEED * (0.55 + 0.45 * severity);
    const marks = splat > 0 ? Math.min(MAX_DROP_DECALS, Math.max(1, Math.round(n / 8))) : 0;
    const every = marks > 0 ? Math.max(1, Math.floor(n / marks)) : 0;
    let left = marks;
    for (let i = 0; i < n; i++) {
      const back = i < splashed;
      const axis = back ? splashAxis : coneAxis;
      const side = back ? splashSide : coneSide;
      const up = back ? splashUp : coneUp;
      const a = r() * Math.PI * 2;
      const c = VIVID_CONE * Math.sqrt(r());
      drop
        .copy(axis)
        .multiplyScalar(Math.cos(c))
        .addScaledVector(side, Math.cos(a) * Math.sin(c))
        .addScaledVector(up, Math.sin(a) * Math.sin(c));
      // Speeds about 3x apart: the slow ones hang by the wound, the fast ones fly.
      const s = speed * (0.45 + 0.9 * r()) * (back ? SPLASH_SPEED : 1);
      const streak = r() < (look?.streakShare ?? 0.2);
      const k = r();
      // A streak keeps the fine floor: at the level's, stretched, it would be a fat oval.
      const big = look !== undefined && !streak && k > 1 - look.largeShare;
      // A little darker or lighter each, so overlapping drops don't merge into one patch.
      const tone = look ? look.shadeMin + (1 - look.shadeMin) * r() : 1;
      // Its own start: out along its cone (never back into the body), and up or down across it.
      const out = r() * VIVID_SCATTER * 0.3;
      const across = (r() - 0.5) * VIVID_SCATTER;
      const x = (back ? ex : ox) + axis.x * out + up.x * across;
      const y = at.y + axis.y * out + up.y * across + (r() - 0.5) * VIVID_SCATTER * 0.3;
      const z = (back ? ez : oz) + axis.z * out + up.z * across;
      this.drops.spawn({
        x,
        y,
        z,
        vx: drop.x * s,
        vy: drop.y * s,
        vz: drop.z * s,
        life: VIVID_LIFE[0] + (VIVID_LIFE[1] - VIVID_LIFE[0]) * r(),
        // Mostly small round drops; a few short streaks (the length grows with the speed).
        size: streak ? 0.018 + 0.01 * k : 0.008 + 0.016 * k * k,
        stretch: streak ? 0.03 : 0.006,
        color: shade.copy(air).multiplyScalar(tone),
        // Its own floor: fine for most, the level's for the biggest few (not confetti).
        minPx: !look || big ? minPx : look.smallMinPx + (look.smallMaxPx - look.smallMinPx) * k,
        aspect: streak ? (look?.streakAspect ?? 1) : 1,
        delay: VIVID_DELAY[0] + (VIVID_DELAY[1] - VIVID_DELAY[0]) * r(),
      });
      if (left > 0 && i % every === 0) {
        left = this.markLanding(x, y, z, drop, s, splat, bloodHex) ? left - 1 : left;
      }
    }
    this.vividMist.copy(air).multiplyScalar(0.8);
    this.mistPuffs(ox, oz, at.y, 1, 0.08 + 0.05 * severity, this.vividMist, mistPx);
  }

  /** A ground mark where a droplet from (x, y, z) at `s` along `dir` comes down; false: none. */
  private markLanding(
    x: number,
    y: number,
    z: number,
    dir: Vector3,
    s: number,
    splat: number,
    bloodHex: string,
  ): boolean {
    const r = this.random;
    const ground = this.options.groundAt(x, z);
    const h = y - ground;
    if (!(Number.isFinite(h) && h > 0)) return false;
    const vy = dir.y * s;
    const g = 9.8;
    const fall = (vy + Math.sqrt(vy * vy + 2 * g * h)) / g;
    const reach = fall * s * 0.75;
    const skew = r();
    this.decals.add(
      x + dir.x * reach,
      z + dir.z * reach,
      // Many small ones and a few large, hardly longer than wide: all of one size they lay on the
      // leaves like petals, and drawn out they are leaves (#310).
      splat * (0.045 + 0.12 * r() ** 2.5),
      this.groundColor(bloodHex),
      Math.atan2(dir.x, dir.z) + (skew - 0.5),
      0.08,
      fall,
      1 + 0.35 * ((skew * 7) % 1),
    );
    return true;
  }

  /** The mist: soft puffs where the blow landed, drifting on with it. */
  private mistPuffs(
    ox: number,
    oz: number,
    y: number,
    puffs: number,
    size: number,
    color: Color,
    mistPx: number,
  ): void {
    const r = this.random;
    for (let i = 0; i < puffs; i++) {
      this.mist.spawn({
        x: ox + coneAxis.x * 0.03,
        y: y + (r() - 0.5) * 0.04,
        z: oz + coneAxis.z * 0.03,
        vx: coneAxis.x * (0.5 + 0.4 * r()),
        vy: 0.1,
        vz: coneAxis.z * (0.5 + 0.4 * r()),
        life: MIST_LIFE * (0.8 + 0.2 * r()),
        size: size + 0.04 * r(),
        stretch: 0,
        color,
        minPx: mistPx,
      });
    }
  }
  /** The scene colour that shows `hex` on the screen (`options.screenColor`), kept per colour. */
  private screenColor(hex: string): Color {
    const key = `screen:${hex}`;
    let c = this.colors.get(key);
    if (!c) {
      c = this.options.screenColor?.(hex) ?? new Color(hex);
      this.colors.set(key, c);
    }
    return c;
  }

  /** Droplets in the air: the profile's colour, a little greyer (never pink). */
  private airColor(hex: string): Color {
    const key = `air:${hex}`;
    let c = this.colors.get(key);
    if (!c) {
      c = new Color(hex);
      const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      c.setRGB(
        c.r + (l - c.r) * AIR_DESATURATE,
        c.g + (l - c.g) * AIR_DESATURATE,
        c.b + (l - c.b) * AIR_DESATURATE,
      );
      this.colors.set(key, c);
    }
    return c;
  }

  private lastBlood = new Color('#6e0d0d');
  private groundBlood = new Color('#6e0d0d').multiplyScalar(GROUND_SHADE);

  private color(hex: string): Color {
    let c = this.colors.get(hex);
    if (!c) {
      c = new Color(hex);
      this.colors.set(hex, c);
    }
    this.lastBlood = c;
    return c;
  }

  /** Blood on the ground: dark red, never black. */
  private groundColor(hex: string): Color {
    const key = `ground:${hex}`;
    let c = this.colors.get(key);
    if (!c) {
      c = new Color(hex).multiplyScalar(GROUND_SHADE);
      this.colors.set(key, c);
    }
    return c;
  }

  private capMaterial(hex: string): MeshStandardMaterial {
    let m = this.capMaterials.get(hex);
    if (!m) {
      m = new MeshStandardMaterial({
        color: hex,
        roughness: 0.35,
        normalMap: this.capNormal,
      });
      this.capMaterials.set(hex, m);
      this.options.applyLook?.(new Mesh(this.capGeometry, m));
    }
    return m;
  }

  /** Take a part off: the piece flies, the stump gets a wound cap and spurts for a moment. */
  private sever(
    id: EntityId,
    target: PresentedFighter,
    part: keyof NonNullable<CharacterRig['severBones']>,
    attacker: PresentedFighter | null,
  ): void {
    const character = target.character;
    const names = target.rig?.severBones?.[part];
    if (!character || !names || names.length === 0) return;
    // Of a pair (arms, legs), the side nearer the blow.
    let name = names[0]!;
    if (names.length > 1 && attacker) {
      let best = Infinity;
      for (const n of names) {
        if (character.isSevered(n)) continue;
        const p = character.boneWorldPosition(n, scratch);
        const d = p ? p.distanceToSquared(attacker.root.position) : Infinity;
        if (d < best) {
          best = d;
          name = n;
        }
      }
    }
    if (character.isSevered(name)) return;
    const bone = findBone(character.body, name);
    if (!bone) return;
    const piece = buildSeveredPiece(character.body, bone);
    const wound = this.capMaterial(target.gore.woundColor);
    // As wide as this body's limbs: a small creature's wound was as wide as its chest (#310).
    const size = Math.abs(target.root.scale.x);
    if (piece) {
      const cap = new Mesh(this.capGeometry, wound);
      // A flattened cap across the cut (the bone's own axis runs along the limb).
      setCapScale(cap, size / Math.max(1e-3, piece.scale.x));
      piece.add(cap);
      this.blowDirection(target, attacker, dir);
      const r = this.random;
      this.addPiece(
        piece,
        new Vector3(
          dir.x * THROWN + (r() - 0.5),
          THROWN_UP * (0.6 + 0.4 * r()),
          dir.z * THROWN + (r() - 0.5),
        ),
        new Vector3((r() - 0.5) * 14, (r() - 0.5) * 10, (r() - 0.5) * 14),
      );
    }
    character.sever(name, scratch);
    // The stump: a cap on the parent bone where the part joined it.
    const parent = bone.parent as Bone | null;
    if (parent) {
      const cap = new Mesh(this.capGeometry, wound);
      cap.position.copy(bone.position);
      cap.quaternion.setFromUnitVectors(UP, scratch.copy(bone.position).normalize());
      setCapScale(cap, size / Math.max(1e-3, parentWorldScale(parent)));
      parent.add(cap);
      const list = this.caps.get(id) ?? [];
      list.push(cap);
      this.caps.set(id, list);
      const fb = this.options.feedback;
      const level = target.gore.rules.bloodLevel;
      this.spurts.push({
        id,
        bone: parent,
        color: this.color(target.gore.bloodColor),
        minPx: level === 'NONE' ? 0 : (fb?.bloodMinPx[level] ?? 0),
        t: 0,
      });
    }
  }

  private addPiece(group: Group, v: Vector3, spin: Vector3): void {
    if (this.pieces.length >= MAX_PIECES) this.removePiece(0);
    this.root.add(group);
    this.pieces.push(new FlyingPiece(group, v, spin));
  }

  private removePiece(i: number): void {
    const [p] = this.pieces.splice(i, 1);
    p?.group.removeFromParent();
  }

  /** The shade under each severed part. */
  addShades(shades: { add(f: Footprint): void }, out: Footprint): void {
    for (const piece of this.pieces) shades.add(piece.footprint(out, this.options.groundAt));
  }

  /** Advance every effect; call once a frame, after the fighters are drawn. */
  update(dt: number, camera: Camera): void {
    this.clock += dt;
    camera.getWorldPosition(this.eye);
    this.showWaiting(dt);
    this.updateTrails(dt);
    this.blood.update(dt, camera, this.screenHeight);
    this.mist.update(dt, camera, this.screenHeight);
    this.drops.update(dt, camera, this.screenHeight);
    this.sparks.update(dt, camera, this.screenHeight);
    this.flash.update(dt, camera, this.screenHeight);
    this.decals.update(dt);
    this.updatePieces(dt);
    this.updateSpurts(dt);
    this.updateBodies(dt);
    if (this.shakeT < SHAKE_SECONDS) this.shakeT += dt;
    if (this.overlay) {
      let o = 0;
      if (this.overlayT >= 0) {
        this.overlayT += dt;
        const t = this.overlayT;
        o = t < 0.25 ? t / 0.25 : t < 0.25 + CUT_AWAY_HOLD ? 1 : Math.max(0.55, 1 - (t - 1.65));
      }
      const s = o.toFixed(3);
      if (this.overlay.style.opacity !== s) this.overlay.style.opacity = s;
    }
  }

  /** Follow every armed fighter's strike with its smear. */
  private updateTrails(dt: number): void {
    const ids = this.options.fighterIds?.();
    if (!ids) return;
    for (const id of ids) {
      const character = this.options.fighter(id)?.character;
      const phase = character?.swing?.phase ?? 0;
      let trail = this.trails.get(id);
      const strikes = phase > TRAIL_FROM && phase < TRAIL_TO;
      // On the way round into the next blow it is as fast, and the eye needs it as much.
      const cutting = strikes || (character?.chaining === true && phase < TRAIL_TO);
      if (!trail) {
        if (!cutting) continue;
        trail = new SwingTrail(this.trailMaterial, this.trailColor);
        this.trails.set(id, trail);
        this.root.add(trail.mesh);
        this.options.applyLook?.(trail.mesh);
      }
      if (!cutting) trail.heard = false;
      if (!cutting && !trail.active) continue;
      if (cutting && character) {
        // The air is heard as the strike sets off, once a swing.
        const { sounds } = this.options.feedback ?? {};
        if (!trail.heard && strikes && phase < 0.9 && sounds && character.weaponAt(1, weaponPoint))
          this.options.sound?.(sounds.swing, weaponPoint, 1);
        trail.heard = strikes;
        sampleTrail(trail, character, dt);
      }
      trail.update(dt);
    }
  }

  private updatePieces(dt: number): void {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i]!;
      if (p.age > PIECE_LIFE) {
        this.removePiece(i);
        continue;
      }
      if (p.update(dt, this.options.groundAt, this.eye)) {
        const at = p.group.position;
        this.decals.add(at.x, at.z, 0.12, this.groundBlood, p.age * 7, 0.08);
      }
    }
  }

  private updateSpurts(dt: number): void {
    for (let i = this.spurts.length - 1; i >= 0; i--) {
      const s = this.spurts[i]!;
      s.t += dt;
      if (s.t > SPURT_SECONDS) {
        this.spurts.splice(i, 1);
        continue;
      }
      // Pulses, weakening: the heart giving out.
      const pulse = Math.max(0, Math.sin(s.t * 13)) * (1 - s.t / SPURT_SECONDS);
      if (pulse < 0.3) continue;
      s.bone.getWorldPosition(scratch);
      dir.set(this.random() - 0.5, 1.4, this.random() - 0.5).normalize();
      this.burst(this.blood, scratch, dir, 2, s.color, 2.6 * pulse, 0.016, s.minPx);
    }
  }

  private updateBodies(dt: number): void {
    this.findDowned(dt);
    for (const [id, body] of this.bodies) {
      const fighter = this.options.fighter(id);
      if (!fighter?.character) {
        this.bodies.delete(id);
        continue;
      }
      body.t += dt;
      if (body.falls && (this.hipsOver(fighter) < LIES || body.t > FALLEN)) {
        body.falls = false;
        const fall = this.options.feedback?.sounds?.fall;
        if (fall) this.options.sound?.(fall, fighter.root.position, 1);
      }
      // Where its chest comes down, not where it stood: a tall body falls more than a metre.
      if (body.pool >= 0) {
        const chest = fighter.rig?.hitBones?.TORSO;
        if (body.t >= POOL_AFTER) body.pool = -1;
        else if (chest && fighter.character.liesAt(scratch, chest))
          this.decals.moveUnseen(body.pool, scratch.x, scratch.z);
      }
      if (body.t > 0.5 && !fighter.defeated) {
        this.revive(id);
        continue;
      }
      const fade = body.treatment === 'FADE' || body.treatment === 'CUT_AWAY';
      if (!fade) continue;
      const k = Math.min(1, Math.max(0, (body.t - FADE_DELAY) / FADE_SECONDS));
      const floor = fighter.revivable === true ? REVIVABLE_FADE_FLOOR : FADE_FLOOR;
      fighter.character.setOpacity(1 - (1 - floor) * k * k * (3 - 2 * k));
      // Lying down: the ring round them never shows through the faded body (#397).
      fighter.character.setGroundDepth?.(true);
    }
  }

  /**
   * The fighter is up again (its combat action left `DEFEATED`: a revive or respawn): undo its
   * body treatment and any severing.
   */
  revive(id: EntityId): void {
    const fighter = this.options.fighter(id);
    this.bodies.delete(id);
    if (id === this.options.localId()) this.overlayT = -1;
    for (const cap of this.caps.get(id) ?? []) cap.removeFromParent();
    this.caps.delete(id);
    fighter?.character?.unsever();
    fighter?.character?.setGroundDepth?.(false);
    fighter?.character?.setOpacity(1);
  }

  /** Whether the presenter is showing a body treatment for `id`. */
  treating(id: EntityId): BodyTreatment {
    return this.bodies.get(id)?.treatment ?? 'NONE';
  }

  /** Forget an entity whose view went away. */
  forget(id: EntityId): void {
    this.bodies.delete(id);
    this.stood.delete(id);
    this.bled.delete(id);
    this.trails.get(id)?.dispose();
    this.trails.delete(id);
    this.reeling.delete(id);
    this.blunt.delete(id);
    this.caps.delete(id);
    for (let i = this.spurts.length - 1; i >= 0; i--) {
      if (this.spurts[i]!.id === id) this.spurts.splice(i, 1);
    }
  }

  /** Add this frame's camera shake to the camera (after it has been placed). */
  applyShake(camera: Camera): void {
    if (this.shakeT >= SHAKE_SECONDS) return;
    shakeOffset(this.shakeT, this.shakeStrength, this.shake);
    camera.position.addScaledVector(this.nudge, nudgeAt(this.shakeT, this.shakeStrength));
    camera.rotateY(this.shake.yaw);
    camera.rotateX(this.shake.pitch);
    camera.rotateZ(this.shake.roll);
  }

  /**
   * One of everything this can draw, for the shader warm-up: the pools showing a particle and a
   * decal, a wound cap, and severed pieces cut from `bodies` (characters the caller made for the
   * warm-up). Call `done` afterwards.
   */
  warmUpExtras(
    bodies: readonly CharacterView[],
    rig: CharacterRig | null,
  ): {
    objects: Object3D[];
    done(): void;
  } {
    const objects: Object3D[] = [];
    const p = new Vector3(0, -1000, 0);
    this.blood.spawn({ ...SPAWN_AT(p), color: this.lastBlood });
    this.mist.spawn({ ...SPAWN_AT(p), color: this.lastBlood });
    this.mist.mesh.count = 1;
    this.drops.spawn({ ...SPAWN_AT(p), color: this.lastBlood });
    this.drops.mesh.count = 1;
    this.sparks.spawn({ ...SPAWN_AT(p), color: this.sparkColor });
    this.flash.spawn({ ...SPAWN_AT(p), color: this.flashColor });
    this.blood.mesh.count = 1;
    this.sparks.mesh.count = 1;
    this.flash.mesh.count = 1;
    objects.push(new Mesh(this.capGeometry, this.capMaterial('#4a0a0c')));
    for (const body of bodies) {
      for (const names of Object.values(rig?.severBones ?? {})) {
        const bone = findBone(body.body, names[0]!);
        const piece = bone ? buildSeveredPiece(body.body, bone) : null;
        if (piece) objects.push(piece);
      }
    }
    return {
      objects,
      done: () => {
        this.blood.clear();
        this.mist.clear();
        this.drops.clear();
        this.sparks.clear();
        this.flash.clear();
      },
    };
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const t of this.trails.values()) t.dispose();
    this.trails.clear();
    for (const p of this.pieces) p.group.removeFromParent();
    this.pieces.length = 0;
    for (const caps of this.caps.values()) for (const c of caps) c.removeFromParent();
    this.caps.clear();
    this.blood.dispose();
    this.mist.dispose();
    this.drops.dispose();
    this.sparks.dispose();
    this.flash.dispose();
    this.decals.dispose();
    this.capGeometry.dispose();
    this.capNormal.dispose();
    for (const m of this.capMaterials.values()) m.dispose();
    for (const m of this.ownMaterials) m.dispose();
    this.overlay?.remove();
    this.overlay = null;
  }
}

function SPAWN_AT(p: Vector3) {
  return { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 60, size: 0.02, stretch: 0 };
}

/** Wound caps: radius across the cut, and how deep they bulge (m). */
const CAP_RADIUS = 0.045;
const CAP_DEPTH = 0.02;
const UP = new Vector3(0, 1, 0);

function setCapScale(cap: Object3D, k: number): void {
  cap.scale.set(CAP_RADIUS * k, CAP_DEPTH * k, CAP_RADIUS * k);
}

function parentWorldScale(bone: Object3D): number {
  bone.updateWorldMatrix(true, false);
  return scratch.setFromMatrixScale(bone.matrixWorld).x;
}
