import { loadGameContent, MovesetType, movesetMove } from '@fch/content';
import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BlowBody } from '../src/characters/blow-body';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The machine check for "choppy" (#310, docs/design/motion-bar.md): nothing a viewer follows (the
 * weapon, the hand, the hips) turns further in one 60 Hz frame than a body can, whatever the weapon,
 * the distance, the lag and the moment of the next tap. The strike has a limit of its own: it is
 * meant to be too fast to follow. Hit pauses are played as in the game.
 */

/** The furthest anything turns in a 60 Hz frame outside a strike (degrees). */
const LIMIT = 46;
/** And in it: a recorded backhand's stick covers this much in the frame it lands. */
const STRIKE_LIMIT = 72;
/** The hips never whip, strike or not. */
const HIP_LIMIT = 36;
/** The strike: this long before the blow lands (s), to the end of the sim's active ticks. */
const STRIKE = 5.5 / 60;
const HIT_PAUSE_MS = 100;
const DEG = 180 / Math.PI;

const movesets = loadGameContent().all(MovesetType);

interface Case {
  frame: BodyFrame;
  moveset: string;
  kind?: 'LIGHT' | 'HEAVY';
  /** To the target (m); null: it hits nothing. */
  distance?: number | null;
  /** How late the authority answers (s). */
  lag?: number;
  /** How long after it may each next blow is asked for (s). */
  late?: number;
  speed?: number;
}

async function turns(c: Case) {
  const { distance = 1.35, lag = 0.05, late = 0, speed = 0, kind = 'LIGHT' } = c;
  const def = movesets.find((m) => m.id === c.moveset)!;
  const rig = await loadRealRig(c.frame);
  const view = new CharacterView(
    PLAYER_RIGS[c.frame],
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
  view.setWeaponLength(0.61);
  view.swingAim = () => (distance === null ? null : { distance, bearing: 0, after: 0 });
  const blows = kind === 'HEAVY' ? 1 : def.chain.length + 1;
  const bones = ['Hips', 'HandR'].map((n) => view.body.getObjectByName(n)!);
  const last = bones.map(() => new Quaternion());
  const q = new Quaternion();
  const [grip, tip, dir, was] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const top = { free: 0, where: '', strike: 0, strikeWhere: '', hips: 0 };
  let start = 0.3;
  let i = 0;
  let known = -1;
  let paused = -1;
  for (let f = 0; f < 60 * (1.5 + blows * (0.5 + late)); f++) {
    const t = f / 60;
    const move = (step: number) => movesetMove(def, kind, step);
    let m = move(i);
    const after = (m.windupMs + m.activeMs + (m.chainAfterMs ?? m.recoveryMs)) / 1000 + late;
    if (i + 1 < blows && t >= start + after - 1e-6) {
      start += after;
      i++;
      m = move(i);
    }
    const [windup, active, recovery] = [m.windupMs / 1000, m.activeMs / 1000, m.recoveryMs / 1000];
    const elapsed = t - start;
    const on = elapsed >= -1e-6 && elapsed < windup + active + recovery;
    const drive: SwingDrive | null =
      on && m.motion
        ? {
            ...{ motion: m.motion, windup, active, recovery, elapsed, id: i, early: false },
            strike: { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 },
          }
        : null;
    if (elapsed >= lag && elapsed < lag + 1 / 60) view.confirmSwing();
    const hits = distance !== null && elapsed >= windup + lag;
    if (hits && known !== i) {
      known = i;
      view.expectHit();
    }
    if (on && !m.motion && elapsed < 1 / 60)
      view.setActionLength(m.windupMs + m.activeMs + m.recoveryMs);
    view.update(
      {
        ...{ mode: speed ? 'WALK' : 'IDLE', speed, vy: 0, swing: drive },
        action: on ? `${kind}_ATTACK` : 'NONE',
      },
      1 / 60,
    );
    if (hits && !view.striking && paused !== i) {
      paused = i;
      view.landSwing();
      view.hitStop(HIT_PAUSE_MS);
    }
    view.root.updateMatrixWorld(true);
    view.weaponAt(0, grip);
    view.weaponAt(1, tip);
    dir.subVectors(tip, grip).normalize();
    const turned = bones.map((b, k) => {
      const angle = b.getWorldQuaternion(q).angleTo(last[k]!) * DEG;
      last[k]!.copy(q);
      return angle;
    });
    // (A fist's blow has no stick to turn: the hand is what strikes.)
    const stick = BlowBody.isBare(m.motion) ? 0 : dir.angleTo(was) * DEG;
    was.copy(dir);
    if (f < 10) continue;
    const most = Math.max(stick, turned[1]!);
    const where = `${most.toFixed(0)}° at ${elapsed.toFixed(3)} s of blow ${i + 1} (${view.swing?.motion} ${view.swing?.phase.toFixed(2)})`;
    top.hips = Math.max(top.hips, turned[0]!);
    // The drawn strike runs up to `lag` behind the sim's.
    const striking =
      elapsed > windup - STRIKE && elapsed < windup + active + lag + (paused === i ? 0.1 : 0);
    if (striking && most > top.strike) Object.assign(top, { strike: most, strikeWhere: where });
    if (!striking && most > top.free) Object.assign(top, { free: most, where });
  }
  view.dispose();
  return top;
}

function check(top: Awaited<ReturnType<typeof turns>>, name: string) {
  expect.soft(top.free, `${name}: ${top.where}`).toBeLessThan(LIMIT);
  expect.soft(top.strike, `${name}, strike: ${top.strikeWhere}`).toBeLessThan(STRIKE_LIMIT);
  expect.soft(top.hips, `${name}, hips`).toBeLessThan(HIP_LIMIT);
}

describe.each(BODY_FRAMES)('how far a swing turns in one frame, %s body', (frame) => {
  it.each(movesets.map((m) => m.id))('%s, light and heavy', async (moveset) => {
    for (const kind of ['LIGHT', 'HEAVY'] as const)
      check(await turns({ frame, moveset, kind }), kind);
  });

  it('the chain at any distance, lag and pace, standing, walking and at nobody', async () => {
    const moveset = 'moveset.club';
    for (const distance of [0.72, 1.35, 1.9, null])
      for (const lag of [0.017, 0.05, 0.1])
        for (const late of [0, 0.1, 0.2])
          for (const speed of late ? [0] : [0, 1.4])
            check(
              await turns({ frame, moveset, distance, lag, late, speed }),
              `${distance} m, lag ${lag}, ${late} s late, ${speed} m/s`,
            );
  });
});
