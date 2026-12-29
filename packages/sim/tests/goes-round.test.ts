import { describe, expect, it } from 'vitest';
import type { AiView, Brain } from '../src/ai/brain';
import { goTo } from '../src/ai/brain';
import { goesRound } from '../src/ai/firelight';

const TPS = 20;
/** Metres a tick. */
const PACE = 0.2;

/**
 * Light it avoids lies across its way to somebody (#394): it does not run on the spot before it, but
 * goes round. As the runtime does it: a step whose next metre is too bright is not taken, and says
 * that the way is blocked.
 */
function hunt(light: { x: number; z: number; r: number }) {
  const me = { x: 0, z: 0 };
  const to = { x: 0, z: 20 };
  const b = {
    eid: 1,
    goal: null,
    path: [],
    prowlDir: 1,
    siegeLook: 0,
    siegeSince: 0,
  } as unknown as Brain;
  b.siegeFrom = null;
  const v = {
    tick: 0,
    ticks: (s: number) => Math.round(s * TPS),
    config: { arriveDistance: 0.6 },
    position: () => me,
    walkable: () => true,
    tooBright: (_: Brain, p: { x: number; z: number }) =>
      Math.hypot(p.x - light.x, p.z - light.z) < light.r,
  };
  let from = { ...me, t: 0 };
  let stood = 0;
  for (; v.tick < 40 * TPS; v.tick++) {
    if (!goesRound(b, v as unknown as AiView, me, to)) goTo(b, to, 'RUN');
    const goal = b.goal!;
    const d = Math.hypot(goal.x - me.x, goal.z - me.z);
    const dir = { x: (goal.x - me.x) / d, z: (goal.z - me.z) / d };
    if (v.tooBright(b, { x: me.x + dir.x, z: me.z + dir.z })) b.blocked = true;
    else {
      me.x += dir.x * PACE;
      me.z += dir.z * PACE;
    }
    if (Math.hypot(me.x - to.x, me.z - to.z) < 1) return { there: v.tick / TPS, stood };
    if (Math.hypot(me.x - from.x, me.z - from.z) > 0.5) from = { ...me, t: v.tick };
    stood = Math.max(stood, (v.tick - from.t) / TPS);
  }
  return { there: null, stood };
}

describe('on its way to somebody, past light it avoids', () => {
  it.each([
    ['straight across', { x: 0, z: 10, r: 3 }],
    ['more to one side', { x: 1.5, z: 10, r: 3 }],
    ['more to the other', { x: -1.5, z: 10, r: 4 }],
    ['close by', { x: 0, z: 5, r: 3 }],
  ])('goes round: %s', (_where, light) => {
    const { there, stood } = hunt(light);
    expect(there).not.toBeNull();
    // It stands before it for a second at most, however often it has to try.
    expect(stood).toBeLessThan(1.5);
  });

  it('runs straight at them where nothing is in its way', () => {
    expect(hunt({ x: 30, z: 10, r: 3 }).there).toBeLessThan(5.5);
  });
});
