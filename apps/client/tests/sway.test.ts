import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* One who waits their turn stood like a statue for half a second (#372). */
describe('an enemy who waits', () => {
  async function film(sways: boolean, seed = 5) {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(
      PLAYER_RIGS.MASCULINE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    view.groundAt = () => 0;
    if (sways) view.swayAs(seed);
    const heads: Vector3[] = [];
    const feet: Vector3[] = [];
    const at = (name: string) => view.body.getObjectByName(name)!.getWorldPosition(new Vector3());
    for (let i = 0; i < 30 * 12; i++) {
      view.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' }, 1 / 30);
      view.root.updateMatrixWorld(true);
      heads.push(at('Head'));
      feet.push(at('FootL'));
    }
    view.dispose();
    /** The furthest from where it was, in the stillest half a second. */
    const stillest = heads.slice(60, -15).reduce((least, h, i) => {
      const next = heads.slice(60 + i, 60 + i + 15);
      return Math.min(least, Math.max(...next.map((n) => n.distanceTo(h))));
    }, Infinity);
    const fastest = Math.max(...heads.slice(1).map((h, i) => h.distanceTo(heads[i]!)));
    const slides = Math.max(...feet.slice(60).map((f) => f.distanceTo(feet[60]!)));
    return { heads, stillest, fastest, slides };
  }

  it('never stands stock still, moves softly, and keeps its feet', async () => {
    const plain = await film(false);
    expect(plain.stillest).toBeLessThan(0.008);
    const { stillest, fastest, slides } = await film(true);
    expect(stillest).toBeGreaterThan(0.02);
    expect(fastest).toBeLessThan(0.02);
    expect(slides).toBeLessThan(plain.slides + 0.005);
  });

  it('is not in step with the next one', async () => {
    const [a, b] = [await film(true, 5), await film(true, 6)];
    const apart = a.heads.map((h, i) => h.distanceTo(b.heads[i]!));
    expect(Math.max(...apart.slice(60))).toBeGreaterThan(0.03);
  });
});
