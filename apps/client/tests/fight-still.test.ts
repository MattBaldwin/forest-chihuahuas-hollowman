import { describe, expect, it } from 'vitest';
import { acrossScreen, type FramingView } from '../src/camera/fight-framing';
import { FightStill } from '../src/camera/fight-still';
import { edgeMark } from '../src/state/foe-mark';

/** #484: the camera turns by itself only for one who is about to leave the picture. */
const UPRIGHT: FramingView = {
  depth: 4,
  side: 0.5,
  halfWidth: 0.35,
  lens: -0.2,
  buttons: 1,
  clear: 0.27,
};
const DEG = Math.PI / 180;

/** Let it run: `foe` by the time (m, from the player; the look begins along -Z). */
function run(rate: number, seconds: number, foe: (t: number) => { x: number; z: number }) {
  const still = new FightStill();
  const out: { yaw: number; by: number; across: number }[] = [];
  let yaw = 0;
  for (let i = 1; i <= seconds * rate; i++) {
    const at = foe(i / rate);
    still.begin();
    still.see(at.x, at.z, 1);
    const by = still.turn(UPRIGHT, yaw, 0, 0, 1 / rate);
    yaw += by;
    const aside = Math.atan2(
      at.x * Math.cos(yaw) - at.z * Math.sin(yaw),
      -at.x * Math.sin(yaw) - at.z * Math.cos(yaw),
    );
    out.push({ yaw, by, across: acrossScreen(UPRIGHT, Math.hypot(at.x, at.z), aside) });
  }
  return { out, still };
}

describe.each([60, 30, 20, 10])('the fight camera at %i pictures a second', (rate) => {
  it('stands still while they stay in the picture', () => {
    const { out } = run(rate, 4, (t) => ({ x: 0.5 * Math.sin(3 * t), z: -1.6 }));
    expect(out.every((p) => p.by === 0)).toBe(true);
  });

  it.each([1, -1])(
    'comes round once for one who leaves it, slowly, and no further than it must (%i)',
    (way) => {
      // He steps out to a side and stands there.
      const { out } = run(rate, 5, (t) => ({
        x: way * Math.min(way > 0 ? 3 : 1.8, 1.8 * t),
        z: -1,
      }));
      const last = out.at(-1)!;
      expect(Math.abs(last.across)).toBeLessThan(0.76);
      expect(Math.abs(last.across)).toBeGreaterThan(0.6);
      expect(Math.max(...out.map((p) => Math.abs(p.by) * rate))).toBeLessThanOrEqual(60.01 * DEG);
      // One way, without stopping in between, and then still.
      const moving = out.map((p) => p.by !== 0);
      expect(moving.filter((m, i) => m && !moving[i - 1])).toHaveLength(1);
      expect(out.every((p) => p.by * way <= 0)).toBe(true);
      expect(last.by).toBe(0);
      expect(Math.max(...out.map((p) => Math.abs(p.across)))).toBeLessThan(1);
    },
  );

  it('goes along with one who strolls on, in no more than two turns', () => {
    const { out } = run(rate, 5, (t) => ({ x: -Math.min(3, 1.2 * t), z: -1 }));
    expect(Math.max(...out.map((p) => Math.abs(p.across)))).toBeLessThan(1);
    const moving = out.map((p) => p.by !== 0);
    expect(moving.filter((m, i) => m && !moving[i - 1]).length).toBeLessThanOrEqual(2);
  });

  it('finds one who got behind the player', () => {
    const { out } = run(rate, 5, () => ({ x: 0.6, z: 1.2 }));
    expect(Math.abs(out.at(-1)!.across)).toBeLessThan(0.76);
    expect(out.at(-1)!.by).toBe(0);
  });

  it('leaves the view to whoever drags it', () => {
    const still = new FightStill();
    still.yield();
    for (let t = 0; t < 1.4; t += 1 / rate) {
      still.begin();
      still.see(3, -0.5, 1);
      expect(still.turn(UPRIGHT, 0, 0, 0, 1 / rate)).toBe(0);
    }
  });

  it('standing, stays for the one in the picture when another winds up out of it', () => {
    const still = new FightStill();
    for (let i = 0; i < 4 * rate; i++) {
      still.begin();
      still.see(0, -1.5, 1, 1);
      still.see(-1.6, 0.8, 3, 2);
      expect(still.turn(UPRIGHT, 0, 0, 0, 1 / rate)).toBe(0);
    }
  });

  it('standing, turns for the one they strike at, and then rests', () => {
    const still = new FightStill();
    let yaw = 0;
    let stopped = 0;
    for (let i = 1; i <= 8 * rate; i++) {
      const first = i < 3 * rate;
      still.begin();
      still.see(1.9, -0.6, 1, 1, !first);
      still.see(-1.9, 0.2, 1, 2, first);
      const by = still.turn(UPRIGHT, yaw, 0, 0, 1 / rate);
      if (by === 0 && yaw > 0 && !stopped) stopped = i / rate;
      if (stopped && i / rate < stopped + 2) expect(by).toBe(0);
      yaw += by;
    }
    expect(stopped).toBeGreaterThan(0);
  });

  it('walking, keeps the one who winds up inside when two do not fit', () => {
    const still = new FightStill();
    let yaw = 0;
    for (let i = 0; i < 4 * rate; i++) {
      still.begin();
      still.see(1.6, -0.2, 1);
      still.see(-1.6, -0.2, 2);
      yaw += still.turn(UPRIGHT, yaw, 0, 0, 1 / rate, true);
    }
    const aside = Math.atan2(
      -1.6 * Math.cos(yaw) + 0.2 * Math.sin(yaw),
      1.6 * Math.sin(yaw) + 0.2 * Math.cos(yaw),
    );
    expect(Math.abs(acrossScreen(UPRIGHT, Math.hypot(1.6, 0.2), aside))).toBeLessThan(0.76);
  });

  it('does not turn round to one behind them whom they do not fight', () => {
    const still = new FightStill();
    for (let i = 0; i < 2 * rate; i++) {
      still.begin();
      still.see(0, -1.5, 1);
      still.see(0.2, 1.5, 0);
      expect(still.turn(UPRIGHT, 0, 0, 0, 1 / rate)).toBe(0);
    }
  });

  it('comes after a dodge in one move, and is with them on a walk', () => {
    const still = new FightStill();
    const at = { x: 0, y: 0, z: 0 };
    const behind: number[] = [];
    let was = 0;
    for (let t = 1 / rate; t < 2.5; t += 1 / rate) {
      const dodging = t > 0.5 && t <= 0.9;
      at.x += (dodging ? 7 : 1) / rate;
      const { x } = still.follow(at, dodging, 1 / rate);
      if (t <= 0.5) expect(x).toBeCloseTo(at.x, 9);
      // Never back.
      expect(x).toBeGreaterThanOrEqual(was);
      was = x;
      behind.push(at.x - x);
    }
    expect(Math.max(...behind)).toBeGreaterThan(0.55);
    expect(Math.max(...behind)).toBeLessThan(0.75);
    expect(behind.at(-1)).toBeLessThan(0.01);
  });
});

describe('the mark of one at the edge of the picture', () => {
  const at = (x: number, behind = false) => edgeMark(x, 0.1, behind, 390, 844, true);
  it('is none while their head is in it', () => {
    expect(at(0)).toBeNull();
    expect(at(-0.9)).toBeNull();
  });
  it.each([
    [-0.95, false, -1],
    [-3, false, -1],
    [1.4, false, 1],
    [0.5, true, -1],
    [-0.5, true, 1],
  ] as const)('stands at their side (%f, behind the camera: %s)', (x, behind, edge) => {
    const mark = at(x, behind)!;
    expect(mark.edge).toBe(edge);
    expect(mark.x).toBe(edge > 0 ? 370 : 20);
    expect(mark.y / 844).toBeGreaterThanOrEqual(0.25);
    expect(mark.y / 844).toBeLessThanOrEqual(0.5);
  });
});
