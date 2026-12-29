import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * After the last blow of a chain, whichever it is, the body comes up again (#310). It stood in its
 * deep lunge for a dozen frames, until the rules let it act, while others walked up to it.
 */
const FPS = 30;
/**
 * Once the blow has gone through, the head is up by this (m) within so many frames, or has no more
 * than this left to go: a blow that never went deep has nothing to rise from. (Recorded, the head of
 * a forehand sank to 1.28 m and rose to 1.41; from the feet it stays at 1.37 and stands at 1.42.)
 */
const UP = 0.05;
const WITHIN = 6;
/** On the way it never shows the same pose for more than a frame (m, the mean of its joints). */
const MOVES = 0.01;
const JOINTS = ['Hips', 'Chest', 'Head', 'HandR', 'HandL', 'FootL', 'FootR'];

const DUMMY = { foes: [{ ahead: 1.5, right: 0 }], fps: FPS };
const TWO = {
  foe: 'enemy.hollowed',
  foes: [
    { ahead: 2, right: 0 },
    { ahead: 2.4, right: 1.6 },
  ],
  fps: FPS,
};
const CHAINS = [
  { last: 'forehand', taps: [0.8], stands: DUMMY },
  { last: 'backhand', taps: [0.8, 1.2], stands: DUMMY },
  { last: 'overhead', taps: [0.8, 1.2, 1.6], stands: DUMMY },
  { last: 'overhead', taps: [0.8, 1.2, 1.6, 3, 3.4, 3.8, 5.4, 5.8, 6.2], stands: TWO },
];

describe('the last blow of a chain', () => {
  // The models load here, not on the first case's time.
  beforeAll(async () =>
    (
      await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2, right: 0 }], fps: 30 })
    ).dispose(),
  );

  it.each(CHAINS)('$last after $taps: rises at once', async ({ last, taps, stands }) => {
    const stage = await fightStage(stands);
    const presses = taps.map((t) => Math.round(t * FPS));
    const was = JOINTS.map(() => new Vector3());
    const p = new Vector3();
    let low: { frame: number; head: number } | null = null;
    let still = 0;
    let stood = 0;
    const checks: { frame: number; since: number; up: number; head: number }[] = [];
    for (let f = -FPS; f < (taps.at(-1)! + 1.6) * FPS; f++) {
      if (f === -FPS) stage.input.touchAction('jump', true);
      if (f === -FPS + 2) stage.input.touchAction('jump', false);
      if (presses.includes(f)) stage.input.touchAction('attackLight', true);
      if (presses.includes(f - 2)) stage.input.touchAction('attackLight', false);
      stage.step();
      const { body, swing } = stage.seen().find((s) => s.id === stage.me)!.view.character!;
      let moved = 0;
      let head = 0;
      JOINTS.forEach((n, i) => {
        body.getObjectByName(n)!.getWorldPosition(p);
        moved += p.distanceTo(was[i]!) / JOINTS.length;
        was[i]!.copy(p);
        if (n === 'Head') head = p.y;
      });
      stood = head;
      if (swing?.motion !== last || swing.phase < 2 || swing.phase >= 3) {
        low = null;
        still = 0;
        continue;
      }
      low ??= { frame: f, head };
      still = moved < MOVES ? still + 1 : 0;
      expect.soft(still, `frame ${f}: frames without moving`).toBeLessThan(2);
      if (f - low.frame !== WITHIN) continue;
      checks.push({ frame: f, since: low.frame, up: head - low.head, head });
    }
    stage.dispose();
    expect(checks.length).toBeGreaterThan(0);
    for (const { frame, since, up, head } of checks)
      if (stood - head > UP)
        expect.soft(up, `frame ${frame}: head up since ${since}`).toBeGreaterThan(UP);
  });
});
