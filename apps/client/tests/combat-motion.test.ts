import { BODY_FRAMES, type BodyFrame, TICK_MS } from '@fch/protocol';
import { type Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { gripFrame } from '../src/characters/grip';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { SWINGS } from '../src/characters/swing';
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
  { motion: 'forehand', at: 0.3, windup: 0.2, active: 0.1, recovery: 0.3 },
  { motion: 'backhand', at: 0.7, windup: 0.15, active: 0.1, recovery: 0.3 },
  { motion: 'overhead', at: 1.05, windup: 0.25, active: 0.1, recovery: 0.45 },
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
  const top = { speed: 0, jump: 0, where: '' };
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
          if (jump > top.jump) Object.assign(top, { jump, where: `${j.name} at ${t.toFixed(3)}` });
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
    [60, 0.3],
    // Half the frames: a strike that is smooth at 60 turns this much in one.
    [30, 0.85],
  ])('has no pops anywhere in the chain at %i fps', async (fps, limit) => {
    for (const input of [{}, { mode: 'WALK' as const, speed: 1.6 }]) {
      const top = await roughness(frame, fps, input);
      expect(top.jump, `turn that appears in one frame (rad), ${top.where}`).toBeLessThan(limit);
      expect(top.speed, 'joint speed (rad/s)').toBeLessThan(45);
    }
  });

  it('carries the weapon across the front as the sim sweeps it', async () => {
    const view = await body(frame);
    const grip = gripFrame(view.body)!;
    const hand = find(view, 'HandR');
    const tip = new Vector3();
    const base = new Vector3();
    const q = new Quaternion();
    const seen: Record<string, number[]> = {};
    play(view, 60, 2, (t) => {
      const drive = driveAt(CHAIN, t);
      if (!drive) return;
      const u = (drive.elapsed - drive.windup) / drive.active;
      if (u < 0 || u > 1) return;
      hand.localToWorld(base.copy(grip.point));
      tip.copy(grip.axis).applyQuaternion(hand.getWorldQuaternion(q)).multiplyScalar(0.6).add(base);
      // Coming straight down, it is at the target's head or lower a frame into the strike.
      if (drive.motion === 'overhead' && u > 0.16) expect(tip.y).toBeLessThan(1.8);
      // The view faces -Z: bearing to its right is positive.
      const bearing = Math.atan2(tip.x, -tip.z) * RAD;
      // The forehand sweeps from the right (+45) to the left, the backhand the other way.
      const sim =
        drive.motion === 'overhead' ? 0 : (drive.motion === 'forehand' ? 1 : -1) * (45 - 90 * u);
      (seen[drive.motion] ??= []).push(bearing - sim);
    });
    // One 60 fps frame of a 90° sweep in 100 ms is 15°.
    for (const [motion, off] of Object.entries(seen))
      for (const d of off) expect(Math.abs(d), motion).toBeLessThan(20);
    view.dispose();
  });

  it('keeps a standing foot where it stands', async () => {
    const view = await body(frame);
    const feet = ['FootL', 'FootR'].map((n) => find(view, n));
    const last = feet.map(() => new Vector3());
    const p = new Vector3();
    const rest = [0, 0];
    let worst = 0;
    let where = '';
    let n = 0;
    play(view, 60, 2.9, (t) => {
      const swing = view.swing;
      feet.forEach((f, i) => {
        f.getWorldPosition(p);
        // The ankle rides up while a foot steps or rolls onto its toes: only a flat one stands.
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
    expect(view.swing!.phase).toBeGreaterThan(0.5);
    expect(view.swing!.phase).toBeLessThan(0.6);
    view.dispose();
  });
});

it('every swing a moveset names is authored', () => {
  for (const m of CHAIN) expect(SWINGS[m.motion]).toBeDefined();
  expect(TICK_MS).toBe(50);
});
