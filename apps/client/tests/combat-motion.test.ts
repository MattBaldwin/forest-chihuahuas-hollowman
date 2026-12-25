import { BODY_FRAMES, type BodyFrame, TICK_MS } from '@fch/protocol';
import { type Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import type { LocomotionInput } from '../src/characters/locomotion';
import { findSoles } from '../src/characters/ground-contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { CAPTURED } from '../src/characters/captured-swing';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The motion standard as numbers (#310): real bodies, real swings, every frame of a chain at 60
 * and 30 fps. A pop is a joint whose speed jumps between two frames; a cut (one pose replaced by
 * another) is a jump no body makes.
 */

/** Joints a viewer sees; fingers are left out (they close in a frame, and never show it). */
const JOINTS = [
  ...['Hips', 'Abdomen', 'Torso', 'Chest', 'Neck', 'Head'],
  ...['L', 'R'].flatMap((s) =>
    ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot'].map((b) => b + s),
  ),
];
const RAD = 180 / Math.PI;
/** How long before the blow lands the strike begins (s). */
const STRIKE = 5.5 / 60;

interface Move {
  motion: string;
  /** When it begins, and its phases (s). */
  at: number;
  windup: number;
  active: number;
  recovery: number;
}
/** The club's light chain, each swing cutting in as early as the moveset lets it. */
const CHAIN: Move[] = [
  { motion: 'forehand', at: 0.3, windup: 0.15, active: 0.1, recovery: 0.3 },
  { motion: 'backhand', at: 0.65, windup: 0.15, active: 0.1, recovery: 0.3 },
  { motion: 'overhead', at: 1, windup: 0.25, active: 0.1, recovery: 0.35 },
];

async function body(frame: BodyFrame): Promise<CharacterView> {
  const rig = await loadRealRig(frame);
  return new CharacterView(
    PLAYER_RIGS[frame],
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
}

function driveAt(chain: readonly Move[], t: number): SwingDrive | null {
  const i = chain.filter((m) => t >= m.at).length - 1;
  const m = chain[i];
  if (!m || t - m.at >= m.windup + m.active + m.recovery) return null;
  return { ...m, elapsed: t - m.at, id: i, early: false };
}

function play(
  view: CharacterView,
  fps: number,
  seconds: number,
  each: (t: number) => void,
  input: Partial<LocomotionInput> = {},
  chain = CHAIN,
) {
  for (let f = 0; f < seconds * fps; f++) {
    const t = f / fps;
    const swing = driveAt(chain, t);
    view.update(
      { mode: 'IDLE', speed: 0, vy: 0, action: swing ? 'LIGHT_ATTACK' : 'NONE', swing, ...input },
      1 / fps,
    );
    view.root.updateMatrixWorld(true);
    each(t);
  }
}

const find = (view: CharacterView, name: string): Object3D => view.body.getObjectByName(name)!;

/** The fastest a joint turns (rad/s) and the largest change of its velocity in one frame. */
async function roughness(frame: BodyFrame, fps: number, input: Partial<LocomotionInput> = {}) {
  const view = await body(frame);
  const joints = JOINTS.map((n) => find(view, n));
  const last = joints.map(() => new Quaternion());
  const speed = joints.map(() => new Vector3());
  const now = new Vector3();
  const q = new Quaternion();
  let frames = 0;
  const top = { speed: 0, jump: 0, where: '', strike: 0, strikeAt: '' };
  play(
    view,
    fps,
    2.9,
    (t) => {
      joints.forEach((j, i) => {
        q.copy(j.quaternion).multiply(last[i]!.conjugate());
        if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
        const angle = 2 * Math.acos(Math.min(1, q.w));
        now
          .set(q.x, q.y, q.z)
          .normalize()
          .multiplyScalar(angle * fps);
        last[i]!.copy(j.quaternion);
        if (frames > 4) {
          const jump = now.distanceTo(speed[i]!) / fps;
          top.speed = Math.max(top.speed, now.length());
          const where = `${j.name} at ${t.toFixed(3)} ${view.swing?.motion} ${view.swing?.phase.toFixed(2)}`;
          // From where the drawn-back weapon is let go to the end of the active frames.
          const m = driveAt(CHAIN, t);
          const into = m ? m.elapsed - m.windup : Infinity;
          if (m && into > -STRIKE && into < m.active + 1.01 / fps) {
            if (jump > top.strike) Object.assign(top, { strike: jump, strikeAt: where });
          } else if (jump > top.jump) Object.assign(top, { jump, where });
        }
        speed[i]!.copy(now);
      });
      frames++;
    },
    input,
  );
  view.dispose();
  return top;
}

describe.each(BODY_FRAMES)('combat motion on the %s body (#310)', (frame) => {
  it.each([
    // The clips this replaced reach 0.50 at 60 fps (a cut at the end of the chain).
    // The strike itself has its own limit: a recorded one gathers speed faster than an authored
    // one did, and the first blow lands 0.15 s after it begins. What a viewer sees of it (the
    // stick, the hand and the hips in space) is held by swing-turns.test.ts.
    [60, 0.3, 0.85],
    // Half the frames: a strike that is smooth at 60 turns this much in one.
    [30, 0.85, 1.85],
  ])('has no pops anywhere in the chain at %i fps', async (fps, limit, strike) => {
    for (const input of [{}, { mode: 'WALK' as const, speed: 1.6 }]) {
      const top = await roughness(frame, fps, input);
      expect(top.jump, `turn that appears in one frame (rad), ${top.where}`).toBeLessThan(limit);
      expect(top.strike, `in the strike (rad), ${top.strikeAt}`).toBeLessThan(strike);
      // A recorded strike turns the upper arm at 46 rad/s for one frame; authored ones stayed at 45, and
      // the stick's first blow lands 50 ms sooner now (51).
      expect(top.speed, 'joint speed (rad/s)').toBeLessThan(52);
    }
  });

  it('never plays a swing again when the sim outlasts it by a frame', async () => {
    const view = await body(frame);
    // Walking, the body leaves the finisher as it ends, a frame before the sim's attack does.
    const seen: string[] = [];
    let last = '';
    play(
      view,
      60,
      2.6,
      () => {
        const now = view.swing?.motion ?? '';
        if (now !== last && now) seen.push(now);
        last = now;
      },
      { mode: 'WALK', speed: 1.6 },
    );
    expect(seen).toEqual(['forehand', 'backhand', 'overhead']);
    view.dispose();
  });

  it('gathers speed once in each strike, so nothing jitters under its limit', async () => {
    const view = await body(frame);
    view.setWeaponLength(0.61);
    const tip = new Vector3();
    const last = new Vector3();
    const speeds: Record<string, number[]> = {};
    play(view, 60, 2, (t) => {
      view.weaponAt(1, tip);
      const m = driveAt(CHAIN, t);
      const into = m ? m.elapsed - m.windup : Infinity;
      if (m && into > -2.01 / 60 && into < m.active + 1.01 / 60)
        (speeds[m.motion] ??= []).push(tip.distanceTo(last) * 60);
      last.copy(tip);
    });
    for (const [motion, v] of Object.entries(speeds)) {
      const most = Math.max(...v);
      // A second peak: speed that falls and comes back by a fifth of the fastest.
      let peaks = 0;
      let low = 0;
      let high = 0;
      let rising = true;
      for (const x of v) {
        if (rising) {
          high = Math.max(high, x);
          if (x < high - most / 5) [rising, low, peaks] = [false, x, peaks + 1];
        } else {
          low = Math.min(low, x);
          if (x > low + most / 5) [rising, high] = [true, x];
        }
      }
      expect(peaks, `${motion}: ${v.map((x) => x.toFixed(0)).join(' ')} m/s`).toBe(1);
    }
    expect(Object.keys(speeds)).toHaveLength(CHAIN.length);
    view.dispose();
  });

  it('carries the weapon through the front, the way the sim sweeps it', async () => {
    const view = await body(frame);
    view.setWeaponLength(0.61);
    const tip = new Vector3();
    const seen: Record<string, { bearing: number; y: number }[]> = {};
    /** Where the weapon pointed one frame before each swing's hit. */
    const before: Record<string, number> = {};
    play(view, 60, 2, (t) => {
      const drive = driveAt(CHAIN, t);
      if (!drive) return;
      const u = (drive.elapsed - drive.windup) / drive.active;
      view.weaponAt(1, tip);
      if (u < -1e-6) before[drive.motion] = Math.atan2(tip.x, -tip.z) * RAD;
      if (u < -1e-6 || u > 1) return;
      // The view faces -Z: bearing to its right is positive.
      (seen[drive.motion] ??= []).push({ bearing: Math.atan2(tip.x, -tip.z) * RAD, y: tip.y });
    });
    // In front on the tick that hits (swing-contact.test.ts: on the target), then on through: the
    // forehand to the left, the backhand to the right, the overhead down.
    for (const [motion, way] of [
      ['forehand', -1],
      ['backhand', 1],
    ] as const) {
      const at = seen[motion]!.map((s) => s.bearing * way);
      // Within a frame of the hit (a strike covers 40 degrees in one): it is there now, or it has
      // crossed the front since the frame before.
      const last = before[motion]! * way;
      expect(last, `${motion} before the hit`).toBeLessThan(30);
      expect(Math.min(Math.abs(at[0]!), Math.abs(last)), `${motion} at the hit`).toBeLessThan(30);
      expect(at[0]!, `${motion} has arrived`).toBeGreaterThan(-30);
      at.slice(1).forEach((b, i) => expect(b, `${motion} ${i}`).toBeGreaterThan(at[i]! - 1));
      expect(at.at(-1)! - at[0]!, `${motion} sweep`).toBeGreaterThan(40);
    }
    const down = seen.overhead!;
    expect(down[0]!.y).toBeLessThan(1.9);
    expect(down.at(-1)!.y).toBeLessThan(0.8);
    view.dispose();
  });

  it('keeps a standing foot where it stands', async () => {
    const view = await body(frame);
    const names = ['FootL', 'FootR'];
    const feet = names.map((n) => find(view, n));
    // The toe end of the sole: what a foot stands on and turns about, flat or with its heel up.
    const soles = findSoles((await loadRealRig(frame)).source, names)!;
    const last = feet.map(() => new Vector3());
    const p = new Vector3();
    const rest = [0, 0];
    let worst = 0;
    let where = '';
    let n = 0;
    play(view, 60, 2.9, (t) => {
      const swing = view.swing;
      feet.forEach((f, i) => {
        f.localToWorld(p.copy(soles.points[i]![1]));
        // Off the ground it is stepping.
        if (n === 0) rest[i] = p.y;
        const slid = Math.hypot(p.x - last[i]!.x, p.z - last[i]!.z);
        if (
          n > 0 &&
          swing &&
          p.y < rest[i]! + 0.012 &&
          last[i]!.y < rest[i]! + 0.012 &&
          slid > worst
        ) {
          worst = slid;
          where = `${f.name} at ${t.toFixed(2)} (${swing.motion} ${swing.phase.toFixed(2)})`;
        }
        last[i]!.copy(p);
      });
      n++;
    });
    expect(worst * 60, `m/s, ${where}`).toBeLessThan(0.9);
    view.dispose();
  });

  it('moves within two frames of the tap, before the sim has started the attack', async () => {
    const view = await body(frame);
    const hand = find(view, 'HandR');
    const early: SwingDrive = { ...CHAIN[0]!, elapsed: 0, id: 1, early: true };
    const from = new Vector3();
    const to = new Vector3();
    const idle = { mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' } as const;
    for (let i = 0; i < 30; i++) view.update({ ...idle, swing: null }, 1 / 60);
    view.root.updateMatrixWorld(true);
    hand.getWorldPosition(from);
    for (let i = 0; i < 2; i++) view.update({ ...idle, swing: early }, 1 / 60);
    view.root.updateMatrixWorld(true);
    expect(hand.getWorldPosition(to).distanceTo(from)).toBeGreaterThan(0.004);
    // A finger that stays down holds the weapon drawn back, short of the strike.
    for (let i = 0; i < 40; i++) view.update({ ...idle, swing: early }, 1 / 60);
    expect(view.swing!.phase).toBeGreaterThan(0.25);
    expect(view.swing!.phase).toBeLessThan(0.35);
    view.dispose();
  });
});

it('every swing a moveset names has its motion', () => {
  for (const m of CHAIN) expect(CAPTURED[m.motion]).toBeDefined();
  expect(TICK_MS).toBe(50);
});
