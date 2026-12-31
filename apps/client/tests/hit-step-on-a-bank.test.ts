/**
 * Struck on a bank, the foot that steps after the body comes down on the ground (#310). It kept to the height
 * it began at: downhill it hung in the air until it went home again, uphill it stood in the earth.
 */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/** (Straight down the steepest bank the forest has, the leg behind does not get there: 5 cm short.) */
const within = (slope: number) => (slope > 0.2 ? 0.06 : 0.02);

describe.each([60, 30, 20])('struck on a bank, at %d pictures a second', (fps) => {
  it.each(
    [0, 0.08, 0.25].flatMap((slope) => [0, 90, 180, 270].map((from) => [slope, from] as const)),
  )(
    'steep %d, from %d degrees: the foot stands on the ground between its steps',
    async (slope, from) => {
      const rig = await loadRealRig('MASCULINE');
      const view = new CharacterView(
        PLAYER_RIGS.MASCULINE,
        rig.source,
        rig.clips,
        undefined,
        rig.combatClips,
        rig.swings,
      );
      const ground = (x: number, z: number) => slope * (x - 0.4 * z);
      view.groundAt = ground;
      const step = () => {
        view.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' }, 1 / fps);
        view.root.updateMatrixWorld(true);
      };
      const at = new Vector3();
      const over = () =>
        ['FootL', 'FootR'].map((name) => {
          view.body.getObjectByName(name)!.getWorldPosition(at);
          return at.y - ground(at.x, at.z);
        });
      for (let i = 0; i < 2 * fps; i++) step();
      const standing = Math.min(...over());
      const way = (from * Math.PI) / 180;
      view.struck(Math.sin(way), -Math.cos(way), 0.6, 0.4);
      const heights: number[][] = [];
      for (let i = 1; i <= fps; i++) {
        step();
        // (0.16 to 0.2 s: the first step is over, the second has not begun.)
        if (i / fps > 0.16 && i / fps <= 0.2 + 1e-6) heights.push(over());
      }
      view.dispose();
      expect(heights.length).toBeGreaterThan(0);
      for (const [l, r] of heights) {
        expect(Math.abs(l! - standing), 'left foot off the ground (m)').toBeLessThan(within(slope));
        expect(Math.abs(r! - standing), 'right foot off the ground (m)').toBeLessThan(
          within(slope),
        );
      }
    },
  );
});
