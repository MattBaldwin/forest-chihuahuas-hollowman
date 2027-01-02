import { describe, expect, it } from 'vitest';
import {
  coveredLift,
  DIAMOND_TIP,
  easeLift,
  LIFT_CLEAR,
  LIFT_EASE_S,
  LIFT_EXIT,
  outlineTopAt,
  type PlayerShape,
} from '../src/camera/foe-mark-place';
import { attackHot } from '../src/ui/touch/TouchControls';

/*
 * #397 G (the supervisor): sideways the foe straight behind the player had its head covered by
 * the player's own figure, so no diamond (0 of 80 samples, upright 80 of 80), and ATTACK, tied to
 * the diamond, went white though a blow would land. Now ATTACK follows the blow, and the covered
 * diamond is lifted at the foe's own x until it clears the player's outline, eased, with
 * hysteresis. Since the blind review of 6b8eaa8b (point 5) with no stem: it ended on the player.
 */
const player: PlayerShape = {
  head: { x: 420, y: 200, r: 16 },
  body: { left: 395, right: 445, top: 214, bottom: 330 },
};

describe('the diamond over a foe the player covers (#397 G)', () => {
  it('covered: lifted until its tip clears the outline (hair included) by LIFT_CLEAR', () => {
    const head = { x: 424, y: 205 };
    const markY = 190; // its own place, on the player's head
    const l = coveredLift(head, markY, player, false);
    expect(l.lifted).toBe(true);
    const tip = markY - l.lift + DIAMOND_TIP;
    const top = outlineTopAt(head.x, player)!;
    expect(top).toBeLessThan(player.head.y - player.head.r + 1);
    expect(top - tip).toBeCloseTo(LIFT_CLEAR, 5);
  });

  it('not covered: as before, no lift', () => {
    expect(coveredLift({ x: 520, y: 205 }, 190, player, false)).toEqual({ lifted: false, lift: 0 });
    expect(coveredLift({ x: 424, y: 205 }, 190, null, false)).toEqual({ lifted: false, lift: 0 });
  });

  it('hysteresis: a lifted diamond stays lifted at the edge, and comes down once well clear', () => {
    const edge = { x: player.body.right + LIFT_EXIT / 2, y: 260 };
    expect(coveredLift(edge, 240, player, false).lifted).toBe(false);
    expect(coveredLift(edge, 240, player, true).lifted).toBe(true);
    const clear = { x: player.body.right + LIFT_EXIT + 2, y: 260 };
    expect(coveredLift(clear, 240, player, true).lifted).toBe(false);
  });

  it('no hop: the lift eases in over about 0.15 s, frame by frame', () => {
    let lift = 0;
    const steps: number[] = [];
    for (let t = 0; t < LIFT_EASE_S * 1.5; t += 1 / 60) {
      lift = easeLift(lift, 40, 1 / 60);
      steps.push(lift);
    }
    expect(steps[0]).toBeLessThan(40 * 0.5);
    const jumps = steps.map((v, k) => v - (k ? steps[k - 1]! : 0));
    expect(Math.max(...jumps)).toBeLessThan(40 * 0.35);
    const at = steps[Math.round(LIFT_EASE_S * 60) - 1]!;
    expect(at).toBeGreaterThan(40 * 0.9);
  });

  it('ATTACK is gold whenever a blow would land, diamond drawn or not', () => {
    expect(attackHot(true, false)).toBe(true);
    expect(attackHot(false, false)).toBe(false);
  });
});

describe('no stem from a lifted diamond (#397 blind review of 6b8eaa8b, point 5)', () => {
  it('the mark neither draws nor carries a stem', async () => {
    const { readFileSync } = await import('node:fs');
    const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
    expect(read('ui/screens/FoeMark.tsx')).not.toMatch(/stem/i);
    expect(read('ui/screens/GameHud.module.css')).not.toMatch(/foeStem/);
    expect(read('state/foe-mark.ts')).not.toMatch(/stem/);
  });
});
