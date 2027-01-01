/**
 * The last word on how fast a fighting body's hips and feet move (#310). Reeling, lunging and
 * dodging each lower the hips so that the legs reach their feet, and each could let go of them, or
 * bring a foot home, in a single frame: a deep lunge became an upright stand between two pictures.
 * Whatever any of them asks for, here the hips rise and sink, and the feet travel, no faster than
 * a body's do; the legs bend to fit.
 *
 * On the skeleton, over all of them. Allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';
import type { LegRig } from './leg-rig';

/** How fast hips come up, go down, and go to a side, over the ground or under the body (m/s). */
const RISE = 1.9;
const SINK = 1.9;
const SIDE = 1.8;
/** One who falls goes down as fast as that takes them: held to the above they hung in the air (m/s). */
const FALLS = 7;
/** ... and as far back as the blow sends them: held to `SIDE` they glided on, sitting, for 0.5 m (m/s). */
const THROWN = 4;
/** A blow is not held back: what they still lag behind by dies away this fast in it (1/s). */
const CATCHES = 20;
/** ... but even then no body drops or springs up faster than this (m/s). */
const IN_BLOW = 2.4;
/**
 * Still behind as its blow begins, it catches up no faster than this to a side (m/s): who struck back
 * out of the step a blow had cost them stood a foot further on in one frame, as that step let go.
 * Until it is this near (m): how far a blow lunges is its own to say.
 */
const ASIDE_IN_BLOW = 4;
const CAUGHT_UP = 0.02;
const LAGS = 0.08;
/** A small body is slower than a big one, but not by as much as it is smaller. */
const QUICKER = 0.435;
/** How fast a foot goes, over the ground or under the body, whichever is less (m/s). */
const FOOT = 8.5;
/** …of one who stands and reels from a blow: over three frames of a film, not in two. */
const FOOT_REELS = 4.7;
/** …and of one who draws back for a blow: the step into it is part of it, but not in one frame (#372). */
const FOOT_DRAWS_BACK = 8.7;
/** Slower than this (m/s) it stands; one thrown faster has to catch itself. */
const STANDS_STILL = 1.5;
/** It keeps watch this long after the last thing that moved them (s). */
const AFTER = 0.5;
/** Further than this in a frame (m) the body was put somewhere else. */
const JUMP = 0.8;

const here = new Vector3();
const hips = new Vector3();
const local = new Vector3();
const by = new Vector3();
const facing = new Quaternion();
const back = new Quaternion();

export class BodyPace {
  private readonly root: Object3D;
  private readonly rig: LegRig;
  private known = false;
  private inBlow = false;
  /** It came into this blow behind where it should be, and has yet to catch up. */
  private lags = false;
  /** [0]: how long it still keeps watch (s). */
  private readonly watch = new Float64Array(1);
  /** Where the hips were drawn: in the world, and from the body. */
  private readonly hung = new Vector3();
  private readonly hangs = new Vector3();
  private readonly was = new Vector3();
  /** How far they were from where the rest wanted them (world m). */
  private readonly behind = new Vector3();
  /** Where each foot was drawn: in the world, and from the body. */
  private readonly stood = [new Vector3(), new Vector3()] as const;
  private readonly under = [new Vector3(), new Vector3()] as const;

  constructor(root: Object3D, rig: LegRig) {
    this.root = root;
    this.rig = rig;
  }

  /** Something else poses the body: only see where it has it, and go on from there after it. */
  see(): void {
    const { root, rig } = this;
    root.getWorldPosition(here);
    back.copy(root.getWorldQuaternion(facing)).conjugate();
    rig.hips.getWorldPosition(this.hung);
    this.hangs.copy(this.hung).sub(here).applyQuaternion(back);
    for (let i = 0; i < 2; i++) {
      rig.legs[i]![2].getWorldPosition(this.stood[i]!);
      this.under[i]!.copy(this.stood[i]!).sub(here).applyQuaternion(back);
    }
    this.behind.set(0, 0, 0);
    this.was.copy(here);
    this.inBlow = false;
    this.lags = false;
    this.known = true;
    this.watch[0] = AFTER;
  }

  /**
   * `active`: something moves hips or feet over the animation, or has the body in a blow. `blow`: it
   * is on its way through one, with nothing else at its legs. `reels`: nothing
   * but the blow it took, or the way back from its own, is at them. `drawsBack`: its own is not on its way yet. (One still being thrown takes the quick steps that takes.)
   * `falls`: it goes down.
   */
  update(
    dt: number,
    active: boolean,
    blow: boolean,
    reels = false,
    drawsBack = false,
    falls = false,
  ): void {
    const { watch } = this;
    watch[0] = active ? AFTER : Math.max(0, watch[0]! - dt);
    if (watch[0] === 0 && !this.known) return;
    const { root, rig, hung, hangs } = this;
    rig.hips.updateWorldMatrix(true, true);
    root.getWorldPosition(here);
    root.getWorldQuaternion(facing);
    back.copy(facing).conjugate();
    rig.hips.getWorldPosition(hips);
    by.copy(hips);
    local.copy(hips).sub(here).applyQuaternion(back);
    let changed = false;
    // (Its size is on what carries the root.)
    const e = root.matrixWorld.elements;
    const size = Math.hypot(e[4], e[5], e[6]) ** QUICKER * dt;
    const thrown = here.distanceToSquared(this.was) > (STANDS_STILL * dt) ** 2;
    const known = this.known && here.distanceToSquared(this.was) < JUMP * JUMP;
    if (known) {
      if (blow) {
        hips.addScaledVector(this.behind, Math.exp(-CATCHES * dt));
        const lag = Math.hypot(this.behind.x, this.behind.z);
        if (!this.inBlow) this.lags = lag > LAGS;
        else if (lag < CAUGHT_UP) this.lags = false;
        const most = this.lags ? ASIDE_IN_BLOW * size : Infinity;
        const world = Math.hypot(hips.x - hung.x, hips.z - hung.z);
        local.copy(hips).sub(here).applyQuaternion(back);
        const body = Math.hypot(local.x - hangs.x, local.z - hangs.z);
        if (Math.min(world, body) > most) {
          if (world < body) hips.lerp(hung, 1 - most / world);
          else {
            const { y } = hips;
            hips
              .copy(local.lerp(hangs, 1 - most / body))
              .applyQuaternion(facing)
              .add(here);
            hips.y = y;
          }
        }
        const high = hips.y - here.y;
        hips.y =
          here.y + Math.min(hangs.y + IN_BLOW * size, Math.max(hangs.y - IN_BLOW * size, high));
      } else {
        const most = (falls ? THROWN : SIDE) * size;
        const world = Math.hypot(hips.x - hung.x, hips.z - hung.z);
        const body = Math.hypot(local.x - hangs.x, local.z - hangs.z);
        const high = Math.min(
          hangs.y + RISE * size,
          Math.max(hangs.y - (falls ? FALLS : SINK) * size, local.y),
        );
        // (Who falls is thrown by the sim as well: the two together are what is seen, over the ground.)
        if ((falls ? world : Math.min(world, body)) > most) {
          if (falls || world < body) hips.lerp(hung, 1 - most / world);
          else
            hips
              .copy(local.lerp(hangs, 1 - most / body))
              .applyQuaternion(facing)
              .add(here);
        }
        hips.y = here.y + high;
      }
      changed = by.distanceToSquared(hips) > 1e-8;
    }
    hung.copy(hips);
    hangs.copy(hips).sub(here).applyQuaternion(back);
    // From here on, how far they have to be moved.
    this.behind.subVectors(hips, by);
    for (let i = 0; i < 2; i++) {
      const to = rig.legs[i]![2].getWorldPosition(rig.goal(i));
      // (Who falls is held back all in one: with the feet left to run ahead of the hips, a leg folded heel to
      // seat, and its knee went round in one picture.)
      if (falls) {
        to.x += this.behind.x;
        to.z += this.behind.z;
      }
      local.copy(to).sub(here).applyQuaternion(back);
      if (known) {
        const fast = reels && !thrown ? FOOT_REELS : drawsBack ? FOOT_DRAWS_BACK : FOOT;
        const most = blow && !this.lags && !drawsBack ? Infinity : fast * dt;
        const world = to.distanceTo(this.stood[i]!);
        const body = local.distanceTo(this.under[i]!);
        if (Math.min(world, body) > most) {
          changed = true;
          if (world < body) {
            to.lerp(this.stood[i]!, 1 - most / world);
            local.copy(to).sub(here).applyQuaternion(back);
          } else {
            local.lerp(this.under[i]!, 1 - most / body);
            to.copy(local).applyQuaternion(facing).add(here);
          }
        }
      }
      this.stood[i]!.copy(to);
      this.under[i]!.copy(local);
    }
    this.was.copy(here);
    this.inBlow = blow;
    // Once nobody asks for anything, it lets go only when there is nothing left to make up.
    this.known = watch[0]! > 0 || changed;
    if (!changed) return;
    rig.moveHips(this.behind, 0);
    for (let i = 0; i < 2; i++) rig.reach(rig.legs[i]!, rig.goal(i));
  }
}
