import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { WILD_CHIHUAHUA_FOOTPRINT, WildChihuahuaView } from '../src/characters/wild-chihuahua-view';
import type { Footprint } from '../src/engine/contact-shadows';
import { CHIHUAHUA_SHOULDER_HEIGHT } from '../src/lookdev/stand-ins';

/** A wild chihuahua's stand-in body (#64): the look-dev chihuahua, posed by what the sim says. */
describe('the wild chihuahua view (#64)', () => {
  const idle = { mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' } as const;
  const box = (v: WildChihuahuaView) => {
    v.root.updateMatrixWorld(true);
    return new Box3().setFromObject(v.root);
  };

  it('is real-life size and faces the way the sim says (yaw 0 faces -Z)', () => {
    const v = new WildChihuahuaView();
    v.update(idle, 0);
    const b = box(v);
    // Ears included, it stands well under a player's knee.
    expect(b.max.y).toBeGreaterThan(CHIHUAHUA_SHOULDER_HEIGHT);
    expect(b.max.y).toBeLessThan(0.45);
    expect(b.min.y).toBeCloseTo(0, 2);
    // Its snout is the far end toward -Z; its tail is the near end toward +Z.
    expect(-b.min.z).toBeGreaterThan(b.max.z);
    v.dispose();
  });

  it('lunges into a bite and flinches back from a blow, and stands still otherwise', () => {
    const v = new WildChihuahuaView();
    v.update(idle, 0.016);
    const rest = box(v);
    v.update({ ...idle, action: 'LIGHT_ATTACK' }, 0.016);
    expect(box(v).min.z).toBeLessThan(rest.min.z - 0.03);
    expect(box(v).max.y).toBeLessThan(rest.max.y); // head down
    v.update({ ...idle, action: 'STAGGER' }, 0.016);
    expect(box(v).min.z).toBeGreaterThan(rest.min.z + 0.01);
    expect(box(v).max.y).toBeGreaterThan(rest.max.y); // head up
    v.update(idle, 0.016);
    expect(box(v).min.z).toBeCloseTo(rest.min.z, 5);
    v.dispose();
  });

  it('casts a small contact shadow on the ground under it', () => {
    const v = new WildChihuahuaView();
    v.root.position.set(3, 1.2, -4);
    v.update(idle, 0);
    const out: Footprint = { x: 0, z: 0, ground: 0, radius: 0, height: 0 };
    v.footprint(out, () => 1.2);
    expect(out).toMatchObject({ x: 3, z: -4, ground: 1.2, radius: WILD_CHIHUAHUA_FOOTPRINT });
    expect(out.height).toBeCloseTo(0, 5);
    // Before the world loads (no ground yet), it lies at the feet.
    v.footprint(out, () => Number.NaN);
    expect(out.ground).toBe(1.2);
    v.dispose();
  });
});
