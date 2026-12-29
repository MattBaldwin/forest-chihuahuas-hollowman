/**
 * Keeping the one the player fights on the screen (#310). A dodge carries the player well past the
 * edge of an upright phone's narrow view, just when they most need to see who they dodged. The view
 * turns after the target, only as far as it takes to keep it well inside the picture, and gives way
 * to the player: dragging the view hands it over until the next dodge or swing.
 */
import { clamp, wrapAngle } from '@fch/shared';
import { GroupLook } from './group-look';

/** The target is kept this far inside the picture's half width (NDC): the body is wide itself. */
export const KEEP_WITHIN = 0.69;
/**
 * The view turns this fast at most (rad/s: 120 degrees a second, about what an eye follows without
 * discomfort), and takes this long to get there and to stop again (s).
 */
export const EASY = (120 * Math.PI) / 180;
const RAMP = 0.13;
/** Someone about to leave the screen comes first: up to this fast (rad/s: 200 degrees a second). */
export const FASTEST = (200 * Math.PI) / 180;
/**
 * Where that begins and is whole: how far out they would soon be if it only turned at ease, in half
 * widths (NDC). Held sideways, a phone's view is wide enough that it never comes to that.
 */
const LEAVING = [0.75, 0.9] as const;
/** It aims for where the player will be this much later (s). */
const AHEAD = 0.2;
/** The search for the turn goes in strides of this (rad), then halves the last one this often. */
const STRIDE = 0.1;
const SEARCH = 7;

/**
 * Coming round to someone, they end at least this far beside the player (NDC; less in a wide view:
 * `BESIDE_WIDE` over its half width) and this far in.
 */
const BESIDE = 0.3;
const BESIDE_WIDE = 0.15;
const WELL_IN = 0.45;
/** …and no further than this off the look (rad). */
const AHEAD_OF = (50 * Math.PI) / 180;
/** Half a body's breadth, arms and all (m): how much of them could be under a button. */
const BREADTH = 0.28;
/** Struck, they reel further out than they stand: this much to each side (m) should show. */
const REELS_OUT = 0.6;
/**
 * With the stick held on, the view helps a strike along by no more than this (rad), and this fast at
 * most (rad/s: 1.9 degrees in a 30 fps frame), from the press on.
 */
const STRIKE_TURN = (19.5 * Math.PI) / 180;
const STRIKE_RATE = (57 * Math.PI) / 180;
/**
 * It follows the blow at whom the player strikes at over so long (s), setting off and stopping softly; longer
 * for a wide turn, which goes this fast at most (rad/s: 2 degrees in a 30 fps frame).
 */
const LEANS_FOR = 0.35;
const LEAN_RATE = (60 * Math.PI) / 180;
/** …and only the first blow of a chain: one asked for no later than this after it began (s). */
const FIRST_BLOW = 0.25;
/** With several to weigh it goes slowly: at the pace of a strike the whole forest swept by (rad/s). */
const GROUP_RATE = (32 * Math.PI) / 180;
/** Struck at, all of them is this far inside the picture's half width (NDC). */
const WHOLE = 0.95;

/** What the turn needs of the view (`ThirdPersonCamera.framing`), in metres and NDC. */
export interface FramingView {
  /** From the camera to the player along the look, and the camera's place to the player's right. */
  depth: number;
  side: number;
  /** Tangent of half the horizontal field of view. */
  halfWidth: number;
  /** The optical centre's NDC offset at rest, and how far the picture has slid to make room. */
  lens: number;
  slid?: number;
  /** How far the picture will slide for someone once the view has come round (NDC). */
  room?: number;
  /** How much further back the camera is to make room (m). */
  extra?: number;
  /** The touch buttons: the side they are on (1: right), and how far out they begin (NDC). */
  buttons: 1 | -1;
  clear: number;
}

export interface FramingAt {
  readonly x: number;
  readonly z: number;
}

/** Where a target `far` off, `aside` to the right of the look (rad), is across the screen (NDC). */
export function acrossScreen(view: Readonly<FramingView>, far: number, aside: number): number {
  const depth = Math.max(0.3, view.depth - (view.extra ?? 0) + far * Math.cos(aside));
  return (far * Math.sin(aside) - view.side) / (depth * view.halfWidth) + view.lens;
}

/** The same as the picture is now, slid and further back to make room. */
function acrossNow(view: Readonly<FramingView>, far: number, aside: number): number {
  const depth = Math.max(0.3, view.depth + far * Math.cos(aside));
  const lens = view.lens + (view.slid ?? 0);
  return (far * Math.sin(aside) - view.side) / (depth * view.halfWidth) + lens;
}

const inPicture = (view: Readonly<FramingView>, far: number, aside: number): boolean =>
  Math.abs(acrossNow(view, far, aside)) <= KEEP_WITHIN;

/** How far out a target reaches towards the buttons, against where those begin (NDC): below 0 is clear. */
export function underButtons(view: Readonly<FramingView>, far: number, aside: number): number {
  const breadth = BREADTH / (Math.max(0.3, view.depth + far * Math.cos(aside)) * view.halfWidth);
  return acrossScreen(view, far, aside) * view.buttons + breadth - view.clear;
}

/** Well in the picture and clear of the buttons, beside the player rather than behind their head. */
function beside(view: Readonly<FramingView>, far: number, aside: number): boolean {
  const apart = Math.abs(acrossScreen(view, far, aside) - acrossScreen(view, 0, 0));
  return ahead(view, far, aside) && apart >= Math.min(BESIDE, BESIDE_WIDE / view.halfWidth);
}

/** The same, but for how far apart the two are: this near, there may be no room for more. */
function ahead(view: Readonly<FramingView>, far: number, aside: number): boolean {
  const room = view.room ?? 0;
  if (Math.abs(wrapAngle(aside)) > AHEAD_OF || underButtons(view, far, aside) > room) return false;
  return Math.abs(acrossScreen(view, far, aside)) <= WELL_IN + room;
}

/** All of them in the picture as they reel, and clear of the buttons, wherever that is. */
function whole(view: Readonly<FramingView>, far: number, aside: number): boolean {
  const breadth = REELS_OUT / (Math.max(0.3, view.depth + far * Math.cos(aside)) * view.halfWidth);
  const x = acrossNow(view, far, aside);
  return Math.abs(x) + breadth <= WHOLE && x * view.buttons + breadth <= view.clear;
}

/** How far to turn towards `way` (rad, at least 0) until they stand as `well` asks; -1: nowhere. */
function turnUntil(
  well: typeof beside,
  view: Readonly<FramingView>,
  far: number,
  aside: number,
  way: 1 | -1,
): number {
  if (well(view, far, aside)) return 0;
  for (let out = STRIDE; out < 2 * Math.PI; out += STRIDE) {
    if (!well(view, far, aside + way * out)) continue;
    let short = out - STRIDE;
    let enough = out;
    for (let i = 0; i < SEARCH; i++) {
      const mid = (short + enough) / 2;
      if (well(view, far, aside + way * mid)) enough = mid;
      else short = mid;
    }
    return enough;
  }
  return -1;
}

/**
 * How far to turn `way` (rad) until they stand well: with the stick held on (`least`), all of them in
 * the picture; else beside the player. Where there is no room for that, or only on the other side of
 * the player's head, the first place that will do: it is the one furthest from behind that.
 */
function turnToShow(
  least: boolean,
  view: Readonly<FramingView>,
  far: number,
  aside: number,
  way: 1 | -1,
): number {
  if (least) return Math.max(0, turnUntil(whole, view, far, aside, way));
  const first = Math.max(0, turnUntil(ahead, view, far, aside, way));
  const best = turnUntil(beside, view, far, aside, way);
  return best >= 0 && best - first < AHEAD_OF ? best : first;
}

/** The smallest turn (rad, to the left positive) that brings a target well into the picture. */
function turnToSee(view: Readonly<FramingView>, far: number, aside: number): number {
  if (inPicture(view, far, aside)) return 0;
  for (let out = STRIDE; out < Math.PI; out += STRIDE)
    // Towards the middle first: the shorter way round, when both are as far.
    for (let k = 0; k < 2; k++) {
      const way = (aside > 0 ? -1 : 1) * (k === 0 ? 1 : -1);
      if (!inPicture(view, far, aside + way * out)) continue;
      let short = out - STRIDE;
      let enough = out;
      for (let i = 0; i < SEARCH; i++) {
        const mid = (short + enough) / 2;
        if (inPicture(view, far, aside + way * mid)) enough = mid;
        else short = mid;
      }
      return way * enough;
    }
  return 0;
}

/** For a player who asked their device for less motion, it comes round this fast (rad/s). */
export const GENTLE = (75 * Math.PI) / 180;
/** The view holds still through the lunge: until the feet come down (s). */
export const LUNGE = 0.3;
/** The stick let go in the dodge itself: it need not wait for that, only for the push-off (s). */
const PUSHED_OFF = 0.12;
/** Let go, it comes round this fast (rad/s). */
export const COME_ROUND = (90 * Math.PI) / 180;
/** Running on this long after the dodge or the blow (s), they are leaving the fight. */
export const LEAVING_AFTER = 0.9;
/** …sooner past someone on the buttons' side, who is under them by then whatever it does. */
export const LEAVING_BUTTONS = 0.55;
/** Come round to someone struck at, it is there when they are this near straight ahead (rad). */
const THERE = (2 * Math.PI) / 180;

/** In all it turns no further than this for one dodge (rad): whoever is still beside the picture then, is. */
const IN_ALL = (118 * Math.PI) / 180;
/** Coming round to a blow, this far past it (rad) is near enough; past `LONG_WAY` it goes back. */
const CROSSED = (20 * Math.PI) / 180;
const LONG_WAY = 1.25 * Math.PI;

/**
 * After a dodge round someone the view leaves the player to run on (#310), and comes round to the
 * enemy when they stop, turn back or block (`SEE`), or strike (`STRIKE`).
 */
type Asked = 'NO' | 'SEE' | 'STRIKE';

export class FightFraming {
  /** [0]: how fast the view turns now (rad/s). In a typed array: see `ThirdPersonCamera.thin`. */
  private readonly rate = new Float64Array(1);
  private yielded = false;
  private dodging = false;
  private swinging = false;
  /** The player dodged round them: the view comes round to the left (1), or to the right (-1). */
  private round: 1 | -1 | 0 = 0;
  private asked: Asked = 'NO';
  /** The stick is held on through the strike. */
  private held = false;
  /** It has come as far round as it was going. */
  private arrived = false;
  /** [0]: how long ago that dodge began (s). [1]: the look a strike out of it ends on (rad). */
  private readonly since = new Float64Array(2);
  /** How far it has turned for this dodge (rad, to the left positive), and had when they struck. */
  private readonly turned = new Float64Array(2);
  /** Looking the way they struck, and leaving it at that while they push on. */
  private quiet = false;

  /** How far it follows a blow (rad), how far along that is (0..1), how long they have been striking (s). */
  private readonly leans = new Float64Array(3);

  /** With several round the player it is not only the one they strike that has to be seen. */
  readonly group = new GroupLook();

  /** The player asked their device for less motion: it comes round slowly. */
  gentle = false;

  /** The player turned the view: it is theirs until `take`. */
  yield(): void {
    this.yielded = true;
    this.rate[0] = 0;
    this.leans[0] = 0;
  }

  /**
   * The player dodges or strikes: the view may help again. `round`: the dodge goes round them, and
   * they end up to the left (1) or right (-1).
   */
  take(round: 1 | -1 | 0 = 0): void {
    this.yielded = this.quiet = false;
    this.round = round;
    this.asked = 'NO';
    this.arrived = false;
    this.since[0] = 0;
    this.turned[0] = 0;
  }

  /**
   * What the player does this frame, as it is drawn; true as a dodge or a blow begins (`take`). A
   * blow out of a dodge goes on with the turn that one began. One drawn back as the dodge lands is
   * still the dodge: taken for a new fight, it would forget who that went round, and strike past
   * them.
   */
  watch(dodging: boolean, swinging: boolean, round: 1 | -1 | 0): boolean {
    swinging &&= !dodging;
    const begins = (dodging && !this.dodging) || (swinging && !this.swinging);
    this.dodging = dodging;
    this.swinging = swinging;
    if (begins && (dodging || !this.past)) this.take(dodging ? round : 0);
    return begins;
  }

  /**
   * The player strikes at someone `by` (rad, to the left positive) from here: the view follows that far, at
   * its ease. Not from blow to blow of a chain, and not while it has several to weigh or comes
   * round to someone out of a dodge: those turn it already, and it would go to and fro.
   */
  lean(by: number): void {
    if (by === 0 || this.past || this.group.several) return;
    if (this.swinging && this.leans[2]! > FIRST_BLOW) return;
    this.leans[0] = by;
    this.leans[1] = 0;
  }

  /** The player has dodged round someone, and the view has not come round to them since. */
  get past(): boolean {
    return this.round !== 0;
  }

  /** …who is to the left now (1) or to the right (-1). */
  get passed(): 1 | -1 | 0 {
    return this.round;
  }

  /**
   * They want the enemy back in view: they stopped, turned back or blocked.
   */
  ask(): void {
    this.quiet = false;
    if (this.asked === 'NO') this.asked = 'SEE';
  }

  /**
   * They strike at the enemy, `yaw` from them. With the stick `held` on, the view turns only as far as
   * shows all of the enemy, and stops as the blow lands: the player means to run on. Else it starts at
   * once, and comes to look the way of the blow.
   */
  strike(yaw: number, held: boolean): void {
    if (this.asked !== 'STRIKE') this.turned[1] = this.turned[0]!;
    this.asked = 'STRIKE';
    this.held = held;
    this.arrived = false;
    this.since[1] = yaw;
  }

  /** The blow has landed: with the stick held on, the view stays where it is. */
  struck(): void {
    if (this.asked !== 'STRIKE' || !this.held) return;
    this.asked = 'NO';
    // The run starts as the recovery ends: they are leaving from then on.
    this.since[0] = LUNGE;
  }

  /** They ran on, past the enemy, and are leaving the fight. */
  leaving(buttons: 1 | -1): boolean {
    const after = this.round === -buttons ? LEAVING_BUTTONS : LEAVING_AFTER;
    return this.round !== 0 && this.asked === 'NO' && this.since[0]! > after;
  }

  /** The blow is over: once the view has come round, it is an ordinary fight again. */
  settle(): void {
    if (this.asked !== 'STRIKE' || !this.arrived) return;
    this.round = 0;
    this.asked = 'NO';
    this.quiet = true;
  }

  /**
   * How far the view still has to come round (rad, to the left positive): to one side only, never
   * there and back in one dodge. But one who came after the player may have crossed to the other
   * side meanwhile: rather than most of the way round, it then goes to that one.
   */
  private comeRound(view: Readonly<FramingView>, yaw: number, far: number, aside: number): number {
    if (this.round === 0 || this.asked === 'NO') return 0;
    const least = this.asked === 'STRIKE' && this.held;
    if (this.asked === 'STRIKE' && !least) {
      const off = wrapAngle(this.since[1]! - yaw);
      const by = off * this.round;
      if (by >= 0 || -by < CROSSED) return Math.max(0, by) * this.round;
      if (by + 2 * Math.PI <= LONG_WAY) return (by + 2 * Math.PI) * this.round;
      this.round = this.round > 0 ? -1 : 1;
      return off;
    }
    if (!least && this.since[0]! < PUSHED_OFF) return 0;
    let by = turnToShow(least, view, far, aside, this.round);
    if (by > Math.PI) {
      const back = turnToShow(least, view, far, aside, this.round > 0 ? -1 : 1);
      if (back < Math.PI) {
        this.round = this.round > 0 ? -1 : 1;
        by = back;
      }
    }
    return by * this.round;
  }

  /**
   * How far to turn the look this frame (rad, positive to the left). `at` and (vx, vz): where the
   * player is and is going; `foe`: null when they fight nobody; `group` knows everyone close by.
   */
  turn(
    view: Readonly<FramingView>,
    yaw: number,
    at: FramingAt,
    vx: number,
    vz: number,
    foe: FramingAt | null,
    dt: number,
  ): number {
    if (dt <= 0) return 0;
    this.leans[2] = this.swinging ? this.leans[2]! + dt : 0;
    if (this.yielded) return 0;
    const several = this.group.several && foe !== null && this.round === 0;
    if (!several) this.group.forget();
    if (several || this.round !== 0) this.leans[0] = 0;
    if (this.quiet && !several) foe = null;
    let left = 0;
    // As fast as it may go now: at ease, unless they are on their way off the screen.
    let most = EASY;
    if (several) {
      left = this.group.turn(view, yaw, at, dt);
      most = this.gentle ? GROUP_RATE / 2 : GROUP_RATE;
    } else if (foe) {
      const dx = foe.x - at.x - vx * AHEAD;
      const dz = foe.z - at.z - vz * AHEAD;
      const right = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
      const ahead = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
      const aside = Math.atan2(right, ahead);
      const far = Math.sqrt(dx * dx + dz * dz);
      if (this.round !== 0) {
        this.since[0] = this.since[0]! + dt;
        const helps = this.asked === 'STRIKE' && this.held;
        const from = helps ? this.turned[1]! : 0;
        const so = this.turned[0]! - from;
        const all = helps ? STRIKE_TURN : IN_ALL;
        left = clamp(
          this.comeRound(view, yaw, far, aside),
          Math.min(0, -all - so),
          Math.max(0, all - so),
        );
        this.arrived = Math.abs(left) < THERE;
        if (helps) most = STRIKE_RATE;
        else if (this.gentle) most = GENTLE;
        else if (this.asked === 'SEE') most = COME_ROUND;
      } else {
        left = turnToSee(view, far, aside);
        // Where the easy turn alone would have them by then.
        const eased = Math.sign(aside) * Math.max(0, Math.abs(aside) - EASY * AHEAD);
        const out = Math.abs(acrossNow(view, far, eased));
        most += (FASTEST - EASY) * clamp((out - LEAVING[0]) / (LEAVING[1] - LEAVING[0]), 0, 1);
      }
    }
    let along = this.leans[0] === 0 ? 0 : this.leanOn(this.gentle ? dt / 2 : dt);
    if (left !== 0 && along !== 0) {
      // Someone who has to be brought into the picture comes first: from there at the pace it has.
      this.leans[0] = 0;
      this.rate[0] = this.rate[0]! + along / dt;
      along = 0;
    }
    const push = most / RAMP;
    // No faster than it can still stop from, so it eases out as it eased in.
    const want = Math.sign(left) * Math.min(most, Math.sqrt(2 * push * Math.abs(left)) * 0.9);
    this.rate[0] = this.rate[0]! + clamp(want - this.rate[0]!, -push * dt, push * dt);
    if (left === 0 && Math.abs(this.rate[0]) < 1e-3) this.rate[0] = 0;
    this.turned[0] = this.turned[0]! + this.rate[0] * dt;
    return this.rate[0] * dt + along;
  }

  /** The next bit of following a blow (rad). */
  private leanOn(dt: number): number {
    const { leans } = this;
    const by = leans[0]!;
    const from = leans[1]!;
    const to = Math.min(1, from + dt / Math.max(LEANS_FOR, (1.5 * Math.abs(by)) / LEAN_RATE));
    leans[1] = to;
    if (to === 1) leans[0] = 0;
    return by * (to * to * (3 - 2 * to) - from * from * (3 - 2 * from));
  }
}
