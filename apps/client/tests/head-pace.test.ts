import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HeadPace } from '../src/characters/head-pace';

/* Whatever a wind-up, a join and a hit add up to, no head is thrown between two pictures (#372). */
const PICTURE = 1 / 30;
/** The furthest a head goes in the time of a picture, outside its own blow (m). */
const MOST = 0.24;

function body() {
  const [root, waist, head] = [new Object3D(), new Object3D(), new Object3D()];
  root.add(waist);
  waist.add(head);
  waist.position.y = 1;
  head.position.y = 0.6;
  return { root, waist, head };
}

describe.each([30, 60, 144])('the head of a fighting body, %i pictures a second', (fps) => {
  /** The back is upright for a while, then bent by `bend` (rad) from one frame to the next. */
  const thrown = (bend: number, phase: number) => {
    const { root, waist, head } = body();
    const pace = new HeadPace(root, waist, head);
    const at: Vector3[] = [];
    for (let i = 0; i < fps; i++) {
      waist.rotation.set(i < fps / 2 ? 0 : bend, 0, 0);
      pace.update(1 / fps, true, phase);
      at.push(head.getWorldPosition(new Vector3()));
    }
    let most = 0;
    const n = Math.max(1, Math.floor(fps * PICTURE));
    for (let i = n; i < at.length; i++) most = Math.max(most, at[i]!.distanceTo(at[i - n]!));
    waist.rotation.set(bend, 0, 0);
    root.updateMatrixWorld(true);
    return { most, left: head.getWorldPosition(new Vector3()).distanceTo(at.at(-1)!) };
  };

  it('goes over in several frames, and gets there', () => {
    const { most, left } = thrown(1.2, 4);
    expect(most).toBeGreaterThan(0.15);
    expect(most).toBeLessThan(MOST);
    expect(left).toBeLessThan(1e-3);
  });

  it('is quicker in its own blow', () => {
    expect(thrown(1.2, 0.8).most).toBeGreaterThan(MOST);
  });

  it('is left alone where nothing is too fast', () => {
    const { most } = thrown(0.05, 4);
    expect(most).toBeCloseTo(2 * 0.6 * Math.sin(0.025), 4);
  });
});
