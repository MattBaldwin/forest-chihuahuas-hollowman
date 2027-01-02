import { DEFAULT_MOVEMENT } from '@fch/sim';
import {
  Bone,
  Euler,
  MathUtils,
  type Matrix4Tuple,
  type Object3D,
  PropertyBinding,
  Quaternion,
  Vector2,
  Vector3,
} from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';
import { Aside } from './aside';
import { Carry } from './carry';
import { Ease, type EasyArm } from './ease';
import { GoingOver } from './going-over';
import { Leaping } from './leaping';
import { blowOn, ducks, fallen, fights, felled, strikes, twisted } from './fighting';
import { Lying, type LyingArm } from './lying';
import { underfoot as terrain } from './footing';
import { standingHeight } from '../../characters/standing-height';
import { level, type Runner, Scurry } from './scurry';
import type { Rising } from './rising';
import { StickClear } from './stick-clear';
import { Spring } from './spring';
import { LANDS, Toppling } from './toppling';

/** Heel and ball of a foot, in its bone's own space: what it stands on. */
export type Sole = readonly [heel: Vector3, ball: Vector3];

/** The bones it moves; the names are the game's. */
const BONES = {
  hips: 'Hips',
  spine: ['Abdomen', 'Torso'],
  neck: 'Neck',
  head: 'Head',
  shoulders: ['Shoulder.L', 'Shoulder.R'],
  arm: 'UpperArm.L',
  forearm: 'LowerArm.L',
  hand: 'Hand.L',
} as const;

/** One foot: where it stands in the world, and how far the drawing holds it from its clip. */
interface Foot {
  thigh: Object3D;
  shin: Object3D;
  foot: Object3D;
  sole: Sole;
  /** Its clip's place in the model's own space, on the ground. */
  own: Vector2;
  /** Its clip's place this frame, and the way it points. */
  ankle: Vector3;
  turn: Quaternion;
  heading: number;
  /** From its clip's place to where it is drawn, on the ground (metres), and turned (radians). */
  x: number;
  z: number;
  yaw: number;
  /** Which part of the sole it stands on (0 heel, 1 ball), or -1 in the air; and where. */
  on: number;
  at: Vector3;
  /** Heel and ball as last drawn. */
  ends: readonly [Vector3, Vector3];
  /** Seconds since it was lifted, or -1: it makes good `from` on the way. `extra`: not by its clip. */
  step: number;
  extra: boolean;
  /** The heading a step of its own goes to, and how long it takes: a turn may take it several. */
  goal: number;
  lasts: number;
  from: { x: number; z: number; yaw: number };
  /** How far ahead of its clip's place a step of its own comes down (metres). */
  aim: Vector2;
  drawn: Vector3;
  /** Where its ankle was as it left the ground. */
  left: Vector3;
  /** How far its heel is up over the ball (radians), about which line; and how much too short the leg is. */
  peel: number;
  /** How far its step has it on its toes (radians). */
  curl: number;
  hinge: Vector3;
  short: number;
  /** How high its clip has its sole over the ground. */
  high: number;
  /** Which way its knee goes; and how far it is held aside of the other leg in the air. */
  pole: Vector3;
  clear: Vector3;
  /** How level it is held, whatever its clip does (0 to 1); and how much higher than it should be, still. */
  flat: number;
  over: number;
  /** Left standing by a hard turn that ended in a stop: there until it steps in under the body. */
  kept: boolean;
  /** The first step out of a hard turn or into a sudden stop goes low (0 to 1), until it is down. */
  low: number;
  lowers: boolean;
  /** How free it is to rise in one, past the other as that stands (0 to 1). */
  rises: number;
  /** Where it was drawn last, whether it is quick (0 to 1), and how far it is held up for that (m). */
  wasX: number;
  wasZ: number;
  quick: number;
  lifts: number;
  /** How far one set ahead in a sneak is on its way down (0 to 1). */
  comes: number;
  /** Its step is one of those along what the body is pressed against: a shuffle, hardly off the ground. */
  shuffles: boolean;
  /** Where on the ground a step goes that has a place of its own there; and whether it stays on that. */
  place: Vector2 | null;
  /** It pushes the body off, whatever its clip does. */
  pushed: boolean;
  planted: boolean;
  /** And one that comes down whatever height its clip still has it at. */
  drops: boolean;
  /** Or its last, straight down, as the body stops in the open. */
  lands: boolean;
  /** Or closes up to the other, that has just landed. */
  closes: boolean;
  /** How high it was as it stopped on the way down: from there it only goes lower (m). */
  began: number;
  /** How much it has to rise on the way: one that is up doesn't, nor one with nowhere to go (0 to 1). */
  fresh: number;
  /** How high its sole was over the ground as last drawn (m). */
  hung: number;
}

/** Up from `a` to `b` and down again to `c`. */
const smooth = (k: number, a: number, b: number, c: number) =>
  MathUtils.smoothstep(k, a, b) * (1 - MathUtils.smoothstep(k, b, c));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const headingOf = (foot: Object3D) => {
  const e = foot.matrixWorld.elements;
  return Math.atan2(e[4]!, e[6]!);
};

/** How much of what the hips are behind they still are when a quick step lands. */
const HIPS = 0.5;
/** How long a step in place takes (seconds). */
const STEP = 0.27;
/** And how long the one it stops with takes to come down; how far out of place the other may then stay (metres). */
const HALTS = 0.17;
const STAYS = 0.2;
/** Come to a stop, the other foot closes up as the first lands, from this far (metres); then both stay. */
const FOLLOWS = 0.26;
/** Unless it goes on standing: a moment later (seconds) that one closes up too, from this far. */
const CLOSES = { after: 0.22, from: 0.1 };
/** The body run into something, one in the air is down sooner, the lower the sooner (seconds). */
const DOWN = [0.1, 0.15] as const;

/** How far ahead of its place a foot may stay where it comes down, just stopped (m). */
const AHEAD = 0.22;
/** And one of a turn: with little to make good, and with much. */
const TURNING = [0.24, 0.16] as const;
/** How far one of those opens the foot it turns towards, likewise (radians); the other closes up to it. */
const OPENS = [0.55, 0.75] as const;
/** No two are quite alike: by so much, of either. */
const VARIES = 0.14;
/**
 * How much of a thigh's way back, and of its way forward, the shirt's back goes along with; and how
 * far back a thigh goes before it touches the shirt (radians).
 */
const TAIL = { back: 0.9, fore: 0.3, slack: 0.16, wider: 0.12, steps: 0.25 };

/** The hips swing with each, and the shoulders against them (radians). */
const SWAYS = 0.09;
/** Two calves in their trousers touch at about this, from middle to middle (metres). */
const BRUSH = 0.145;
/**
 * A chest turned by a blow takes the arm with the light along: by so much of its turn about the spine
 * (bent back as well, the shoulders swing further round than that), and so soon after it (1/s).
 */
const GOES_ALONG = 1.6;
/** ... and by less when the chest comes round towards it: then there is nothing to go out of the way of. */
const COMES_ALONG = 0.4;
const ALONG = 24;
/** Meanwhile its elbow goes out round the chest no faster than this (radians a second). */
const WIDENS = 3;
/** From here on one gives way to the other. */
const NEARS = 0.2;
/** What is left of the lift of a step straight on, taken down in a crouch: as high as others, it hopped. */
const CREPT = 0.4;
/** Setting off in a crouch takes this long (seconds): till then no foot is left standing far behind. */
const SETS_OFF = 0.8;
/** How far the chest may trail in a turn to the left (radians). */
const LEFT = 0.8;
/** And with it on the outside. */
const REACHES = 1.6;
/** For so long after a hard turn at a jog (seconds) its steps are shorter, by so much of what they are. */
const TIGHT = 0.3;
const SHORTER = 0.4;
/** And how much of what the hips are behind they still are when one of those lands. */
const SOON = 0.5;
/** Drawn along sideways, a foot stands until it is so far behind, and comes down so far ahead (metres). */
const SIDLES = 0.11;
/** How fast the hips go down as it brakes from a run (m/s). */
const BRAKES = 1.2;
/** How quickly the legs have the weight up out of a crouch (a second), and how hard they push (m/s²). */
const RISES = { rate: 14, most: 20 } as const;
/** How high a step that goes some way lifts the sole, at least (metres). */
const PICKS = 0.041;
/** How much of a step's height, and of the roll of its foot, there is to one of those. */
const SHUFFLES = { rise: 0.5, curl: 0.15 };
/**
 * The first step out of a hard turn, or as the body runs into something, goes no higher than about
 * this (metres): at a jog a heel swings up behind, but on a body that has only just
 * come round, or stands, that is a leg kicked out into the air.
 */
const SKIMS = 0.035;
/** And how high past the other one as that stands (metres): it is drawn at half of this and more. */
const CLEARS = 0.13;
/** A shin on a bank: how far down it is minded, how thick it is, from which slope on; and the hips. */
const SHIN = { at: 0.7, thick: 0.065, from: 0.2, rises: 3, sinks: 0.3, most: 0.4 };
/** A quick one is at least this high (metres). */
const OVER = 0.05;
/** Crouched at rest: how far out to its side the forearm goes, and how far ahead of hanging (radians). */
const READY = { out: -0.3, at: 0.45 } as const;
/** And on its way: how the forearm hangs for it (radians ahead of straight down) where the clip has it
 * at `middle`, and how much of the clip's swing is left. */
const CARRIED = { at: 0.2, middle: 0.7, swings: 0.55, runs: 0.12 } as const;
/** How level its boot is held then (0 to 1): toes down and heel up, it is still kicked out behind. */
const LEVELS = 0.6;
/** How far the hips go down as a body at a run is carried round the corner of something (metres). */
const BRACES = 0.085;
/** The longest a leg gets in a crouch, of its whole length: a knee bent by some fifty degrees. */
const CREEPS = 0.9;
/**
 * Setting off low: from how deep on, up to what speed (m/s), for how long, and how long after a turn
 * (s); how far from under its hip the boot that carries may be (m); how much quicker the other goes.
 */
const CARRIES = {
  low: 0.05,
  speed: 2.5,
  lasts: 0.8,
  turned: 0.5,
  reach: 0.45,
  hurry: 1.25,
} as const;
/** Pointing down by more than this (radians), a foot is up on its toes. */
const TOES = 0.0095;
/** One breath of someone out cold (seconds). */
const BREATH = 3.6;
/** How fast the light goes out in a fall, and comes on again on its feet (seconds). */
const GOES_OUT = 0.2;
const COMES_ON = 0.4;
const facing = new Vector3();
/** The least one foot passes beside the other (metres). */
const APART = 0.13;
/** How much less it leans back as it comes to a stop from a run. */
const BACK = 0.55;
/**
 * Setting off at a jog or a run (from so fast, m/s) one boot pushes until the other is down, for so long
 * after the start (s) and up to so far behind its hip (m): both clips had both in the air at once, and it hopped off.
 */
const PUSHES = { lasts: 0.26, reach: 0.62, turned: 0.3, from: 2.6 } as const;
/** How far ahead of its place one set down well ahead stays as it closes up to the other (m). */
const KEEPS = 0.09;
/** One that comes forward as it stops is picked up for it, this high (m). */
const STEPS_UP = 0.045;
/**
 * Let go at a run it sets one boot ahead and comes to stand over it: how soon that is down (s), and how
 * much later from far behind; how far
 * ahead of where it will stand (m), how far each is to its own side of the middle, and how soon the
 * other is beside it.
 */
const PLANTS = {
  from: 3,
  soon: 0.13,
  later: 0.14,
  ahead: 0.17,
  side: 0.1,
  beside: 0.3,
  by: 0.02,
} as const;
/** The most a joint of an arm turns as it goes over from one thing to the next: still, and at a run (rad/s). */
const TURNS = [3.5, 3.2] as const;
/** Out of a crouch the arms are down that much sooner: the chest takes them up with it. */
const DROPS = 0.8;

const shoulderAt = new Vector3();
const upperAt = (upper: Object3D) => shoulderAt.setFromMatrixPosition(upper.matrixWorld);

/**
 * How the player's body answers the rules (#326), for the picture only: where it is, which way it
 * faces and how fast it goes stay the rules', in the very frame they say so. But a body has weight.
 * A foot on the ground stays where it was set until it is lifted; the hips follow a start, a stop or
 * a turn late and a little past; the chest goes before them and the head first; and it breathes.
 *
 * It is a bone, though it moves no skin: the game puts every bone of a character back to its clip's
 * pose before each frame, and that is how it knows a new one has begun. It is the first child of the
 * model, so it has bent the body before the flashlight's hold reads the arms.
 */
export class Carriage extends Bone {
  private readonly soles: readonly Sole[];
  private readonly now: () => number;
  /** How it gets up again. */
  private readonly rising: Rising | null;
  private feet: Foot[] = [];
  private bones: Record<
    | 'hips'
    | 'abdomen'
    | 'torso'
    | 'neck'
    | 'head'
    | 'left'
    | 'right'
    | 'arm'
    | 'forearm'
    | 'hand'
    | 'other',
    Object3D
  > | null = null;
  private last = { x: 0, z: 0, yaw: 0, t: -1 };
  /** The heading without its jumps at half a turn. */
  private heading = 0;
  private readonly goX = new Spring(9, 0.52);
  private readonly goZ = new Spring(9, 0.52);
  private readonly leansX = new Spring(24, 1);
  private readonly leansZ = new Spring(24, 1);
  private readonly hipYaw = new Spring(13, 0.72);
  private readonly chestYaw = new Spring(15, 0.8);
  private readonly headYaw = new Spring(20, 0.95);
  private drop = 0;
  private readonly pull = new Vector3();
  /** Its feet in a hard turn while moving. */
  private readonly scurry = new Scurry();
  private runners!: [Runner, Runner];
  /** The weight coming down as a step in place lands. */
  private readonly landing = new Spring(15, 0.38);
  private still = 0;
  /** Stopped, and its feet stand as they came to rest: nothing moves them till it turns, ducks or goes. */
  private rested = false;
  /** The foot that was in the air as it stopped. */
  private stopper: Foot | null = null;
  /** For how long yet it counts as going down into a crouch or up out of it (seconds). */
  private ducks = 0;
  private ducked = 0;
  /** For how long it has been on its way (seconds). */
  private goesFor = 0;
  /** Whether one foot alone has the body as it stops (0 or 1). */
  private bears = 0;
  /** Seconds since it last turned hard on the move. */
  private since = 9;
  /** How fast it has just been going (metres a second). */
  private pace = 0;
  /** How much shorter its steps are, for a hard turn at a jog (0 to 1). */
  private short = 0;
  /** How far the body is held to the ground by its lower foot: all the way at rest, not at all in a stride. */
  /** Its speed a frame ago; and whether it has set its foot down since it ran into something. */
  private went = 0;
  private ran = false;
  /** How far it is stopped in its run (0 to 1). */
  private halted = 0;
  /** Carried sideways round something it ran into, how far its knees give (0 to 1). */
  private braces = 0;
  /** How far round its last turn went: the most the hips were behind (radians), soon forgotten. */
  private swung = 0;
  private held = 1;
  private sink = 0;
  private breath = 0;
  /** How fast the heading turns (radians a second), evened out over a few frames. */
  private spins = 0;
  private chance = 326;
  /** How the flashlight comes up when it is switched on, in the hand that has it (left, right). */
  carries: readonly Carry[] = [];
  /** How it stands about. */
  private ease: Ease | null = null;
  /** What keeps the stick off its legs, and when that last did. */
  private stick: StickClear | null = null;
  private cleared = -1;
  /** How its arms go from one thing it does to the next, and what it did. */
  private goesOver: GoingOver | null = null;
  private did = '';
  /** How it jumps, and lands. */
  private leap: Leaping | null = null;
  /** How near its body the arm with the light may hang (0 to 1): standing about, and not coming round. */
  near = 0;
  private winded = 0;
  /** The pack rides the back and the hem the hips: both late, up and down as well as round. */
  private readonly packRise = new Spring(21, 0.32);
  private readonly packYaw = new Spring(15, 0.4);
  private readonly hemRise = new Spring(17, 0.3);
  private readonly hemYaw = new Spring(12, 0.36);
  private loose: { bone: Object3D; at: Vector3; turn: Quaternion }[] = [];

  constructor(
    soles: readonly Sole[],
    now = () => performance.now() / 1000,
    rising: Rising | null = null,
  ) {
    super();
    this.name = 'Carriage';
    this.soles = soles;
    this.rising = rising;
    this.now = now;
  }

  override clone(): this {
    return new Carriage(this.soles, this.now, this.rising?.another() ?? null) as this;
  }

  override updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    this.poses();
  }

  /** Whose body a flashlight's hold last asked for: the one whose arm it poses next. */
  static asked: Carriage | null = null;

  /** The flashlight's hold asks for this before it lays the arm over the body. */
  poseBody(): void {
    Carriage.asked = this;
    if (this.position.x !== 0) return;
    this.parent?.updateWorldMatrix(true, false);
    this.poses();
  }

  private poses(): void {
    if (this.position.x !== 0 || !this.parent?.parent) return;
    this.position.x = 1; // (first: the stance updates the matrices from the root down)
    if (this.aside) this.aside.waits = true;
    const model = this.parent;
    const own = fights(model);
    let struck = fallen(model);
    // (Its clip stays on for a while as it is let go of: then it is on its way up already.)
    if (struck < 0) this.whole = 0;
    else if (own < this.whole - 0.01) struck = -1;
    else this.whole = own;
    if (struck < 0) this.falls = null;
    if (this.falls) this.topples(model);
    else {
      const was = this.cleared;
      this.give(model, struck >= 0);
      this.cleared = this.now();
      const passed = this.cleared - was;
      // (Getting up it leans on that hand.)
      const busy = strikes(model) || this.rises;
      const { elements: e } = model.matrixWorld;
      const facing = Math.atan2(e[8]!, e[10]!);
      this.stick?.pose(
        facing,
        MathUtils.clamp(passed, 0, 0.1),
        was < 0 || passed > 0.5,
        busy,
        this.fight,
      );
    }
    // Struck down: the fall begins from the pose the blow found it in.
    if (struck >= 0 && !this.falls) {
      if (!this.bones) this.find(model);
      this.falls = new Toppling(this.bones!.hips.parent!);
      facing.setFromMatrixColumn(model.matrixWorld, 2).setY(0).normalize();
      this.falls.begin(blowOn(model) ?? facing, facing);
      // (Seen only now, it has been lying there.)
      this.falls.t = struck > 0.3 ? LANDS.still : 0;
      this.asked = this.now();
      this.topples(model);
    }
    if (!this.aside || !this.bones) return;
    // As the body has it, before anything moves the arm with the light: that goes by its swing.
    for (const [side, upper, fore] of this.arms!)
      this.hangs[side].setFromMatrixPosition(fore.matrixWorld).sub(upperAt(upper));
    this.aside.waits = false;
    this.bones.hand.updateMatrixWorld(true);
  }

  private falls: Toppling | null = null;
  /** How far the fall's clip had come over the others, at most. */
  private whole = 0;

  /**
   * Its fall, and then it lies there. By its own clock: the fight's stops on the blow, for up to four
   * pictures, and it stood there with its knees straight and the word of it already on the screen.
   */
  private topples(model: Object3D): void {
    const falls = this.falls!;
    const t = this.now();
    const dt = Math.min(Math.max(0, t - this.asked), 0.1);
    this.asked = t;
    falls.t += dt;
    this.fight = 1;
    this.lets = Math.max(0, this.lets - dt / 0.25);
    // (In the hand it would go round with the fall, and flash.)
    this.lit = Math.max(0, this.lit - dt / GOES_OUT);
    this.last.t = -1;
    this.scurry.end();
    for (const carry of this.carries) {
      carry.rests(true);
      carry.hung();
    }
    this.goesUp(model, 1, dt);
    falls.lamps = [this.carries[0]!.has, this.carries[1]!.has];
    falls.pose();
    this.chestDrawn.setFromMatrixPosition(this.bones!.torso.matrixWorld);
    if (falls.t > LANDS.still) this.breathes(falls.t - LANDS.still);
    this.rising?.lies(this.bones!.hips, falls.heading);
  }

  private aside: Aside | null = null;
  private arms: readonly (readonly ['L' | 'R', Object3D, Object3D])[] | null = null;
  /** From each shoulder to its elbow, as the body was posed. */
  readonly hangs = { L: new Vector3(0, -1, 0), R: new Vector3(0, -1, 0) };

  /**
   * A blow, a dodge or a fall is posed whole, from the fist to the feet, to land where the rules say:
   * nothing here may move it. The body goes over to that pose, and comes back from it more slowly.
   */
  private give(model: Object3D, hit: boolean): void {
    // (Struck down it stays in the pose it was drawn in, for the fall to begin from: a third of the
    // way over to the clip's in one picture had its stick up level.)
    const own = hit ? this.fight : fights(model);
    const t = this.now();
    const passed = Math.max(0, t - this.asked);
    const dt = Math.min(passed, 0.1);
    this.asked = t;
    // (Here, and not where it moves by itself: after a blow had turned it round the arm with the light
    // went from stretched out to tucked in, in the picture in which that was over.)
    this.wide *= passed > 0.25 ? 0 : Math.exp(-9 * dt);
    if (passed > 0.25) this.follow.set(0);
    const turned = twisted(model);
    const out = this.carries[0]?.has === turned > 0;
    this.follow.to((out ? GOES_ALONG : COMES_ALONG) * turned, dt);
    this.widest = Math.abs(turned) > 0.02 ? this.wide + WIDENS * dt : Infinity;
    const eased =
      this.fight +
      MathUtils.clamp(own - this.fight, -dt / (this.still > 0 ? 0.45 : 0.22), dt / 0.09);
    this.fight = MathUtils.clamp(eased, 0, 1);
    // (By the clock, however slow the pictures come, or it is still on its knees seconds later. Only a
    // stop, as while the camp it wakes at is put up, does not count.)
    const rises = this.goesUp(model, own, passed < 0.5 ? passed : dt);
    this.rises = rises;
    this.fades = rises && this.fight > 0;
    for (const carry of this.carries) carry.rests(this.fight === 1 || rises);
    const free = Number(!rises && !felled(model));
    this.lets = MathUtils.clamp(
      this.lets + MathUtils.clamp(free - this.lets, -dt / 0.25, dt / 0.4),
      0,
      1,
    );
    // It comes on again once it stands, and points where it is to.
    if (this.lets === 1) this.lit = Math.min(1, this.lit + dt / COMES_ON);
    if (this.fight === 0) {
      this.move(model);
      if (rises) this.rising!.pose(this.bones!.hips, model, this.rest);
      return;
    }
    if (!this.bones) this.find(model);
    if (this.fight === 1) {
      this.last.t = -1; // it begins afresh from wherever that leaves it
      this.scurry.end();
      for (const carry of this.carries) carry.hung();
      this.rest.lay(model, this.bones!.hips, dt);
      if (rises) this.rising!.pose(this.bones!.hips, model, this.rest);
      return;
    }
    const { hips } = this.bones!;
    this.posed.length = 0;
    hips.parent!.traverse((bone) => {
      if (bone === this || bone instanceof Carry || bone instanceof Aside || !(bone as Bone).isBone)
        return;
      this.posed.push({ bone, at: bone.position.clone(), turn: bone.quaternion.clone() });
    });
    this.move(model);
    for (const { bone, at, turn } of this.posed) {
      bone.position.lerp(at, this.fight);
      bone.quaternion.slerp(turn, this.fight);
    }
    hips.parent!.updateMatrixWorld(true);
    this.rest.lay(model, this.bones!.hips, dt);
    if (rises) this.rising!.pose(this.bones!.hips, model, this.rest);
  }

  /** Down on the ground it is only out cold: its back rises and sinks, and a finger stirs now and then. */
  private breathes(t: number): void {
    const { torso, neck, other } = this.bones!;
    const full = 0.5 - 0.5 * Math.cos((t * 2 * Math.PI) / BREATH);
    // (Only the back: the arms lie where they lie.)
    const lay = this.flung.map(([, fore]) => ({
      elbow: fore.getWorldPosition(new Vector3()),
      turn: fore.getWorldQuaternion(new Quaternion()),
    }));
    torso.rotateX(-0.12 * full);
    neck.rotateX(0.1 * full);
    const stirs = Math.max(0, Math.sin((t * 2 * Math.PI) / (BREATH * 0.8))) ** 6;
    for (const finger of other.children)
      if (/^(Index|Middle)/.test(finger.name)) finger.rotateX(0.4 * stirs);
    torso.updateMatrixWorld(true);
    for (const [i, [upper, fore]] of this.flung.entries()) {
      const [from, to] = [upper, fore].map((bone) => bone.getWorldPosition(new Vector3()));
      aimBone(upper, from!, to!, lay[i]!.elbow);
      setWorldRotation(fore, lay[i]!.turn);
      fore.updateMatrixWorld(true);
    }
  }

  /** Whether it is getting up from the ground now; quicker if it is moving off or fights. */
  private goesUp(model: Object3D, own: number, dt: number): boolean {
    const e = model.matrixWorld.elements;
    const moves = Math.hypot(e[12]! - this.was.x, e[14]! - this.was.y);
    this.was.set(e[12]!, e[14]!);
    const lies = felled(model);
    const down = lies && own > 0.99;
    // (Down, it may wake elsewhere: that is no hurry.)
    const hurries = (moves > 0.5 * dt && moves < 1) || (own > 0.5 && !lies);
    return this.rising?.goes(down, hurries, dt, model) ?? false;
  }

  private readonly was = new Vector2();

  private readonly rest = new Lying();
  private flung: LyingArm[] = [];
  private readonly posed: { bone: Object3D; at: Vector3; turn: Quaternion }[] = [];
  private asked = 0;
  /** How far down in a crouch it is (0 to 1). */
  crouched = 0;
  /** 0 up to the game's walking pace, which is a jog, and 1 at a sprint. */
  sprints = 0;

  /** How much of the arm with the light is the hold's: down and on its way up it leans on that hand. */
  lets = 1;
  private lit = 1;
  get goesDown(): boolean {
    return this.falls !== null;
  }

  get lies(): Vector3 | null {
    return this.falls && this.chestDrawn;
  }
  private readonly chestDrawn = new Vector3();
  get shines(): number {
    return MathUtils.smoothstep(this.lit, 0, 1);
  }

  /** How much of its pose is a blow's, a dodge's or a fall's (0 to 1). */
  fight = 0;

  private find(model: Object3D): void {
    const get = (name: string) => {
      const bone = model.getObjectByName(PropertyBinding.sanitizeNodeName(name));
      if (!bone) throw new Error(`The player has no bone ${name}`);
      return bone;
    };
    this.bones = {
      hips: get(BONES.hips),
      abdomen: get(BONES.spine[0]),
      torso: get(BONES.spine[1]),
      neck: get(BONES.neck),
      head: get(BONES.head),
      left: get(BONES.shoulders[0]),
      right: get(BONES.shoulders[1]),
      arm: get(BONES.arm),
      forearm: get(BONES.forearm),
      hand: get(BONES.hand),
      other: get('Hand.R'),
    };
    this.carries = (['L', 'R'] as const).map((side) => {
      const arm = {
        upper: get(`UpperArm.${side}`),
        fore: get(`LowerArm.${side}`),
        hand: get(`Hand.${side}`),
      };
      const carry = new Carry(arm, side);
      arm.hand.add(carry);
      return carry;
    });
    this.flung = ['L', 'R'].map((side) => [
      get(`UpperArm.${side}`),
      get(`LowerArm.${side}`),
      get(`Hand.${side}`),
      get(`Middle2.${side}`),
    ]);
    this.goesOver = new GoingOver(
      model,
      this.flung.flatMap(([upper, fore, hand]) => [upper, fore, hand]),
    );
    this.ease = new Ease(
      ['L', 'R'].map((side): EasyArm => ({
        upper: get(`UpperArm.${side}`),
        fore: get(`LowerArm.${side}`),
        hand: get(`Hand.${side}`),
        middle: get(`Middle2.${side}`),
        little: get(`Pinky2.${side}`),
        thumb: get(`Thumb2.${side}`),
      })),
    );
    this.leap = new Leaping(
      ['L', 'R'].map((side) => ({
        upper: get(`UpperLeg.${side}`),
        fore: get(`LowerLeg.${side}`),
        end: get(`Foot.${side}`),
      })),
      ['L', 'R'].map((side) => ({
        upper: get(`UpperArm.${side}`),
        fore: get(`LowerArm.${side}`),
        end: get(`Hand.${side}`),
      })),
    );
    this.aside = new Aside(
      {
        hips: this.bones.hips,
        shoulders: [this.bones.arm, get('UpperArm.R')],
        upper: this.bones.arm,
        fore: this.bones.forearm,
        hand: this.bones.hand,
      },
      this.carries[0]!,
    );
    this.bones.hand.add(this.aside);
    this.arms = [
      ['L', this.bones.arm, this.bones.forearm],
      ['R', get('UpperArm.R'), get('LowerArm.R')],
    ];
    const ends = ['Pack', 'Tail', 'Hem.L', 'Hem.R'].map((name) =>
      model.getObjectByName(PropertyBinding.sanitizeNodeName(name)),
    );
    if (ends.every((bone) => bone))
      this.loose = ends.map((bone) => ({
        bone: bone!,
        at: bone!.position.clone(),
        turn: bone!.quaternion.clone(),
      }));
    this.feet = ['L', 'R'].map((side, i) => ({
      thigh: get(`UpperLeg.${side}`),
      shin: get(`LowerLeg.${side}`),
      foot: get(`Foot.${side}`),
      sole: this.soles[i]!,
      own: new Vector2(),
      ankle: new Vector3(),
      turn: new Quaternion(),
      heading: 0,
      x: 0,
      z: 0,
      yaw: 0,
      on: -1,
      at: new Vector3(),
      ends: [new Vector3(), new Vector3()],
      step: -1,
      extra: false,
      goal: 0,
      lasts: STEP,
      from: { x: 0, z: 0, yaw: 0 },
      aim: new Vector2(),
      drawn: new Vector3(),
      left: new Vector3(),
      peel: 0,
      curl: 0,
      hinge: new Vector3(1, 0, 0),
      short: 0,
      high: 0,
      pole: new Vector3(),
      clear: new Vector3(),
      flat: 0,
      over: 0,
      kept: false,
      low: 0,
      lowers: false,
      rises: 0,
      wasX: 0,
      wasZ: 0,
      quick: 0,
      lifts: 0,
      comes: 0,
      shuffles: false,
      place: null,
      pushed: false,
      planted: false,
      drops: false,
      lands: false,
      closes: false,
      began: 0,
      fresh: 1,
      hung: 0,
    }));
    const [upper, , hand] = this.flung[1]!;
    this.stick = new StickClear({ upper: upper!, hand: hand! }, this.feet, (held) =>
      this.ease!.long(held),
    );
    this.runners = this.feet.map((f) => ({
      ankle: f.ankle,
      heading: 0,
      high: 0,
      drawn: new Vector3(),
      way: 0,
      over: new Vector3(),
    })) as unknown as [Runner, Runner];
  }

  private move(model: Object3D): void {
    if (!this.bones) this.find(model);
    const { hips, abdomen, torso, neck, head, left, right, arm, forearm, hand } = this.bones!;
    const { last, feet } = this;
    const root = hips.parent!;
    root.updateWorldMatrix(true, true);
    const e = model.matrixWorld.elements;
    const x = e[12]!;
    const z = e[14]!;
    const t = this.now();
    const dt = t - last.t;
    const fresh = last.t < 0 || dt > 0.25 || Math.hypot(x - last.x, z - last.z) > 1.5;
    if (dt <= 0 && !fresh) return;
    const vx = fresh ? 0 : (x - last.x) / dt;
    const vz = fresh ? 0 : (z - last.z) / dt;
    const speed = Math.hypot(vx, vz);
    const facing = Math.atan2(e[8]!, e[10]!);
    const turned = wrap(facing - last.yaw);
    Object.assign(last, { x, z, yaw: facing, t });
    if (fresh) {
      this.heading = facing;
      for (const s of [this.hipYaw, this.chestYaw, this.headYaw]) s.set(facing);
      this.goX.set(0);
      this.goZ.set(0);
      this.drop = 0;
      this.landing.set(0);
      for (const f of feet)
        Object.assign(f, { x: 0, z: 0, yaw: 0, on: -1, step: -1, peel: 0, short: 0 });
    } else this.heading += turned;
    this.spins = fresh ? 0 : MathUtils.damp(this.spins, turned / dt, 20, dt);
    // (It brakes in a corner: that does not make a jog a walk.)
    this.pace = Math.max(speed, fresh ? 0 : this.pace - 4 * dt);
    this.since = !fresh && speed > 0.5 && Math.abs(turned) > 3 * dt ? 0 : this.since + dt;
    const sprints = MathUtils.smoothstep(this.pace, 4.2, 5.6);
    this.sprints = fresh ? sprints : MathUtils.damp(this.sprints, sprints, 8, dt);
    const jogs = MathUtils.smoothstep(this.pace, 2.6, 3.4);
    this.short = fresh ? 0 : MathUtils.damp(this.short, this.since < TIGHT ? jogs : 0, 14, dt);
    // Pressed along a woodpile a body still goes sideways a little, but its clip has stopped walking.
    const strode = this.strode(model, fresh ? 0 : dt);
    const slides = speed < 1.2 && strode < 0.5 * speed;
    this.still = speed < 0.12 || slides ? this.still + (fresh ? 1 : dt) : 0;
    // (One that only just appears did not set off.)
    this.goesFor = fresh ? 9 : speed < 0.12 ? 0 : this.goesFor + dt;

    // Bent double (a roll, a fall), the body is not this one's to carry.
    up.set(0, 1, 0).transformDirection(hips.matrixWorld);
    const share = MathUtils.smoothstep(up.y, 0.3, 0.6);

    // Between standing and crouching each joint goes its own way, and the feet leave the ground
    // together: at rest the whole body goes down until a foot stands: the lower one, or the one
    // that isn't taking a step. Not in a jump.
    this.held = MathUtils.clamp(this.held + (this.still > 0 ? 6 : -6) * (fresh ? 1 : dt), 0, 1);
    // (The character's own place tells: the model in it moves up and down with the blend.)
    // (On a crate or a log that is its ground: at 20 pictures a second it stood 12 cm deep in it.
    // As high as the game's own drawing has it there, or its feet count as in the air. A fall goes by it.)
    const { elements: own } = model.parent!.matrixWorld;
    const at = { x: own[12]!, y: own[13]!, z: own[14]! };
    raised = model.userData.airborne === true || felled(model) ? 0 : standingHeight(at, terrain);
    const above = at.y - underfoot(x, z);
    const aloft = MathUtils.smoothstep(above, 0.06, 0.16);
    const rests = feet.filter((f) => f.step < 0 || !f.extra);
    // (With both on steps of their own nothing hangs: it went 8 cm down for that moment, and up again.)
    const hangs = rests.length
      ? Math.min(...rests.flatMap((f) => [this.over(f, 0), this.over(f, 1)]))
      : 0;
    const out = hangs - MathUtils.clamp(hangs, -0.005, 0.005);
    // At a walk its clips do that, all but where the ground falls away under both feet.
    const floats =
      speed < 2.2 && feet.every((f) => f.on < 0)
        ? MathUtils.clamp(hangs - 0.005, 0, 0.05) * (1 - this.held)
        : 0;
    const settles = MathUtils.clamp(out, -0.05, 0.08) * this.held + floats;
    const down = settles * share * (1 - aloft);
    // (Down already, slowly: at a stop it dropped 10 cm for two pictures, and rose again.)
    const sat = this.crouched > 0.9 && this.ducks <= 0 && down > this.sink;
    // (Nor in a walk: where its clips are half a jog's, both boots are off the ground for a moment in each
    // step, and it went 4 cm down for that, and up again.)
    const strides = this.goesFor > 0.6 && this.since > 0.6 && this.crouched < 0.3;
    const soon = sat ? 7 : strides ? 10 : 45;
    this.sink = fresh ? down : MathUtils.damp(this.sink, down, soon, dt);
    for (const bone of [hips, feet[0]!.thigh, feet[1]!.thigh]) {
      hip.setFromMatrixPosition(bone.matrixWorld);
      hip.y -= this.sink;
      bone.position.copy(bone.parent!.worldToLocal(hip));
      bone.updateMatrixWorld(true);
    }

    // What the hips have still to make up: of speed (metres a second), and of heading.
    const span = fresh ? 0 : dt;
    let dx = (vx - this.goX.to(vx, span)) * share;
    let dz = (vz - this.goZ.to(vz, span)) * share;
    const much = Math.hypot(dx, dz);
    const cap = much > 2.4 ? 2.4 / much : 1;
    // (Its weight takes a moment to come into that: let go, the rules have it standing within a picture
    // or two, and chest, head and the free arm were thrown back in one.)
    if (fresh) for (const s of [this.leansX, this.leansZ]) s.set(0);
    // (Not in a turn: leaning late it had both feet off the ground in its quick steps.)
    const late = MathUtils.smoothstep(this.since, 0.3, 0.6);
    dx = MathUtils.lerp(dx * cap, this.leansX.to(dx * cap, span), late);
    dz = MathUtils.lerp(dz * cap, this.leansZ.to(dz * cap, span), late);
    // Down in a crouch a body comes round more slowly than on straight legs.
    const sits = 1 - (pivot.setFromMatrixPosition(hips.matrixWorld).y - e[13]!);
    const low = MathUtils.smoothstep(sits, 0.2, 0.34);
    // (Going down or getting up its feet stand otherwise: those steps it still takes.)
    // (By its clips alone: it sinks a little to stand as it stops, too.)
    const ducked = MathUtils.smoothstep(sits - this.sink, 0.2, 0.34);
    // (Nor is it going low that a jog's own bent knees straighten: for a while it stood there then, and
    // only after that the other foot was drawn up.)
    const goes = Math.abs(ducked - this.ducked) > 1.2 * dt && Math.max(ducked, this.ducked) > 0.5;
    this.ducks = fresh || goes ? 0.4 : Math.max(0, this.ducks - dt);
    this.ducked = ducked;
    if (this.still <= 0 || this.ducks > 0) {
      this.rested = false;
      this.stopper = null;
    }
    this.crouched = low;
    // Getting up its legs push the weight: the blend was at its quickest in the first picture.
    // (By its clips, which go up and down much less than that in any gait.)
    const tall = 1 - sits + this.sink;
    // (Nor is it getting up that it sets off in a crouch, a little higher than it sat.)
    const leaves = (ducked > 0.5 || this.gets > 0) && !ducks(model);
    const gets = !fresh && tall - this.tall > 1.1 * dt && leaves;
    // (Not off the ground it lay on: that has its own way up.)
    this.bent = share < 1 ? 0.6 : Math.max(0, this.bent - dt);
    this.gets = fresh || this.bent > 0 ? 0 : gets ? 0.35 : Math.max(0, this.gets - dt);
    if (this.gets <= 0) {
      this.weighs *= Math.exp(-14 * dt);
      this.pushes = 0;
    } else {
      this.weighs += tall - this.tall;
      for (let left = dt; left > 1e-6; left -= 1 / 120) {
        const step = Math.min(left, 1 / 120);
        const pull = -RISES.rate * RISES.rate * this.weighs - 2 * RISES.rate * this.pushes;
        this.pushes += Math.max(pull, -RISES.most) * step;
        this.weighs += this.pushes * step;
      }
    }
    if (fresh || this.weighs < 0) this.weighs = this.pushes = 0;
    this.tall = tall;
    // Its limit is a soft one there: a hard stop drags it round as fast as the rules turn.
    const lag = (s: Spring, most: number, soft = 2.3) => {
      const behind = s.to(this.heading, span * (1 - 0.45 * low)) - this.heading;
      const wide = most * soft;
      // (Upright it is firmer, but no hard stop either: that was a third of the turn in one picture.)
      const firm = most * 1.25;
      const upright = firm * Math.tanh(behind / firm);
      return MathUtils.lerp(upright, wide * Math.tanh(behind / wide), low) * share;
    };
    // Standing still the legs carry it round: no part twists further from the one below than a back can.
    const bases = fresh ? 0 : (feet[0]!.yaw + feet[1]!.yaw) / 2;
    const within = (own: number, base: number, most: number) =>
      MathUtils.lerp(own, MathUtils.clamp(own, base - most, base + most), this.held * share);
    this.swung = fresh
      ? 0
      : Math.max(
          this.swung * Math.exp(-1.5 * dt),
          Math.abs(this.hipYaw.to(this.heading, 0) - this.heading),
        );
    let hipLag = within(lag(this.hipYaw, 0.95), bases, 0.3);
    // The torch is on the new heading at once: on the way there, a chest left further behind would
    // have it through the hip.
    let chestLag = within(lag(this.chestYaw, 0.85, 1.25), hipLag, 0.75);
    // In the right hand, a turn to the left takes it across: there, for a moment, the back gives more
    // than that. In the left one it is the other way round. And no arm reaches round behind it.
    const across = this.carries[1]!.has ? 1 : -1;
    const gives = 3 * low * (1 - this.held);
    const chestTo = MathUtils.clamp(chestLag * across, -LEFT - gives, REACHES + gives);
    chestLag = chestTo * across;
    hipLag = MathUtils.clamp(hipLag, chestLag - 1 - 3 * low, chestLag + 1 + 3 * low);
    for (const carry of this.carries) carry.begin(facing, span, share, fresh);
    const headLag = within(lag(this.headYaw, 0.8), chestLag, 0.75);

    // (Not on its way up: the feet of the fall that fades out point anywhere, but nothing turns.)
    const runs =
      !fresh && !this.rises && share > 0.99 && aloft < 0.5 && speed > 0.5 && this.pace < 3;
    if (this.scurry.on && !runs) this.yields();
    // A foot that points well off the new way, or, just after a turn or a start in a crouch, that its
    // clip has left far behind. (Never in a plain gait: the feet are its clip's there.)
    else if (
      runs &&
      !this.scurry.on &&
      feet.some(
        (f) =>
          // (From a stand, before its clip has both feet off the ground.)
          Math.abs(wrap(this.heading - f.heading - f.yaw)) >
            (this.held > 0.6 && low < 0.5 ? 0.5 : 0.55) ||
          (low > 0.5 &&
            (this.since < 1.3 || this.goesFor < SETS_OFF) &&
            f.on >= 0 &&
            Math.hypot(f.x, f.z) > 0.3 &&
            this.gone(f) > 0.39),
      )
    )
      this.sets();
    // (It ran, and all at once it hardly moves.)
    const stops = !fresh && this.pace > 2 && speed < 0.45 * this.pace;
    // (Done braking, but not standing: it is pressed along something. In the open it just stops, and
    // turning about it goes off again.)
    const steady = Math.abs(this.went - speed) < 5 * dt && this.since > 0;
    if (speed > 0.4) this.bound.set(vx / speed, vz / speed);
    // (Not one that sets off again, nor one that comes round: those have steps of their own.)
    this.brakes =
      !fresh &&
      this.still <= 0 &&
      !this.scurry.on &&
      this.since > TIGHT &&
      speed < 0.8 * this.pace &&
      speed < this.went + dt;
    // From a run the first foot to brake takes all that weight: the knees give and the chest comes up.
    this.runsOut = fresh
      ? 0
      : this.brakes && this.pace > PLANTS.from
        ? 1
        : this.runsOut * Math.exp(-2 * dt);
    if (fresh) this.gives.set(0);
    else if (this.brakes && !this.braked && this.crouched < 0.5)
      this.gives.rate -= BRAKES * MathUtils.smoothstep(this.pace, 3, 5.4);
    const plants = this.brakes && !this.braked && this.pace > PLANTS.from && this.crouched < 0.5;
    this.braked = this.brakes || (this.braked && this.still <= 0 && speed < this.went + dt);
    this.went = speed;
    if (!stops) this.ran = false;
    this.halted = fresh ? 0 : MathUtils.damp(this.halted, Number(stops), 25, dt);
    const runsInto = stops && !this.ran && steady && speed > 0.12;
    for (const f of feet) {
      if (fresh) f.lowers = false;
      else if (this.since < TIGHT || (stops && f.on < 0)) f.lowers = true;
      f.low = fresh ? 0 : MathUtils.damp(f.low, Number(f.lowers || this.scurry.on), 22, dt);
      f.flat = MathUtils.clamp(f.flat + (this.scurry.on ? 12 : -8) * span, 0, 1);
      f.over *= Math.exp(-16 * span);
      const flat = Math.max(
        f.flat,
        f.on < 0 ? LEVELS * f.low * share * MathUtils.smoothstep(f.high, 0.03, 0.09) : 0,
      );
      if (!flat) continue;
      f.foot.getWorldQuaternion(was);
      level(was, ...(f.sole as [Vector3, Vector3]), flat);
      setWorldRotation(f.foot, was);
      f.foot.updateMatrixWorld(true);
    }
    this.pushesOff =
      !fresh &&
      this.still <= 0 &&
      this.crouched < 0.5 &&
      this.goesFor < PUSHES.lasts &&
      (this.pushesOff || speed > PUSHES.from || this.goesFor < 0.05) &&
      this.since > PUSHES.turned &&
      !this.scurry.on &&
      !this.brakes;
    for (const f of feet)
      if (f.lands && f.step >= 0)
        f.over = f.began * (1 - MathUtils.smoothstep((f.step + span) / f.lasts, 0, 1));
    if (this.scurry.on) this.hurry(span, turned / Math.max(span, 1e-3), vx, vz, hipLag, low);
    else {
      if (plants) this.plants(x, z, speed);
      if (runsInto) {
        this.ran = true;
        this.halts(vx, vz);
      } else if (!fresh && this.still > 0 && this.still <= dt) this.halts();
      for (const f of feet) this.stand(f, span, speed, fresh, hipLag, share, x, z);
      this.settle(vx, vz);
    }
    const sag = this.landing.to(0, span) * share;
    const knees = this.gives.to(0, span) * share * (1 - aloft);
    const steps = feet.findIndex((f) => f.step >= 0 && f.extra);
    if (steps >= 0) {
      const f = feet[steps]!;
      const way = Math.sign(f.goal - this.heading - f.from.yaw);
      const much = SWAYS * Math.min(1, 1.6 * Math.abs(f.goal - this.heading - f.from.yaw));
      const sways = way * much * Math.sin((Math.PI * Math.min(f.step, f.lasts)) / f.lasts) ** 2;
      hipLag += sways * share;
      chestLag -= 0.5 * sways * share;
    }

    // The hips, and the thighs that hang beside them, move as one piece.
    pivot.setFromMatrixPosition(hips.matrixWorld);
    lean.set(dz, 0, -dx);
    // (Braking hard the legs are out in front of it already: thrown back as well it skidded.)
    const back = Math.max(0, -(dx * this.bound.x + dz * this.bound.y)) * (1 - low);
    const upright = 1 - BACK * this.runsOut * MathUtils.smoothstep(back, 0, 1);
    const tilt = Math.min(0.26, 0.11 * lean.length()) * upright;
    if (tilt > 1e-5) lean.normalize();
    else lean.set(1, 0, 0);
    const ease = Math.hypot(dx, dz);
    shift.set(-0.05 * dx, -0.012 * ease, -0.05 * dz);
    // The weight goes over whichever foot is down while the other steps, the less so the quicker.
    for (const f of feet)
      if (f.step >= 0 && f.extra) {
        const other = feet[f === feet[0] ? 1 : 0]!;
        const over = 2.2 * f.lasts ** 2 * Math.sin((Math.PI * f.step) / f.lasts);
        shift.x += (other.drawn.x - pivot.x) * over;
        shift.z += (other.drawn.z - pivot.z) * over;
        shift.y -= 0.012 * Math.sin((Math.PI * f.step) / f.lasts);
      }
    shift.y += sag + knees - this.weighs * share * (1 - aloft);
    turn.setFromAxisAngle(UP, hipLag).premultiply(roll.setFromAxisAngle(lean, tilt * 0.4));
    // Over a foot that is about to be left too far behind the hips wait a little.
    this.pull.multiplyScalar(Math.exp(-9 * span));
    if (this.still <= 0)
      for (const f of feet) {
        if (f.on < 0) continue;
        hip.setFromMatrixPosition(f.thigh.matrixWorld);
        hip.sub(pivot).applyQuaternion(turn).add(pivot).add(shift).add(this.pull);
        hip.subVectors(f.drawn, hip).setY(0);
        const over = hip.length() - (0.575 - 0.095 * low);
        if (over > 0) this.pull.add(hip.setLength(over)).clampLength(0, 0.08);
      }
    shift.addScaledVector(this.pull, share);
    // (In a turn it goes sideways for a moment too: that has steps of its own.)
    const sideways = Math.abs(vx * Math.cos(facing) - vz * Math.sin(facing));
    const braced =
      this.since > 0.15 && this.pace > 2.6 ? MathUtils.smoothstep(sideways, 0.2, 1) * (1 - low) : 0;
    this.braces = fresh ? 0 : MathUtils.damp(this.braces, braced, 14, dt);
    shift.y -= BRACES * this.braces * share * (1 - aloft);
    const dips = low * (1 - this.held);
    const bent = Math.max(dips, this.braces);
    // Just stopped, with one foot still on its way down, the other bears it: on its toes if it must be.
    this.bears =
      (this.still > 0 || this.brakes || this.pushesOff) && feet.some((f) => f.on < 0) ? 1 : 0;
    let need = 0;
    for (const f of feet) {
      hip.setFromMatrixPosition(f.thigh.matrixWorld);
      knee.setFromMatrixPosition(f.shin.matrixWorld);
      const whole = hip.distanceTo(knee) + knee.distanceTo(f.ankle);
      const upright = Math.max(whole * 0.99, Math.min(whole * 0.999, hip.distanceTo(f.ankle)));
      // On the way down into a crouch no leg is left behind straight: its heel comes up sooner.
      const long = MathUtils.lerp(upright, Math.min(upright, whole * CREEPS), bent);
      hip.sub(pivot).applyQuaternion(turn).add(pivot).add(shift);
      // Left behind, a foot peels: its heel comes up over the ball before the leg pulls the body down.
      const more = this.peeled(f, long);
      // (Taking a step, a heel that is up stays up: it dipped for a picture before it rose.)
      const leaves = f.step >= 0 && f.extra && f.step < 0.35 * f.lasts;
      f.peel = Math.max(f.on < 0 ? 0 : more, f.peel - (f.on >= 0 ? 3 : leaves ? 0 : 5) * span);
      if (f.curl && !f.peel) {
        const way = f.heading + f.yaw;
        f.hinge.set(Math.cos(way), 0, -Math.sin(way));
      }
      this.roll(f, this.tips(f));
      // (One on its way forward counts too, in a crouch alone: it reached out straight, setting off.)
      if (f.on < 0 && dips < 0.5) continue;
      const flat = Math.min(long * 0.95, Math.hypot(hip.x - f.drawn.x, hip.z - f.drawn.z));
      const short = hip.y - f.drawn.y - Math.sqrt(long * long - flat * flat);
      if (f.on >= 0) f.short = short;
      need = Math.max(need, f.on < 0 ? short * dips : short);
    }
    // Deeper in a hard turn, or the leg left behind would come off the ground.
    const hard =
      this.still > 0
        ? 0
        : Math.max(
            this.scurry.on ? 0.4 : 0,
            MathUtils.smoothstep(Math.max(...feet.map((f) => Math.abs(f.yaw))), 0.4, 1),
          );
    const deepest = 0.05 + 0.065 * Math.max(hard * (1 - jogs), this.bears, this.rested ? 0.8 : 0);
    const sinks = Math.min(
      need,
      deepest,
      Math.max(0.05, this.drop + (this.scurry.on ? 1 : 0.7) * span),
    );
    this.drop = Math.max(sinks, this.drop * Math.exp(-9 * span));
    shift.y -= this.drop;
    shift.y += this.banked * share;

    for (const f of feet) {
      hip.setFromMatrixPosition(f.thigh.matrixWorld);
      hip.sub(pivot).applyQuaternion(turn).add(pivot).add(shift);
      f.thigh.getWorldQuaternion(was).premultiply(turn);
      place(f.thigh, hip, was);
    }
    hips.getWorldQuaternion(was).premultiply(turn);
    place(hips, hip.copy(pivot).add(shift), was);
    for (const f of feet) {
      f.thigh.updateMatrixWorld(true);
      hip.setFromMatrixPosition(f.thigh.matrixWorld);
      ankle.setFromMatrixPosition(f.foot.matrixWorld);
      f.pole.setFromMatrixPosition(f.shin.matrixWorld);
      f.pole.addScaledVector(hip, -0.5).addScaledVector(ankle, -0.5);
      // Standing, a knee goes over its own toes, not where the hips have already got to.
      // (A leg that was straight has no bend to keep: its knee goes the way its foot points.)
      const e2 = f.foot.matrixWorld.elements;
      f.pole.x += e2[4]! * 0.04;
      f.pole.z += e2[6]! * 0.04;
      f.pole.applyAxisAngle(UP, (f.yaw - hipLag) * 0.9 * this.held * share);
      this.bend(f);
    }
    this.banks(hips, low, span, fresh);
    const swung = this.scurry.on ? feet.findIndex((f) => f.on < 0) : -1;
    if (swung >= 0) shift.copy(feet[swung]!.drawn);
    this.part(share);
    if (swung >= 0)
      this.scurry.push(swung, feet[swung]!.drawn.x - shift.x, feet[swung]!.drawn.z - shift.z);

    // Up the back: the rest of the lean, and each part nearer the heading than the one below it.
    hips.updateMatrixWorld(true);
    const spin = (bone: Object3D, yaw: number, over: number, nod: number, own = UP) => {
      bone.getWorldQuaternion(was);
      was.premultiply(roll.setFromAxisAngle(UP, yaw));
      was.premultiply(roll.setFromAxisAngle(lean, over));
      if (nod) was.premultiply(roll.setFromAxisAngle(own, nod));
      setWorldRotation(bone, was);
      bone.updateMatrixWorld(true);
    };
    // About 15 breaths a minute at rest and 34 after a run, deeper too.
    const wind = MathUtils.clamp((speed - 2.5) / 3.5, 0, 1);
    this.winded += (wind - this.winded) * (1 - Math.exp(-(wind > this.winded ? 0.5 : 0.16) * span));
    this.breath += span * (0.26 + 0.32 * this.winded);
    const deep =
      share * (1 + 0.9 * this.winded) * (1 - 0.65 * MathUtils.smoothstep(speed, 0.2, 1.6));
    // In for two fifths of it, out for the rest, and a short rest.
    const b = this.breath % 1;
    const air =
      deep *
      (b < 0.4
        ? 0.5 - 0.5 * Math.cos((Math.PI * b) / 0.4)
        : 0.5 + 0.5 * Math.cos(Math.PI * Math.min(1, (b - 0.4) / 0.5)));
    side.set(Math.cos(facing), 0, -Math.sin(facing));
    // (Off the ground is in a jump, not where the ground is drawn a little under the rules'.)
    // (Nor on a crate: it stands there.)
    const leaps = model.userData.airborne === true;
    const jumps = leaps ? MathUtils.smoothstep(above, 0.2, 0.35) : 0;
    // (From the braking on: the clip that stands holds its arms away from the body, like a penguin.)
    // (And from the first push up out of a crouch: between the two clips both arms went out, and what
    // the hand holds pointed straight ahead.)
    const rises = this.gets > 0 && this.still > 0;
    const stands =
      this.still > 0 || this.brakes
        ? share * (rises ? 1 : 1 - low) * (1 - jumps) * (1 - this.fight)
        : 0;
    this.ease!.step(stands, span, fresh, rises ? 12 : undefined);
    const calm =
      this.ease!.much *
      (1 - MathUtils.smoothstep(Math.abs(hipLag - chestLag) + Math.abs(this.spins), 0.05, 0.3));
    this.near = fresh ? 0 : MathUtils.damp(this.near, calm, calm > this.near ? 3 : 40, dt);
    const round = this.ease!.looks;
    const chest = (chestLag - hipLag + 0.15 * round) / 2;
    spin(abdomen, chest, tilt * 0.3, 0);
    spin(
      torso,
      chest,
      tilt * 0.3,
      -(0.062 + 0.03 * this.ease!.much) * air - 3.2 * sag + 2 * knees,
      side,
    );
    ahead.set(Math.sin(facing), 0, Math.cos(facing));
    spin(left, 0, 0, 0.1 * air + 5 * sag, ahead);
    spin(right, 0, 0, -0.1 * air - 5 * sag, ahead);
    // The free arm is left behind, and swings on.
    spin(arm, 0, -tilt * 1.1, 0);
    // The clips leave its palm half up, as if it begged. Turned in along the whole forearm, the hand
    // hangs with its thumb ahead and its back outwards.
    ahead.setFromMatrixPosition(hand.matrixWorld);
    ahead.sub(kneeTo.setFromMatrixPosition(forearm.matrixWorld)).normalize();
    const inward = share * (0.62 + 0.5 * MathUtils.smoothstep(speed, 0.3, 1.6));
    spin(forearm, 0, 0, inward * 0.5, ahead);
    // What the right hand holds is heavy, and points where the forearm doesn't: square to it, ahead.
    const [loaded, readied, fist] = this.flung[1]!;
    const free = share * (1 - this.fight) * (1 - jumps);
    if (free && fist!.children.some((own) => own.name === 'held-item' && own.visible)) {
      // It is carried low, and swings a little: it went up beside the head at every step. And so it is
      // until the arm hangs, come to a stop: for some pictures the clip's own arm raised it again.
      const runs = MathUtils.smoothstep(speed, 3.8, 5);
      const swings = CARRIED.swings - 0.08 * runs;
      ahead.set(Math.sin(facing), 0, Math.cos(facing));
      const hangs = (from: Object3D, to: Object3D) => {
        shift.setFromMatrixPosition(to.matrixWorld);
        shift.sub(kneeTo.setFromMatrixPosition(from.matrixWorld));
        return Math.atan2(shift.dot(ahead), -shift.y);
      };
      spin(loaded!, 0, 0, hangs(loaded!, readied!) * (1 - swings) * free, side);
      const now = hangs(readied!, fist!);
      const swung = MathUtils.clamp(now - CARRIED.middle, -0.6, 0.6) * swings;
      const to = CARRIED.at + runs * CARRIED.runs + swung;
      // (In a crouch it points ahead over the knee, below the shoulder: it stood beside the ear.)
      const lies = READY.at + swung * (1 - this.held) * MathUtils.smoothstep(speed, 0.4, 1.5);
      spin(readied!, READY.out * low * free, 0, (now - MathUtils.lerp(to, lies, low)) * free, side);
    }
    spin(hand, 0, 0, inward * 0.5, ahead);
    // Standing, the eyes wander; whatever the back does, they stay level.
    const idle = share * MathUtils.smoothstep(this.still, 0.8, 2.2);
    const look = idle * 0.13 * Math.sin(t * 0.61) * Math.sin(t * 0.23 + 1);
    const gaze = (headLag - chestLag) / 2 + (look + 0.85 * round) / 2;
    spin(neck, gaze, -tilt * 0.35, 0.03 * air, side);
    spin(head, gaze, -tilt * 0.35, 0.024 * air + 2 * sag + idle * 0.03 * Math.sin(t * 0.47), side);
    this.ease!.pose(facing + chestLag * 0.5, underfoot(x, z));
    this.leap!.step(leaps, e[13]!, span, fresh);
    this.leap!.pose(
      hips,
      facing,
      share * (1 - this.fight),
      this.carries.map((carry) => (carry.has ? carry.lifted : 0)),
    );
    // Set off, let go, up or down: the arms' clips are on their way at their fastest in the very first
    // picture of that, and a hand went 20 cm in it. They go over from how they were, and how fast.
    const does = `${speed > 0.12} ${this.brakes} ${ducks(model)}`;
    if (fresh) this.goesOver!.reset();
    else if (does !== this.did) this.goesOver!.switches(ducks(model) ? 1 : 1 + DROPS * low);
    this.did = does;
    this.goesOver!.update(span, MathUtils.lerp(...TURNS, MathUtils.smoothstep(speed, 0.5, 5)));
    for (const [upper] of this.flung) upper.updateMatrixWorld(true);
    for (const carry of this.carries) carry.hung();
    this.swing(torso, hips, facing, tilt, span, fresh);
  }

  private wide = 0;
  /** How far out that may be in this picture. */
  private widest = Infinity;
  /**
   * How far round the arm with the light goes with a chest that a blow turns, a picture or two after
   * it: it stayed pointing ahead, and was flung out straight to the side as the chest went from under it.
   */
  private readonly follow = new Spring(ALONG, 1);
  get follows(): number {
    return this.follow.at;
  }
  /**
   * How far behind the shoulders are, for the arm that goes out round them: out at once, but back in
   * no faster than an arm, though a turn on the move ends between two frames.
   */
  widens(trails: number): number {
    return (this.wide = Math.max(this.wide, Math.min(this.widest, trails)));
  }

  get scurries(): boolean {
    return this.scurry.on;
  }

  /** How fast its clip moves the feet to and fro under the body (metres a second), evened out. */
  private strode(model: Object3D, dt: number): number {
    let far = 0;
    for (const f of this.feet) {
      model.worldToLocal(ankle.setFromMatrixPosition(f.foot.matrixWorld));
      far += Math.hypot(ankle.x - f.own.x, ankle.z - f.own.y) / 2;
      f.own.set(ankle.x, ankle.z);
    }
    const now = dt > 0 ? (far * sized.setFromMatrixScale(model.matrixWorld).x) / dt : 0;
    return (this.goes = dt > 0 ? MathUtils.damp(this.goes, now, 14, dt) : 0);
  }
  private goes = 0;
  /** It is slowing down, and hard. */
  private brakes = false;
  private braked = false;
  /** It sets off upright: one boot has to push. */
  private pushesOff = false;
  /** How lately it braked from a run (0 to 1). */
  private runsOut = 0;
  /** How far the knees give as it brakes (m). */
  private readonly gives = new Spring(9, 0.6);
  /** How far its hips are behind the blend as it gets up (m), how fast that changes, and what it was. */
  private weighs = 0;
  private pushes = 0;
  private tall = 0;
  /** How long it is still getting up for (s). */
  private gets = 0;
  /** It was bent double a moment ago, or lay there (s). */
  private bent = 0;
  /** Which way it last went, along the ground. */
  private readonly bound = new Vector2();

  /** How far a foot is from under its hip, along the ground. */
  private gone(f: Foot): number {
    hip.setFromMatrixPosition(f.thigh.matrixWorld);
    return Math.hypot(f.drawn.x - hip.x, f.drawn.z - hip.z);
  }

  /**
   * It has just stopped: the foot in the air goes straight down to where it will stand, not on along
   * its stride. With both up, the higher one: the other is as good as down. Run into something and
   * still drawn along it (`vx`, `vz`), it comes down at once, and that way.
   */
  private halts(vx = 0, vz = 0): void {
    const [a, b] = this.feet as [Foot, Foot];
    const up = [a, b].filter((f) => f.on < 0 && !(f.step >= 0 && f.extra));
    if (!up.length || (up.length < 2 && [a, b].some((f) => f.step >= 0 && f.extra))) return;
    const f = up.length > 1 && b.drawn.y > a.drawn.y ? b : up[0]!;
    const speed = Math.hypot(vx, vz);
    f.over = Math.max(0, speed ? this.soleOver(f) : f.hung);
    const far = Math.min(1, Math.hypot(f.x, f.z) / 0.15);
    this.lift(f, true);
    f.goal = this.heading;
    f.lasts = HALTS;
    if (!speed) {
      // From there it goes by its height over the ground alone: its clip's own on top threw it up again.
      f.lands = true;
      this.stopper = f;
      f.began = f.over;
      f.fresh = MathUtils.clamp(1 - f.over / 0.05, 0, 1) * far;
      return;
    }
    f.drops = true;
    f.lasts = MathUtils.lerp(...DOWN, MathUtils.smoothstep(f.over, 0.05, 0.25));
    f.aim.set((vx / speed) * SIDLES, (vz / speed) * SIDLES);
  }

  /**
   * It brakes from a run. The boot that is ahead comes down where the body will stop, a little further on,
   * and stays; the body comes over it, and the other one steps up beside it. (Both went on with their
   * clips, side by side and forwards, and were set down together: it skidded.)
   */
  private plants(x: number, z: number, speed: number): void {
    const { x: ex, y: ez } = this.bound;
    const left = speed ** 2 / (2 * DEFAULT_MOVEMENT.groundDeceleration);
    const along = (f: Foot) => (f.drawn.x - x) * ex + (f.drawn.z - z) * ez;
    const [a, b] = this.feet as [Foot, Foot];
    let lead = along(a) > along(b) ? a : b;
    const stays = lead.on >= 0 && along(lead) > left + 0.05;
    // (One that stands under the body already is behind it in a moment.)
    if (lead.on >= 0 && !stays && (lead === a ? b : a).on < 0) lead = lead === a ? b : a;
    const goes = (f: Foot, ahead: number, lasts: number) => {
      const own = f === a ? PLANTS.side : -PLANTS.side;
      const over = Math.max(0, f.hung);
      this.lift(f, true);
      f.goal = this.heading;
      f.lasts = lasts;
      f.lands = true;
      f.over = f.began = over;
      f.fresh = MathUtils.clamp(1 - over / 0.05, 0, 1);
      f.place = new Vector2(
        x + ex * (left + ahead) + Math.cos(this.heading) * own,
        z + ez * (left + ahead) - Math.sin(this.heading) * own,
      );
    };
    const behind = MathUtils.smoothstep(PLANTS.ahead - along(lead), 0.2, 0.8);
    if (!stays) goes(lead, PLANTS.ahead, PLANTS.soon + PLANTS.later * behind);
    lead.planted = true;
    this.stopper = lead;
    const other = lead === a ? b : a;
    if (other.on < 0) goes(other, PLANTS.by, PLANTS.beside);
  }

  /** Hands its feet over to the quick steps of a hard turn. */
  private sets(): void {
    const feet = this.feet as [Foot, Foot];
    feet.forEach((f, i) => {
      const r = this.runners[i]!;
      f.lands = false;
      r.drawn.copy(f.drawn);
      r.way = f.heading + f.yaw;
      r.high = f.high;
      // Until it is where they would have it, it keeps its height.
      f.over = Math.max(0, this.soleOver(f));
    });
    const left = feet.reduce((sum, f) => sum + wrap(this.heading - f.heading - f.yaw), 0) > 0;
    this.scurry.begin(this.runners, [feet[0].on < 0, feet[1].on < 0], left);
  }

  /** How high an ankle is at `at`, its sole on the ground there and turned by `yaw`. */
  private stands(f: Foot, at: Vector3, yaw: number): number {
    let y = -Infinity;
    for (const end of f.sole) {
      knee.copy(end).applyMatrix4(f.foot.matrixWorld);
      knee.sub(ankle.setFromMatrixPosition(f.foot.matrixWorld)).applyAxisAngle(UP, yaw);
      y = Math.max(y, underfoot(at.x + knee.x, at.z + knee.z) - knee.y);
    }
    return y;
  }

  /** The feet in a hard turn while moving: `Scurry` says where, whatever their clips do. */
  private hurry(dt: number, spin: number, vx: number, vz: number, lag: number, low: number): void {
    pivot.setFromMatrixPosition(this.bones!.hips.matrixWorld);
    this.feet.forEach((f, i) => {
      const r = this.runners[i]!;
      f.ankle.setFromMatrixPosition(f.foot.matrixWorld);
      f.foot.getWorldQuaternion(f.turn);
      f.heading = r.heading = headingOf(f.foot);
      f.high = Math.min(this.over(f, 0), this.over(f, 1));
      r.high = f.high;
      r.over.setFromMatrixPosition(f.thigh.matrixWorld).sub(pivot).applyAxisAngle(UP, lag);
      r.over.add(pivot);
    });
    // The hips come round after the heading: the feet go to where those will be, once down.
    const way = this.heading + lag * HIPS;
    const done = this.scurry.run(this.runners, dt, way, spin, lag, vx, vz, low);
    this.feet.forEach((f, i) => {
      const r = this.runners[i]!;
      const air = r.drawn.y > 0 || this.scurry.inAir(i);
      f.x = r.drawn.x - f.ankle.x;
      f.z = r.drawn.z - f.ankle.z;
      f.yaw = wrap(r.way - f.heading);
      f.curl = 0;
      const y = this.stands(f, r.drawn, f.yaw) + (air ? r.drawn.y : 0) + f.over;
      f.drawn.set(r.drawn.x, y, r.drawn.z);
      f.clear.set(0, 0, 0);
      points.forEach((p, end) => {
        p.copy(f.sole[end as 0 | 1])
          .applyMatrix4(f.foot.matrixWorld)
          .sub(f.ankle);
        p.applyAxisAngle(UP, f.yaw).add(f.drawn);
        f.ends[end as 0 | 1].set(p.x, 0, p.z);
      });
      f.on = air ? -1 : 1;
      f.at.copy(f.ends[1]);
      f.step = air ? 0 : -1;
      f.extra = false;
    });
    if (done) this.yields();
  }

  /** The clips have their feet back, and make good what is left on the way. */
  private yields(): void {
    for (const f of this.feet) {
      Object.assign(f.from, { x: f.x, z: f.z, yaw: f.yaw });
      const due = f.ankle.y + underfoot(f.drawn.x, f.drawn.z) - underfoot(f.ankle.x, f.ankle.z);
      f.over = f.drawn.y - due;
      f.kept = f.on >= 0;
      f.lowers = true;
    }
    this.scurry.end();
  }

  /** Bends a leg so that its foot is where it is drawn. */
  private bend(f: Foot): void {
    f.thigh.updateMatrixWorld(true);
    hip.setFromMatrixPosition(f.thigh.matrixWorld);
    knee.setFromMatrixPosition(f.shin.matrixWorld);
    ankle.setFromMatrixPosition(f.foot.matrixWorld);
    solveTwoBone(
      hip,
      hip.distanceTo(knee),
      knee.distanceTo(ankle),
      f.drawn,
      f.pole,
      kneeTo,
      ankleTo,
    );
    aimBone(f.thigh, hip, knee, kneeTo);
    knee.setFromMatrixPosition(f.shin.matrixWorld);
    ankle.setFromMatrixPosition(f.foot.matrixWorld);
    aimBone(f.shin, knee, ankle, ankleTo);
    // (Where its leg doesn't reach, it hangs higher than it was meant to.)
    f.hung += Math.max(0, ankleTo.y - f.drawn.y);
    was.setFromAxisAngle(UP, f.yaw).multiply(f.turn);
    if (f.peel || f.curl) was.premultiply(roll.setFromAxisAngle(f.hinge, this.tips(f)));
    setWorldRotation(f.foot, was);
  }

  /** How much higher it stays in a crouch for its shins to clear a slope (m). */
  private banked = 0;
  /** It is on its way up from the ground: its feet are set by that (`rising.ts`). */
  private rises = false;
  /**
   * It gets up, and the fall still fades out under that: what rests the fall's feet on the ground has
   * the model deep in it, and out of there the hips are not to be lifted. They stayed up for seconds.
   */
  private fades = false;

  /**
   * On a steep bank a crouch as deep as on level ground has a shin or a knee in it. Over a leg that
   * stands the hips stay as much higher as it takes, which stands the shin up; one in the air goes
   * higher itself. The hips rise evenly and hold it, so that they don't bob with each step.
   */
  private banks(hips: Object3D, low: number, dt: number, fresh: boolean): void {
    const was = fresh || this.fades ? 0 : this.banked;
    this.banked = was * Math.exp(-SHIN.sinks * dt);
    if (low < 0.01 || this.fades) return;
    hips.updateMatrixWorld(true);
    const most = Math.min(SHIN.most, fresh ? SHIN.most : was + SHIN.rises * dt);
    const [a, b] = this.feet as [Foot, Foot];
    for (let tries = 0; tries < 5; tries++) {
      let more = 0;
      let lifts = 0;
      for (const f of this.feet) {
        const deep = this.inBank(f) * low;
        if (f.on >= 0) more = Math.max(more, deep);
        else if (deep > 0.001) {
          f.drawn.y += deep;
          lifts += deep;
        }
      }
      more = Math.max(0, Math.min(more, most - this.banked));
      if (more < 0.001 && !lifts) return;
      this.banked += more;
      for (const bone of [hips, a.thigh, b.thigh]) {
        hip.setFromMatrixPosition(bone.matrixWorld);
        hip.y += more;
        bone.position.copy(bone.parent!.worldToLocal(hip));
        bone.updateMatrixWorld(true);
      }
      this.bend(a);
      this.bend(b);
    }
  }

  /** How deep a leg's knee or shin, as posed, is in a bank (m). On level ground it may kneel. */
  private inBank(f: Foot): number {
    knee.setFromMatrixPosition(f.shin.matrixWorld);
    ankle.setFromMatrixPosition(f.foot.matrixWorld);
    const h = 0.06;
    const sx = underfoot(knee.x + h, knee.z) - underfoot(knee.x - h, knee.z);
    const sz = underfoot(knee.x, knee.z + h) - underfoot(knee.x, knee.z - h);
    const steep = Math.hypot(sx, sz) / (2 * h);
    const counts = MathUtils.smoothstep(steep, SHIN.from, 2 * SHIN.from);
    if (!counts) return 0;
    let deep = 0;
    for (let k = 0; k < 4; k++) {
      kneeTo.lerpVectors(knee, ankle, (k * SHIN.at) / 3);
      const gap = kneeTo.y - underfoot(kneeTo.x, kneeTo.z) - SHIN.thick * Math.hypot(1, steep);
      deep = Math.max(deep, -gap * counts);
    }
    return deep;
  }

  /** Where the leg in the air would brush the other, it goes further out, knee and foot. */
  private part(share: number): void {
    const [a, b] = this.feet as [Foot, Foot];
    const late = this.short > 0.5 && a.on < 0 && b.on < 0 && a.step < 0 && b.step >= 0;
    const f = a.on < 0 && !late ? a : b;
    if (f.on >= 0 || share < 1) return;
    const other = f === a ? b : a;
    // (A little each frame: a foot that jumps is worse than two calves that touch.)
    let left = 0.2;
    for (let tries = 0; tries < 4; tries++) {
      const from = this.still > 0 ? BRUSH : NEARS;
      let least = from;
      let low = 0;
      let otherLow = 0;
      const shins = [f, other].map((leg) => [
        new Vector3().setFromMatrixPosition(leg.shin.matrixWorld),
        new Vector3().setFromMatrixPosition(leg.foot.matrixWorld),
      ]) as [[Vector3, Vector3], [Vector3, Vector3]];
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 8; j++) {
          hip.lerpVectors(...shins[0], i / 8).sub(knee.lerpVectors(...shins[1], j / 8));
          if (hip.length() >= least) continue;
          least = hip.length();
          low = i / 8;
          otherLow = j / 8;
          side.copy(hip);
        }
      if (least >= (tries ? BRUSH : from)) return;
      side.y = 0;
      side
        .normalize()
        .multiplyScalar(
          Math.max(0, BRUSH - least) * 1.15 + (tries || this.still > 0 ? 0 : (NEARS - least) * 0.3),
        );
      f.pole.addScaledVector(side, 3 * (1 - low));
      other.pole.addScaledVector(side, -3 * (1 - otherLow));
      // (A knee goes half as far as its foot.)
      side.multiplyScalar(1 / (0.7 + 0.3 * low)).clampLength(0, left);
      left -= side.length();
      f.clear.add(side);
      f.drawn.add(side);
      f.x += side.x;
      f.z += side.z;
      this.bend(f);
      this.bend(other);
    }
  }

  /** What hangs loose comes after: the pack lifts off the back and drops on to it, the hem swings. */
  private swing(
    torso: Object3D,
    hips: Object3D,
    facing: number,
    tilt: number,
    dt: number,
    fresh: boolean,
  ): void {
    const [pack, tail, ...hems] = this.loose;
    if (!pack) return;
    const behind = (bone: Object3D, rise: Spring, yaw: Spring) => {
      const { elements: m } = bone.matrixWorld;
      const y = m[13]!;
      const own = this.heading + wrap(Math.atan2(m[8]!, m[10]!) - facing);
      if (fresh) {
        rise.set(y);
        yaw.set(own);
      }
      return [
        MathUtils.clamp(rise.to(y, dt) - y, -0.03, 0.03),
        MathUtils.clamp(yaw.to(own, dt) - own, -0.16, 0.16),
      ] as const;
    };
    const [up, round] = behind(torso, this.packRise, this.packYaw);
    // Up it goes a little, and out from the back about its straps; never into the back.
    // (The bones measure in the model's own units, not in metres.)
    const unit = 0.45 / pack.bone.parent!.getWorldScale(shift).y;
    pack.bone.position.copy(shift.set(0, unit * up, 0).applyQuaternion(pack.turn)).add(pack.at);
    bend.set(2.2 * Math.abs(up) + 0.25 * tilt, 0.6 * round, 0.35 * round);
    pack.bone.quaternion.copy(pack.turn).multiply(was.setFromEuler(bend));
    const [lift, sway] = behind(hips, this.hemRise, this.hemYaw);
    // It turns late, and flares as the hips drop: only ever outwards, so that no thigh shows through.
    was.setFromEuler(bend.set(0, 0.8 * sway, 0));
    // (Bent low, the seat fills it: wider then, or a thigh going back cuts through its edge.)
    const flare = 1.05 + 3 * Math.abs(lift) + TAIL.wider * this.crouched;
    // Across it is half as much there: the thighs hold it out already, and it stood off like a skirt.
    const across = 1 + (flare - 1) * (1 - 0.5 * this.crouched);
    for (const hem of hems) {
      hem.bone.quaternion.copy(hem.turn).multiply(was);
      hem.bone.scale.set(across, 1, flare);
    }
    // The shirt's back hangs from the hips: a thigh that goes back lifts it, and under thighs folded
    // forward it lies on the seat.
    if (!tail) return;
    // (Its rest turns the hips' own axes to the model's.)
    hips.matrixWorld.decompose(shift, was, sized);
    was.multiply(tail.turn).invert();
    const back = Math.min(
      ...this.feet.map((f) => {
        const { elements: m } = f.thigh.matrixWorld;
        shift.set(m[4]!, m[5]!, m[6]!).normalize().applyQuaternion(was);
        return Math.atan2(shift.z, -shift.y);
      }),
    );
    const turns =
      Math.min(0, back + TAIL.slack * (1 - this.crouched)) * TAIL.back +
      Math.max(0, back) * TAIL.fore * (1 - this.crouched);
    // In a sneak it goes round with the thighs, half as far, not stiffly along with the hips.
    const [l, r] = this.feet.map((f) => f.thigh.matrixWorld.elements) as [
      Matrix4Tuple,
      Matrix4Tuple,
    ];
    shift.set(l[4]! - r[4]!, l[5]! - r[5]!, l[6]! - r[6]!).applyQuaternion(was);
    const steps = MathUtils.clamp(-TAIL.steps * shift.z, -0.2, 0.2) * this.crouched;
    tail.bone.quaternion
      .copy(tail.turn)
      .multiply(was.setFromEuler(bend.set(-turns, 0.8 * sway + steps, 0)));
    tail.bone.scale.set(across, 1, flare);
  }

  /** Whether it is setting off in a crouch, straight on. */
  private goesLow(speed: number): boolean {
    return (
      this.still <= 0 &&
      this.crouched > CARRIES.low &&
      speed < CARRIES.speed &&
      this.goesFor < CARRIES.lasts &&
      this.since > CARRIES.turned
    );
  }

  /** How high an end of a sole is over the ground as drawn, in its clip. */
  private over(f: Foot, i: 0 | 1): number {
    const p = points[i].copy(f.sole[i]).applyMatrix4(f.foot.matrixWorld);
    return p.y - underfoot(p.x, p.z);
  }

  /** Where a foot is drawn: held to the ground while its clip has it down, and else on its way back. */
  private stand(
    f: Foot,
    dt: number,
    speed: number,
    fresh: boolean,
    lag: number,
    share: number,
    rootX: number,
    rootZ: number,
  ): void {
    const beforeX = f.ankle.x;
    const beforeZ = f.ankle.z;
    f.ankle.setFromMatrixPosition(f.foot.matrixWorld);
    f.foot.getWorldQuaternion(f.turn);
    const heading = headingOf(f.foot);
    const moved = fresh || dt <= 0 ? 0 : Math.hypot(f.ankle.x - beforeX, f.ankle.z - beforeZ) / dt;
    const spun = fresh ? 0 : wrap(heading - f.heading);
    f.heading = heading;
    let curl = 0;
    let lands = false;
    // The lower end of the sole is the one it stands on.
    const heel = this.over(f, 0);
    const ball = this.over(f, 1);
    const low = heel < ball - 0.004 ? 0 : 1;
    const height = Math.min(heel, ball);
    f.high = height;
    // Once down it stays, however its clip slides beneath it while one gait blends into another; but
    // if its clip has gone on well ahead of it, it goes after as soon as that lifts.
    if (this.still <= 0 || f.on < 0) f.kept = false;
    // Braking, its clip draws a foot set ahead back under the body: low over the ground, it is down.
    const back =
      (f.wasX - f.ankle.x - f.x) * this.bound.x + (f.wasZ - f.ankle.z - f.z) * this.bound.y;
    if (!this.brakes && this.still <= 0) f.planted = false;
    const caught = this.brakes && f.on < 0 && f.step < 0 && height < 0.03 && back > 0;
    if (caught) {
      f.x = f.wasX - f.ankle.x;
      f.z = f.wasZ - f.ankle.z;
    }
    const rests = this.still > 0 || this.brakes;
    // (Stood there a while, it stays, however far its clip has it over the bank: it hung there for good.)
    const settled = this.still > 0.5 && this.crouched < 0.2;
    const other = this.feet[f === this.feet[0] ? 1 : 0]!;
    // Setting off low, one boot must carry: as it goes down the foot behind takes a step of its own,
    // and its clip had the other up before that was over. Both went along, and it seemed to float.
    hip.setFromMatrixPosition(f.thigh.matrixWorld);
    const goesLow = this.goesLow(speed);
    const carries =
      goesLow &&
      f.on >= 0 &&
      other.on < 0 &&
      Math.hypot(f.drawn.x - hip.x, f.drawn.z - hip.z) < CARRIES.reach;
    const pushes =
      this.pushesOff &&
      f.on >= 0 &&
      other.on < 0 &&
      Math.hypot(f.drawn.x - hip.x, f.drawn.z - hip.z) < PUSHES.reach;
    const down =
      pushes ||
      f.kept ||
      (f.planted && f.on >= 0) ||
      caught ||
      carries ||
      ((f.step < 0 || (!f.extra && f.step > 0.1)) &&
        (f.on >= 0
          ? height < (settled ? 1 : rests ? 0.07 : f.x * f.x + f.z * f.z > 0.04 ? 0.018 : 0.035)
          : this.still > 0
            ? height < 0.022 || (f.step < 0 && this.still > 0.6 && this.crouched > 0.5)
            : height < 0.016 && moved < 0.6 + 1.25 * speed));
    if (down) {
      f.pushed = pushes;
      // The foot turns about its ankle, so both ends of the sole go round with it.
      if (f.on >= 0) f.yaw -= spun;
      for (const p of points) p.sub(f.ankle).applyAxisAngle(UP, f.yaw).add(f.ankle);
      const p = points[low];
      if (f.on < 0) {
        f.lowers = false;
        f.at.set(p.x + f.x, 0, p.z + f.z);
      } else {
        // Rolled from heel to ball, it stands where that end was drawn, not where its clip is by now.
        if (f.on !== low) f.at.copy(f.ends[low]);
        f.x = f.at.x - p.x;
        f.z = f.at.z - p.z;
      }
      f.on = low;
      points.forEach((end, i) => f.ends[i]!.set(end.x + f.x, 0, end.z + f.z));
      f.step = -1;
    } else {
      // Its clip lifts it: it leaves from where it stood.
      if (f.on >= 0) {
        this.lift(f, false);
        // (Held down while its clip had it up already: from the ground, not from up there.)
        if (f.pushed) f.over = -Math.max(0, height);
      }
      f.pushed = false;
      // In the air it goes round with the hips, not with the heading, which turns in a blink; a step
      // of its own goes to the heading it was given.
      // (Where they will be, once a hard turn at a jog has it down.)
      const to =
        f.step >= 0 && f.extra ? f.goal - this.heading : lag * (1 - (1 - SOON) * this.short);
      let from = 0;
      let aside = 0;
      // (To its last picture: there it fell back to its place, 25 cm in one.)
      const only = f.lands;
      if (f.step >= 0) {
        const hurries = f.extra && goesLow;
        f.step += dt * (hurries ? CARRIES.hurry : 1);
        const k = Math.min(1, f.step / f.lasts);
        // (A step of its own is over its place before it touches down.)
        from =
          1 - (f.extra ? MathUtils.smootherstep(k, 0.04, 0.88) : MathUtils.smootherstep(k, 0, 1));
        // (And one that was on its way goes on as fast as it was: begun again from rest it hung back.)
        if (f.lands)
          from = MathUtils.lerp(from, Math.max(0, 1 - k / 0.88) ** 2, Math.min(1, f.began / 0.05));
        f.from.yaw -= spun;
        if (f.extra) {
          aside = 0.11 * Math.sin(Math.PI * from) * Math.min(1, Math.abs(f.from.yaw - to));
          // The heel leaves first and the toe last, and the heel is the first down again.
          curl = 0.5 * Math.sin(Math.PI * Math.min(1, k / 0.55)) - 0.08 * smooth(k, 0.5, 0.68, 0.9);
          if (f.shuffles) curl *= SHUFFLES.curl;
          curl *= this.creeps(f, to);
          if (f.lands) curl = 0;
        }
        if (k >= 1) {
          f.step = -1;
          lands = f.extra;
          f.lands = false;
          if (lands) this.landing.rate -= 0.13;
        }
      }
      const [px, pz] = [f.ankle.x - rootX, f.ankle.z - rootZ];
      const reach = 1 - SHORTER * this.short;
      const [c, n] = [Math.cos(to) * reach - 1, Math.sin(to) * reach];
      // A step of its own leaves from where the foot stood, however the clip is turned meanwhile.
      const own = lands || (f.step >= 0 && f.extra);
      const [fx, fz] = own ? [f.left.x - f.ankle.x, f.left.z - f.ankle.z] : [f.from.x, f.from.z];
      f.x = fx * from + (px * c + pz * n) * (1 - from);
      f.z = fz * from + (pz * c - px * n) * (1 - from);
      if (own) {
        if (speed < 0.12 && !only) f.aim.multiplyScalar(Math.exp(-15 * dt));
        f.x += f.aim.x * (1 - from);
        f.z += f.aim.y * (1 - from);
        if (f.place) {
          f.x = (f.left.x - f.ankle.x) * from + (f.place.x - f.ankle.x) * (1 - from);
          f.z = (f.left.z - f.ankle.z) * from + (f.place.y - f.ankle.z) * (1 - from);
        } else if (only) {
          // One ahead of its place stays there: drawn back, it slid over the ground as it landed.
          const { x: ex, y: ez } = this.bound;
          const back = (f.left.x - f.ankle.x - f.x) * ex + (f.left.z - f.ankle.z - f.z) * ez;
          const much = MathUtils.clamp(back, 0, AHEAD);
          f.x += ex * much;
          f.z += ez * much;
        }
      }
      f.yaw = f.from.yaw * from + to * (1 - from);
      if (aside) {
        // Round the foot that stands, not over it.
        const other = this.feet[f === this.feet[0] ? 1 : 0]!;
        const [ox, oz] = [f.ankle.x + f.x - other.drawn.x, f.ankle.z + f.z - other.drawn.z];
        const near = Math.max(0.2, Math.hypot(ox, oz));
        f.x += (ox / near) * aside;
        f.z += (oz / near) * aside;
      }
      f.x += f.clear.x;
      f.z += f.clear.z;
      f.clear.multiplyScalar(Math.exp(-5 * dt));
      if (lands) {
        for (const [i, p] of points.entries()) {
          p.sub(f.ankle).applyAxisAngle(UP, f.yaw).add(f.ankle);
          f.ends[i]!.set(p.x + f.x, 0, p.z + f.z);
        }
        f.on = low;
        f.lowers = false;
        f.at.copy(f.ends[low]);
      }
    }
    if (f.on < 0 && !fresh && !(f.step >= 0 && f.extra) && !lands) {
      // In the air it keeps to its own side of the other, across the hips: legs pass, never cross.
      const other = this.feet[f === this.feet[0] ? 1 : 0]!;
      const own = f === this.feet[0] ? 1 : -1;
      const way = this.heading + lag;
      const across =
        (Math.cos(way) * (f.ankle.x + f.x - other.drawn.x) -
          Math.sin(way) * (f.ankle.z + f.z - other.drawn.z)) *
        own;
      // (Not all at once: it may just have been let go anywhere.)
      const eased = f.step < 0 ? 1 : MathUtils.smoothstep(f.step, 0, 0.18);
      // With both in the air, at a jog, the one that has just left the ground gives way.
      const first = f.step < 0 && other.on < 0 && other.step >= 0 ? 1 - this.short : 1;
      const much = MathUtils.clamp(APART - across, 0, 0.3) * eased * first * own * share;
      f.x += Math.cos(way) * much;
      f.z -= Math.sin(way) * much;
    }
    f.curl = curl;
    let rise =
      f.step >= 0 && f.extra
        ? Math.sin(Math.PI * Math.min(1, f.step / f.lasts)) *
          (0.036 + 0.05 * Math.min(0.4, Math.hypot(f.from.x, f.from.z))) *
          (f.shuffles ? SHUFFLES.rise : 1) *
          this.creeps(f, f.goal - this.heading) *
          // (One that is up already only comes down.)
          (f.lands ? f.fresh : MathUtils.clamp(1 - f.over / 0.05, 0, 1))
        : 0;
    // (One that goes some way is picked up for it, in a crouch too: it went along flat.)
    if (f.step >= 0 && f.extra && !f.lands && !f.shuffles) {
      // (As far as it goes, not as its clip had it when it left: that is still on its way down itself.)
      const goes = Math.hypot(f.left.x - f.ankle.x - f.aim.x, f.left.z - f.ankle.z - f.aim.y);
      const far = MathUtils.smoothstep(Math.max(goes, Math.hypot(f.from.x, f.from.z)), 0.12, 0.3);
      const low = MathUtils.smoothstep(this.crouched, 0.3, 0.8);
      rise = Math.max(rise, PICKS * low * far * Math.sin(Math.PI * Math.min(1, f.step / f.lasts)));
    }
    // (One that comes forward from behind as it stops, too: its toe was dragged along.)
    if (f.step >= 0 && f.lands && this.crouched < 0.5) {
      const to = f.place ? f.place.x - f.left.x : f.ankle.x - f.left.x;
      const on = f.place ? f.place.y - f.left.z : f.ankle.z - f.left.z;
      const far = MathUtils.smoothstep(to * this.bound.x + on * this.bound.y, 0.15, 0.4);
      const up = STEPS_UP * far * Math.sin(Math.PI * Math.min(1, f.step / f.lasts));
      // (As high as that in all: one still up as it is let go sank first, and hopped.)
      rise = Math.max(rise, up - Math.max(0, f.over));
    }
    f.drawn.set(f.ankle.x + f.x, f.ankle.y + rise, f.ankle.z + f.z);
    // The ground may lie otherwise there than under the clip's foot.
    f.drawn.y += underfoot(f.drawn.x, f.drawn.z) - underfoot(f.ankle.x, f.ankle.z);
    f.drawn.y += f.over;
    if (f.step >= 0 && (f.drops || f.lands)) f.drawn.y -= f.lands ? height : Math.max(0, height);
    // However low its clip has it, and whichever way the slope runs there, its sole stays above.
    let lowest = 1;
    for (const end of f.sole) {
      knee.copy(end).applyMatrix4(f.foot.matrixWorld).sub(f.ankle).applyAxisAngle(UP, f.yaw);
      knee.add(f.drawn);
      lowest = Math.min(lowest, knee.y - underfoot(knee.x, knee.z));
    }
    // (And run into something, it is set down where it is: held up behind, it hangs there.)
    // (Past a planted one it may rise: held down there as well, the one left behind dragged its toe.)
    const planted = this.feet[f === this.feet[0] ? 1 : 0]!.on >= 0;
    // (But not as it turns right about: the shins would come too near to each other.)
    const free = planted ? 1 - MathUtils.smoothstep(this.swung, 1.05, 1.3) : 0;
    f.rises = MathUtils.damp(f.rises, free, this.swung > 1.05 ? 60 : planted ? 20 : 12, dt);
    // (Nor at a jog as fast as this: low over the ground a quick foot skates.)
    const goes = dt > 0 ? Math.hypot(f.drawn.x - f.wasX, f.drawn.z - f.wasZ) / dt : 0;
    const quick =
      fresh || dt <= 0 || f.on >= 0
        ? 0
        : MathUtils.smoothstep(this.pace, 2.2, 3) *
          (1 - MathUtils.smoothstep(this.swung, 1.15, 1.6)) *
          (1 - this.crouched) *
          MathUtils.smoothstep(goes, 1, 3);
    f.wasX = f.drawn.x;
    f.wasZ = f.drawn.z;
    f.quick = quick > f.quick ? quick : MathUtils.damp(f.quick, quick, 22, dt);
    const most = Math.max(
      MathUtils.lerp(SKIMS, CLEARS, f.rises) * (1 - this.halted),
      CLEARS * f.quick,
    );
    if (f.on < 0 && !f.lands && lowest > most) {
      const over = lowest - most;
      const skims =
        (0.5 * most * Math.tanh((2 * over) / Math.max(most, 1e-3)) - over) * f.low * share;
      f.drawn.y += skims;
      lowest += skims;
    }
    if (f.on < 0 && !f.lands) {
      const lifts = Math.max(0, OVER * f.quick - lowest) * Math.max(f.low, this.halted) * share;
      f.lifts =
        lifts > f.lifts
          ? MathUtils.damp(f.lifts, lifts, 40, dt)
          : Math.max(lifts, f.lifts - 0.6 * dt);
    } else f.lifts = 0;
    f.drawn.y += f.lifts;
    lowest += f.lifts;
    // In a sneak one that is ahead and all but there comes down: it hung over its place for a while, and
    // then it was down in one picture.
    const before =
      (f.drawn.x - rootX) * Math.sin(this.heading) + (f.drawn.z - rootZ) * Math.cos(this.heading);
    const there =
      f.on < 0 && this.still <= 0 && !f.extra
        ? this.crouched *
          MathUtils.smoothstep(before, 0.1, 0.3) *
          (1 - MathUtils.smoothstep(goes, 0.6, 3))
        : 0;
    f.comes = fresh ? 0 : MathUtils.damp(f.comes, f.on < 0 ? there : f.comes * 0.5, 16, dt);
    const drops = Math.max(0, lowest - 0.006) * f.comes;
    f.drawn.y -= drops;
    lowest -= drops;
    // Nor is one that stands far off the ground.
    const upright = this.held * (1 - this.crouched);
    if (f.on >= 0 && this.still <= 0)
      f.drawn.y -= Math.max(0, lowest - MathUtils.lerp(0.02, 0.004, upright));
    // Standing across a slope, the lower foot would hang in the air: its step ends on the ground.
    else if (this.still > 0 && (f.on >= 0 || (f.step >= 0 && f.extra))) {
      const left = f.on >= 0 ? 0 : 1 - Math.min(1, f.step / f.lasts);
      // (One set down ahead at once: as its clip had it up still, it came up 4 cm again.)
      const much = (f.planted ? 1 : upright) * MathUtils.smoothstep(1 - left, 0.4, 1);
      f.drawn.y -= Math.max(0, lowest - (f.on >= 0 ? 0.004 : 0.016) - 0.06 * left) * much;
    } else if (f.step < 0)
      // (Nor one its clip has standing there, that never had to step.)
      f.drawn.y -=
        Math.max(0, lowest - 0.004) * upright * MathUtils.smoothstep(this.still, 0.2, 0.5);
    // (And not on the ground before it is there: it would slide the last bit.)
    // (One that only comes down is not on the ground before it has slowed down: it skated.)
    const clears = f.lands ? 0.02 * MathUtils.smoothstep(goes, 0.4, 1.4) : 0;
    const over = f.step >= 0 && f.extra ? Math.max(rise, 0.012 + clears) : rise;
    const lifted =
      Math.max(0, over - lowest) * ((f.step >= 0 && f.extra) || f.over < -0.002 ? 1 : this.held);
    f.drawn.y += lifted;
    f.hung = this.soleOver(f);
  }

  /** How much of its lift a step of a foot's own keeps, that ends turned to `to`: less down in a crouch. */
  private creeps(f: Foot, to: number): number {
    // (Coming round, it needs all of it to pass the other.)
    const straight = 1 - MathUtils.smoothstep(Math.abs(wrap(f.from.yaw - to)), 0.15, 0.6);
    const near = f.closes ? 1 - MathUtils.smoothstep(Math.hypot(f.from.x, f.from.z), 0.1, 0.4) : 0;
    return (
      1 - (1 - CREPT) * Math.max(MathUtils.smoothstep(this.crouched, 0.2, 0.8), near) * straight
    );
  }

  /** How high a foot's sole is over the ground where it is drawn. */
  private soleOver(f: Foot): number {
    return f.drawn.y - this.stands(f, f.drawn, f.yaw);
  }

  /** How far a foot must peel for a leg `long` metres long to reach it from `hip` (radians). */
  private peeled(f: Foot, long: number): number {
    // (Come to rest it stands flat, and the hips give: its heel popped up as it stood there.)
    if (f.on < 0 || this.rested) return 0;
    // Over the ball, between the way it points and the way the hip has gone; one ahead of it can't.
    const own = f.heading + f.yaw;
    const gone = Math.atan2(hip.x - f.drawn.x, hip.z - f.drawn.z);
    const aside = wrap(gone - own);
    if (Math.abs(aside) > 1.75) return 0;
    const way = own + aside / 2;
    f.hinge.set(Math.cos(way), 0, -Math.sin(way));
    // No further than on its toes, its clip's own share counted.
    kneeTo.setFromMatrixColumn(f.foot.matrixWorld, 1).normalize();
    const down = Math.asin(MathUtils.clamp(-kneeTo.y, -1, 1));
    // (Upright, a heel its clip has lifted at all goes no higher: a walk and a run are their clips'.)
    const most =
      Math.min(0.9, 1.2 - down) *
      (down > TOES ? Math.max(this.crouched, this.braces, this.bears) : 1);
    for (let a = 0; a < most; a += 0.06) {
      ankleTo.copy(f.drawn);
      this.roll(f, a);
      const reached = f.drawn.distanceTo(hip) <= long;
      f.drawn.copy(ankleTo);
      if (!reached) continue;
      // (To the hair: by whole steps of it a heel twitched up a centimetre and down again.)
      let [least, enough] = [Math.max(0, a - 0.06), a];
      for (let k = 0; a && k < 4; k++) {
        const half = (least + enough) / 2;
        this.roll(f, half);
        if (f.drawn.distanceTo(hip) <= long) enough = half;
        else least = half;
        f.drawn.copy(ankleTo);
      }
      return enough;
    }
    return Math.max(0, most);
  }

  /** How far a foot is tipped over its ball in all: left behind, or by the step it takes. */
  private tips(f: Foot): number {
    return f.curl > 0 ? Math.max(f.peel, f.curl) : f.peel + f.curl;
  }

  /** Turns a foot's ankle up and over the ball it stands on. */
  private roll(f: Foot, angle: number): void {
    if (!angle) return;
    kneeTo.copy(f.sole[1]).applyMatrix4(f.foot.matrixWorld).sub(f.ankle).applyAxisAngle(UP, f.yaw);
    kneeTo.add(f.drawn);
    f.drawn.sub(kneeTo).applyAxisAngle(f.hinge, angle).add(kneeTo);
  }

  /** One or a little more or less: always the same row of them, but no beat in it. */
  private about(): number {
    this.chance = (this.chance * 1103 + 377) % 9973;
    return 1 + VARIES * ((2 * this.chance) / 9973 - 1);
  }

  /**
   * A foot left too far from where the body needs it takes a step there, one at a time. In a turn the
   * foot on its inner side opens first and the outer one follows round it, as often as it takes: so
   * neither ever has to cross the other.
   */
  private settle(vx: number, vz: number): void {
    const stopped = this.still > 0 && this.still < 0.5 && !this.rested && this.ducks <= 0;
    const waits = this.still > 0.07 || stopped;
    // (As good as down is down for the one that closes up to it: after a wait it was a step too many.)
    const lands = (f: Foot) =>
      stopped && (f.step > 0.7 * f.lasts || (f.lands && f.step > 0 && f.hung < 0.03));
    if (this.feet.some((f) => f.step >= 0 && f.extra && !lands(f))) return;
    // It goes to where the body will face once it is down.
    const lead = waits ? this.spins * TURNING[0] : 0;
    const off = (f: Foot) => Math.hypot(f.x, f.z) + (waits ? 0.16 : 0.34) * Math.abs(f.yaw);
    const [a, b] = this.feet as [Foot, Foot];
    let f = off(a) > off(b) ? a : b;
    // (The one it stopped with from a run stays where it was set.)
    if (f.planted) f = f === a ? b : a;
    let goal = 0;
    let lasts = STEP;
    const behind = (a.yaw + b.yaw) / 2 - lead;
    const turns = Math.abs(behind) > (waits ? 0.3 : 0.6);
    if (turns) {
      const inner = behind < 0 ? a : b;
      const outer = inner === a ? b : a;
      const way = -Math.sign(behind);
      // How far each has still to go; the inner one leads until it is a good way open.
      const [i, o] = [way * (lead - inner.yaw), way * (lead - outer.yaw)];
      const much = MathUtils.smoothstep(Math.abs(behind), 0.3, 1);
      const opens = MathUtils.lerp(...OPENS, much) * this.about();
      lasts = MathUtils.lerp(...TURNING, much) * this.about();
      f = o - i < 0.3 && i > 0.1 ? inner : outer;
      goal = lead - way * Math.max(0, f === inner ? o - opens : i);
    }
    if (turns) this.rested = false;
    else if (waits && this.sidles(vx, vz)) return;
    else if (stopped && Math.hypot(vx, vz) < 0.12) {
      // The other follows, in one go with the other's landing: a moment later it was a twitch.
      // (Never the one it stopped with: that stays where it came down.)
      if (f === this.stopper) f = f === a ? b : a;
      const leads = f === a ? b : a;
      if (leads.on < 0 && !(leads.extra && lands(leads))) return;
      if (f.on < 0 && f.step >= 0 && f.extra) return;
      // (Its clip is still on its way to the stand at first, and the foot falls behind that.)
      this.rested = off(f) < FOLLOWS && this.still > 0.1;
      if (off(f) < FOLLOWS) return;
      // (One set down well ahead comes back a part of the way only: nobody steps back to stand.)
      const ahead = (f.drawn.x - f.ankle.x) * this.bound.x + (f.drawn.z - f.ankle.z) * this.bound.y;
      this.lift(f, true);
      f.goal = this.heading;
      f.closes = true;
      if (ahead > FOLLOWS && this.crouched < 0.5)
        f.place = new Vector2(f.ankle.x + this.bound.x * KEEPS, f.ankle.z + this.bound.y * KEEPS);
      return;
    }
    // (One set down ahead is short for a moment only: the body comes over it.)
    hip.setFromMatrixPosition(f.thigh.matrixWorld);
    const ahead = (f.drawn.x - hip.x) * vx + (f.drawn.z - hip.z) * vz > 0;
    // (Nor does a step help one that stands just where its clip has it, on lower ground: it took one
    // after the other there, for good.)
    const strained =
      f.short > (this.rested ? 0.11 : 0.05) && (waits ? off(f) > 0.03 || this.still < 0.5 : !ahead);
    // Walking off again, the other must stand, and its clip not be about to lift it.
    const other = f === a ? b : a;
    if (!waits && (other.on < 0 || other.high > 0.035) && !(strained && f.short > 0.12)) return;
    // (Down well ahead at the last moment, in slow pictures, it stays too: half a second on it was set back.)
    const late = waits && !this.rested && this.still >= 0.5 && this.still < 0.7;
    if (late && !strained && !turns && off(f) < FOLLOWS && this.feet.every((own) => own.on >= 0))
      this.rested = true;
    const stays = !waits || this.rested ? 0.45 : this.still > CLOSES.after ? CLOSES.from : STAYS;
    if (f.on < 0 || (off(f) < stays && !strained && !(turns && waits))) return;
    this.lift(f, true);
    f.goal = this.heading + goal;
    f.lasts = lasts;
  }

  /**
   * Drawn along sideways without walking: the foot on that side goes first and the other closes up
   * to it, and then both stand until the body is over them again. Says whether that is what it does.
   */
  private sidles(vx: number, vz: number): boolean {
    const speed = Math.hypot(vx, vz);
    if (speed < 0.12) return false;
    const along = (at: { x: number; z: number }) => (at.x * vx + at.z * vz) / speed;
    const [a, b] = this.feet as [Foot, Foot];
    const lead = along(a.drawn) > along(b.drawn) ? a : b;
    const other = lead === a ? b : a;
    const [first, last] = [along(lead), along(other)];
    const closes = last < first - 0.05;
    if (!closes && first > -SIDLES) return true;
    const f = closes ? other : lead;
    if (f.on < 0) return true;
    this.lift(f, true);
    f.goal = this.heading;
    // (The faster it is drawn, the quicker: else the body would be gone before the other came.)
    f.lasts = MathUtils.clamp(0.13 / speed, 0.15, 0.2);
    const to = closes ? first - speed * f.lasts : SIDLES;
    f.aim.set((vx / speed) * to, (vz / speed) * to);
    f.shuffles = true;
    return true;
  }

  private lift(f: Foot, extra: boolean): void {
    f.step = 0;
    f.short = 0;
    f.on = -1;
    f.extra = extra;
    f.shuffles = f.drops = f.lands = f.closes = f.planted = false;
    f.place = null;
    f.began = 0;
    f.lasts = STEP;
    f.clear.set(0, 0, 0);
    f.aim.set(0, 0);
    f.left.set(f.ankle.x + f.x, 0, f.ankle.z + f.z);
    f.from.x = f.x;
    f.from.z = f.z;
    f.from.yaw = f.yaw;
  }
}

/** How much higher than the terrain the one that is posed now stands, on something (m). */
let raised = 0;
const underfoot = (x: number, z: number): number => terrain(x, z) + raised;

/** Puts a bone at a place in the world, turned so. */
function place(bone: Object3D, at: Vector3, world: Quaternion): void {
  bone.position.copy(bone.parent!.worldToLocal(at));
  setWorldRotation(bone, world);
}

const UP = new Vector3(0, 1, 0);
const up = new Vector3();
const lean = new Vector3();
const shift = new Vector3();
const sized = new Vector3();
const pivot = new Vector3();
const hip = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const kneeTo = new Vector3();
const ankleTo = new Vector3();
const side = new Vector3();
const ahead = new Vector3();
const points = [new Vector3(), new Vector3()] as const;
const turn = new Quaternion();
const roll = new Quaternion();
const was = new Quaternion();
const bend = new Euler();
