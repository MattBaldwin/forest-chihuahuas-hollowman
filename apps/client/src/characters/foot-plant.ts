/**
 * No foot slides out of a blow (#310). Several things move a struck body's legs at once: the swing
 * it was in, the walk the shove looks like, the step it takes to catch itself, and the run it sets
 * off on. Between them a foot on the ground was dragged along, up to 40 cm in a frame. Here, last of
 * all, a foot that would slide stays where it is and then takes a real step to where the pose has
 * it, one foot at a time. A foot that is lifted anyway, or stands still, is left alone.
 *
 * On the skeleton, over all that poses it. Allocates nothing per frame.
 */
import { Vector3 } from 'three';
import type { GroundAt } from './ground-contact';
import type { LegRig } from './leg-rig';

/** After a blow it watches the feet for this long (s), then until neither is held. */
const WATCHES = 0.7;
/** An ankle no higher than this over the ground carries weight (m, a person's size). */
const LOW = 0.045;
/** On the ground a foot may still turn or creep this fast (m/s). */
const CREEPS = 0.6;
/** This far from where the pose has it, a held foot steps (m), unless the other is off the ground. */
const NEAR = 0.1;
/** ... or this far, whatever the other does: a lunge has its rear heel up all the way (m). */
const LEFT_BEHIND = 0.2;
/** ... and at the latest after this long (s). */
const WAITS = 0.12;
/** How long a step takes (s; longer for a far one, s per metre), and how high it goes (m). */
const STEP = 0.15;
const STEP_PER_METRE = 0.45;
const LIFT = 0.05;
/** ... and in a bare-fisted blow of its own: what is seen of that is whether the feet stand (m). */
const SHUFFLES = 0.012;
/** ... which it keeps for as long as it still goes this far in a frame (m). */
const LANDS = 0.1;
/** A stepping foot goes no faster than this (m/s). */
const FASTEST = 5.4;
/** ... or, to keep up with a body that runs (m/s), than this. */
const RUNNING = 3;
const FASTEST_RUNNING = 5.9;
/** The hips sink no further than this for a foot left behind (m): then it has to step. */
const SINK = 0.12;
/** ... less the faster it goes, and not at all at a walk (m/s) ... */
const WALKING = 1.2;
/** ... and go down and up again no faster than this (m/s). */
const SINKS = 0.9;

/** A foot waits this long (s) for the other one to land, and no longer. */
const PATIENT = 0.25;
/** Pictures this far apart (s) are too few to take turns in. */
const SELDOM = 0.06;

/** What a foot does: goes with the pose, stands, or steps. */
const WITH = 0;
const STANDS = 1;
const STEPS = 2;

const by = new Vector3();
const flat = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);
const ease = (u: number): number => u * u * (3 - 2 * u);

export class FootPlant {
  private readonly rig: LegRig;
  /** Where each foot was drawn last, and where its step began (world). */
  private readonly at = [new Vector3(), new Vector3()] as const;
  private readonly from = [new Vector3(), new Vector3()] as const;
  private readonly does = [WITH, WITH];
  /**
   * [0..1]: how long each foot has stood or stepped (s). [2]: how long since the blow. [3..4]: how
   * long its step takes. [5]: how far the hips are down for it (m).
   */
  private readonly time = new Float64Array([0, 0, Number.POSITIVE_INFINITY, STEP, STEP, 0]);

  private readonly bears: number;
  private readonly creeps: number;
  /** How high each one's step goes over the pose's (m). */
  private readonly lifts = new Float64Array(2);

  /**
   * `bears`: an ankle no higher than this over the ground carries weight (m). `creeps`: how fast a foot on
   * the ground may still go (m/s).
   */
  constructor(rig: LegRig, bears = LOW, creeps = CREEPS) {
    this.rig = rig;
    this.bears = bears;
    this.creeps = creeps;
  }

  get active(): boolean {
    return (
      this.time[2]! < WATCHES || this.does[0] !== WITH || this.does[1] !== WITH || this.time[5]! > 0
    );
  }

  /** A blow lands on the pose now shown. */
  hit(): void {
    if (!this.active) {
      this.rig.hips.updateWorldMatrix(true, true);
      for (let i = 0; i < 2; i++) this.rig.legs[i]![2].getWorldPosition(this.at[i]!);
    }
    this.time[2] = 0;
  }

  /** Something else has the legs, and this is where it has drawn the feet. */
  see(): void {
    if (this.active) return;
    this.rig.hips.updateWorldMatrix(true, true);
    for (let i = 0; i < 2; i++) this.rig.legs[i]![2].getWorldPosition(this.at[i]!);
  }

  /** It lets go of them now, standing: from where `see` last had them each steps home, one at a time. */
  watch(): void {
    this.time[2] = 0;
  }

  /** It is off the ground, or falling: nothing to stand on. */
  drop(): void {
    this.time[2] = Number.POSITIVE_INFINITY;
    this.does[0] = WITH;
    this.does[1] = WITH;
    this.time[5] = 0;
  }

  /** The ground's height under each foot: by that under the body the upper one on a slope was always in the air. */
  groundAt: GroundAt = null;
  /** An ankle no higher than this is down, for each foot (m). */
  private readonly lows = [0, 0];

  /** Foot `i` is on its way, or was drawn off the ground. */
  private flies(i: number): boolean {
    return this.does[i] === STEPS || this.at[i]!.y > this.lows[i]!;
  }

  /** Over the pose, once a frame. `ground`: its height under the body; `size`: against a person; `speed`: at which it walks
   * or runs (m/s), for then the next stride frees a foot left behind, and the hips stay up. `steps`: the foot a blow
   * of its own steps with (-1: neither), for `lasts` s yet. However low it goes, that one does not slide; and held
   * until now it joins that step, as high as that goes and down with it. `strikes`: such a blow is on.
   * `catches`: that foot catches a struck body, no faster than this (m/s; 0: it does not). */
  update(
    dt: number,
    ground: number,
    size: number,
    speed: number,
    steps = -1,
    lasts = 0,
    strikes = false,
    catches = 0,
  ): void {
    if (!this.active || dt <= 0) return;
    const { rig, at, from, does, time } = this;
    time[2] = time[2]! + dt;
    rig.hips.updateWorldMatrix(true, true);
    const runs = Math.max(0, speed - RUNNING);
    const fastest = Math.min(FASTEST + runs, FASTEST_RUNNING) * size * dt;
    const deepest = SINK * size * Math.max(0, 1 - speed / WALKING);
    let sink = 0;
    let holds = false;
    // (One thrown back by a heavy blow, or off in a dodge, has no time for turns: held, its foot shot after the body.)
    // (Nor has one drawn so seldom: a picture more in the air is a tenth of a second.)
    const turns = !strikes && catches <= FASTEST && speed < WALKING && dt < SELDOM;
    for (let i = 0; i < 2; i++) {
      const goal = rig.goal(i);
      rig.legs[i]![2].getWorldPosition(goal);
      this.lows[i] = (this.groundAt?.(goal.x, goal.z) ?? ground) + this.bears * size;
    }
    for (let i = 0; i < 2; i++) {
      const goal = rig.goal(i);
      const was = at[i]!;
      const gap = flat(goal, was);
      const low = this.lows[i]!;
      if (does[i] === WITH) {
        // (The other one is on its way: this one may not leave the ground now.)
        const lifts = goal.y > low;
        // (Let go of just as it was to step, for a blow of their own, it went home along the ground.)
        const flown = was.y > low || lifts;
        // (Struck in a lunge the first one has far to come back: the next one's turn came by the clock,
        // and both boots flew.)
        const early = turns && i === steps && was.y <= low && this.flies(1 - i);
        const thrown =
          i === steps && catches > 0 && gap > (flown ? catches : this.creeps) * size * dt;
        if (
          !thrown &&
          !early &&
          (time[2]! > WATCHES ||
            was.y > low ||
            i === steps ||
            (lifts ? does[1 - i] !== STEPS : gap <= this.creeps * size * dt))
        ) {
          was.copy(goal);
          continue;
        }
        does[i] = STANDS;
        time[i] = 0;
      }
      time[i] = time[i]! + dt;
      // (On its way already as the blow's own step begins, it goes on as that one.)
      if (does[i] === STEPS && i === steps && !catches && this.lifts[i]! > 0) does[i] = STANDS;
      if (does[i] === STANDS) {
        // Never both off the ground at once.
        // (A pose may keep the other up for good: nobody stands pinned for that.)
        const other = this.flies(1 - i) && !(turns && time[i]! > PATIENT);
        by.copy(was);
        const short = rig.beyond(rig.legs[i]!, by) > deepest;
        if (i === steps && (!turns || !other || was.y > low)) {
          does[i] = STEPS;
          time[i] = dt;
          time[3 + i] = Math.max(dt, lasts);
          from[i]!.copy(was);
          this.lifts[i] = catches ? LIFT : 0;
        } else if (
          was.y > low ||
          gap > LEFT_BEHIND * size ||
          (!other && (short || gap > NEAR * size || time[i]! > WAITS || goal.y > low))
        ) {
          does[i] = STEPS;
          time[i] = dt;
          time[3 + i] = Math.max(
            STEP,
            ((was.distanceTo(goal) / size) * STEP_PER_METRE) / Math.max(1, speed / WALKING),
          );
          from[i]!.copy(was);
          this.lifts[i] = strikes ? SHUFFLES : LIFT;
        } else goal.copy(was);
      }
      if (does[i] === STEPS) {
        // (One that catches the body has its way already: it is only kept from leaping there.)
        const caught = i === steps && catches > 0;
        if (caught) time[3 + i] = time[i]!;
        const u = Math.min(1, time[i]! / time[3 + i]!);
        const y = goal.y;
        by.copy(from[i]!).lerp(goal, ease(u));
        // The pose may run on meanwhile: it is caught up with, not leapt after.
        const goes = flat(by, was);
        const most = caught ? catches * size * dt : fastest;
        // (Less by as much as the pose lifts it already: two steps on top of each other were a high kick.)
        by.y +=
          Math.max(0, this.lifts[i]! * size - Math.max(0, y - low)) *
          Math.max(Math.sin(Math.PI * u), Math.min(1, goes / (LANDS * size)));
        const up = (FASTEST * size * dt) / 1.4;
        by.y = Math.max(was.y - up, Math.min(was.y + up, by.y));
        // (Going up as well, it is that much slower over the ground: no faster than this on the whole.)
        const rises = Math.max(0, by.y - was.y);
        const along = Math.sqrt(Math.max(0, most * most - rises * rises));
        const over = goes > along ? along / goes : 1;
        by.x = was.x + (by.x - was.x) * over;
        by.z = was.z + (by.z - was.z) * over;
        if (u >= 1 && over === 1 && (goes <= this.creeps * size * dt || y > low)) does[i] = WITH;
        goal.copy(by);
      }
      was.copy(goal);
      holds = true;
      sink = Math.max(sink, rig.beyond(rig.legs[i]!, goal));
    }
    const down = time[5]!;
    const most = SINKS * dt;
    time[5] = down + Math.max(-most, Math.min(most, Math.min(deepest, sink) - down));
    if (!holds && time[5]! <= 0) return;
    if (time[5]! > 0) rig.moveHips(by.set(0, -time[5]!, 0), 0);
    for (let i = 0; i < 2; i++) {
      rig.reach(rig.legs[i]!, rig.goal(i));
      // Out of the leg's reach it hangs: from there it steps on.
      if (does[i] !== WITH) rig.legs[i]![2].getWorldPosition(at[i]!);
    }
  }
}
