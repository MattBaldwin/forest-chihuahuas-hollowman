import { emptyInput, INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import { DEFAULT_COMBAT, type PlayerMotionState } from '@fch/sim';
import { describe, expect, it } from 'vitest';
import type { Foe } from '../src/net/attack-step';
import { dodgePast, passedBy, passedOn } from '../src/net/dodge-past';

/* #310: a dodge at someone goes round their shoulder. The sim runs it as any other. */
const METRES = (DEFAULT_COMBAT.dodgeSpeed * DEFAULT_COMBAT.dodgeMs) / 1000;
const DODGE = INPUT_BUTTON.DODGE;

/** Yaw 0 looks along -Z. Returns how near it comes to each foe (m) and where it points. */
function run(over: Partial<InputCommand>, foes: Foe[], side: 1 | -1 = 1, combat: object = {}) {
  const cmd = { ...emptyInput(1, 1), buttons: DODGE, ...over };
  const was = { ...cmd };
  const pressed = (cmd.buttons & DODGE) !== 0;
  const state = { x: 0, z: 0, combat: { action: 'NONE', buffered: null, ...combat } };
  const past = dodgePast(
    { state: state as unknown as PlayerMotionState },
    cmd,
    pressed,
    foes,
    side,
  );
  const [mx, my] = cmd.moveX === 0 && cmd.moveY === 0 ? [0, -1] : [cmd.moveX, cmd.moveY];
  const len = Math.hypot(mx, my);
  const [s, c] = [Math.sin(cmd.yaw), Math.cos(cmd.yaw)];
  const x = (c * mx - s * my) / len;
  const z = (-s * mx - c * my) / len;
  const near = foes.map((f) => {
    const t = Math.max(0, Math.min(METRES, f.x * x + f.z * z));
    return Math.hypot(f.x - x * t, f.z - z * t);
  });
  return {
    past: past !== null,
    cmd,
    near,
    bent: cmd.moveX !== was.moveX || cmd.moveY !== was.moveY,
  };
}

describe('dodgePast (#310)', () => {
  it('passes someone straight ahead with room to spare, whatever the look', () => {
    for (const yaw of [0, 1, -2.5])
      for (const far of [1, 1.6, 2.4]) {
        const foe = { x: -Math.sin(yaw) * far, z: -Math.cos(yaw) * far };
        const r = run({ yaw, moveY: 1 }, [foe]);
        expect(r.past).toBe(true);
        expect(r.near[0]).toBeGreaterThan(0.8);
      }
  });

  it('makes more room for someone wide', () => {
    expect(run({ moveY: 1 }, [{ x: 0, z: -2, radius: 0.6 }]).near[0]).toBeGreaterThan(1.05);
  });

  it('makes more room for one who reels from a blow, and leans', () => {
    for (const far of [1.4, 2]) {
      const foe = { x: 0, z: -far };
      const more = run({ moveY: 1 }, [{ ...foe, reeling: true }]).near[0]!;
      expect(more - run({ moveY: 1 }, [foe]).near[0]!).toBeGreaterThan(0.2);
    }
  });

  it('goes to the side the stick leans to, and dead on to the given one', () => {
    const foe = { x: 0, z: -1.6 };
    expect(run({ moveX: 0.2, moveY: 0.9 }, [foe], -1).cmd.moveX).toBeGreaterThan(0.4);
    expect(run({ moveX: -0.2, moveY: 0.9 }, [foe], 1).cmd.moveX).toBeLessThan(-0.4);
    expect(run({ moveY: 1 }, [foe], 1).cmd.moveX).toBeGreaterThan(0);
    expect(run({ moveY: 1 }, [foe], -1).cmd.moveX).toBeLessThan(0);
  });

  it('takes the other shoulder when someone stands on this one', () => {
    const r = run({ moveY: 1 }, [
      { x: 0, z: -1.4 },
      { x: 1.2, z: -1.6 },
    ]);
    expect(r.cmd.moveX).toBeLessThan(0);
    expect(Math.min(...r.near)).toBeGreaterThan(0.8);
  });

  it('steps back round someone behind, with the stick at rest', () => {
    const r = run({}, [{ x: 0, z: 1.5 }]);
    expect(r.bent).toBe(true);
    expect(r.near[0]).toBeGreaterThan(0.8);
  });

  it('leaves every other dodge as the stick has it', () => {
    const foe = { x: 0, z: -1.5 };
    expect(run({ moveY: -1 }, [foe])).toMatchObject({ bent: false, past: false });
    expect(run({ moveX: 1 }, [foe])).toMatchObject({ bent: false, past: false });
    expect(run({ moveY: 1 }, [{ x: 0, z: -3.5 }])).toMatchObject({ bent: false, past: false });
    expect(run({}, [])).toMatchObject({ bent: false, past: false });
    // Close by, but not in the way.
    expect(run({ moveY: 1 }, [{ x: 1, z: -1.5 }])).toMatchObject({ bent: false, past: true });
  });

  it('never bends one steered clearly to a side, however close they stand', () => {
    for (const far of [0.7, 0.8, 1, 1.5, 2.5])
      for (let deg = 46; deg <= 314; deg += 4) {
        const a = (deg * Math.PI) / 180;
        const stick = { moveX: Math.sin(a), moveY: Math.cos(a) };
        expect(run(stick, [{ x: 0, z: -far }]).bent, `${deg} degrees at ${far} m`).toBe(false);
      }
  });

  it('only as the dodge starts, a buffered one too', () => {
    const foe = { x: 0, z: -1.5 };
    expect(run({ moveY: 1, buttons: 0 }, [foe]).bent).toBe(false);
    expect(run({ moveY: 1 }, [foe], 1, { action: 'DODGE' }).bent).toBe(false);
    expect(run({ moveY: 1, buttons: 0 }, [foe], 1, { buffered: 'DODGE' }).bent).toBe(true);
  });
});

describe('whom a dodge goes round (#310)', () => {
  const at = { x: 0, z: 0 };
  // Straight ahead, up the screen (-Z).
  const cmd = { ...emptyInput(1, 1), moveX: 0, moveY: 1, yaw: 0 };

  it('is the nearest in its way, and the side is theirs, whoever else stands there', () => {
    const met = { x: 0.2, z: -1.2 };
    const behindThem = { x: -0.3, z: -2.1 };
    const beside = { x: -1.1, z: 0.4 };
    for (const foes of [
      [met, behindThem, beside],
      [beside, behindThem, met],
    ]) {
      expect(passedBy(at, cmd, foes)).toBe(met);
      expect(passedOn(at, cmd, foes)).toBe(passedOn(at, cmd, [met]));
    }
    expect(passedOn(at, cmd, [behindThem])).toBe(-passedOn(at, cmd, [met]));
  });

  it('is nobody with the way clear', () => {
    expect(passedBy(at, cmd, [{ x: 2, z: 1 }])).toBeNull();
  });
});
