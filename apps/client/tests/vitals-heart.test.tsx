import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { VitalsHud } from '../src/ui/screens/vitals/VitalsHud';
import { vitalsView, type VitalsInput } from '../src/ui/screens/vitals/vitals-model';

/*
 * #296 round 10 review: the heart was cracked at low health but whole at 0, which read as healed.
 * At 0 it is broken, split from its notch to its point: at least as cracked as when low.
 */

const input = (health: number): VitalsInput => ({
  health,
  healthMax: 100,
  stamina: 50,
  staminaMax: 100,
  exhausted: false,
  inFight: true,
  lastHit: null,
  now: 0,
});

const heart = (health: number) => {
  const html = renderToStaticMarkup(<VitalsHud view={vitalsView(input(health))} touch />);
  return html.match(/<svg[^>]*data-testid="health-heart"[\s\S]*?<\/svg>/)![0];
};

/** How far down a path in `svg` with class `cls` reaches (an `M x y` then relative `l` pairs). */
const reach = (svg: string, cls: string): number => {
  const d = svg.match(new RegExp(`class="[^"]*${cls}[^"]*" d="([^"]+)"`))![1]!;
  const [, y0, rest] = d.match(/^M[\d.]+ ([\d.]+)l(.*)$/)!;
  const nums = rest!.match(/-?[\d.]+/g)!.map(Number);
  let y = Number(y0);
  let max = y;
  for (let i = 1; i < nums.length; i += 2) max = Math.max(max, (y += nums[i]!));
  return max;
};

describe('the heart (#296 round 10)', () => {
  it('is whole when healthy, cracked when low, broken through at 0', () => {
    const whole = heart(80);
    expect(whole).toContain('data-broken="false"');
    expect(whole).not.toMatch(/heartCrack|heartSplit/);

    const low = heart(10);
    expect(low).toContain('data-low="true"');
    expect(low).toMatch(/heartCrack/);
    expect(low).not.toMatch(/heartSplit/);

    const zero = heart(0);
    expect(zero).toContain('data-broken="true"');
    expect(zero).toMatch(/heartSplit/);
    expect(zero).toMatch(/heartCrack/);
    // Split from the notch right down to the point: further than the low crack runs.
    expect(reach(zero, 'heartSplit')).toBeGreaterThan(reach(low, 'heartCrack'));
    expect(reach(zero, 'heartSplit')).toBeGreaterThanOrEqual(20);
  });
});
