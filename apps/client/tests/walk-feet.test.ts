import {
  type Appearance,
  BODY_FRAMES,
  type BodyFrame,
  DEFAULT_APPEARANCE,
  MAX_HEIGHT_M,
  MIN_HEIGHT_M,
} from '@fch/protocol';
import { type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { findSoles } from '../src/characters/ground-contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

/*
 * No skating while walking (#310): at every steady speed, a stick half pushed as much as a full
 * one, attacking or not, the sole that carries the body stays where it is on the ground.
 */
/** The recordings' frame rate, so the limit reads as it is judged: 2 cm in a frame. */
const FPS = 30;
const NAMES = ['FootL', 'FootR'];

async function slide(
  frame: BodyFrame,
  speed: number,
  attacking = false,
  shape: Partial<Appearance> = {},
) {
  const rig = await loadRealRig(frame);
  const view = new CharacterView(
    PLAYER_RIGS[frame],
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
    rig.swings,
  );
  view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: frame, ...shape });
  const soles = findSoles(rig.source, NAMES)!;
  const feet = NAMES.map((n) => view.body.getObjectByName(n)!) as Object3D[];
  // Heel and toe of each foot: whichever is lowest is what it stands on.
  const last = [0, 1, 2, 3].map(() => new Vector3());
  const now = last.map(() => new Vector3());
  const slides: number[] = [];
  const PERIOD = 1.3;
  for (let f = 0; f < 5 * FPS; f++) {
    const t = f / FPS;
    let swing: SwingDrive | null = null;
    if (attacking) {
      const n = Math.floor(t / PERIOD);
      const elapsed = t - n * PERIOD;
      const move = { motion: 'forehand', windup: 0.2, active: 0.1, recovery: 0.3 };
      if (elapsed < 0.6) swing = { ...move, elapsed, id: n, early: false };
    }
    view.root.position.set(0, 0, -speed * t); // it faces -Z
    view.update(
      { mode: 'WALK', speed, vy: 0, action: swing ? 'LIGHT_ATTACK' : 'NONE', swing },
      1 / FPS,
    );
    view.root.updateMatrixWorld(true);
    feet.forEach((foot, i) =>
      ([0, 1] as const).forEach((k) =>
        foot.localToWorld(now[i * 2 + k]!.copy(soles.points[i]![k]!)),
      ),
    );
    if (t > 1.5) {
      // The lowest point both now and a frame ago carries the body.
      let low = 0;
      for (let i = 1; i < 4; i++) if (now[i]!.y < now[low]!.y) low = i;
      const p = now[low]!;
      const was = last[low]!;
      if (p.y < 0.008 && was.y < 0.008) slides.push(Math.hypot(p.x - was.x, p.z - was.z) * 100);
    }
    now.forEach((p, i) => last[i]!.copy(p));
  }
  view.dispose();
  slides.sort((a, b) => a - b);
  const at = (q: number) => slides[Math.min(slides.length - 1, Math.floor(q * slides.length))]!;
  return { median: at(0.5), p90: at(0.9), worst: at(1), n: slides.length };
}

describe.each(BODY_FRAMES)('feet at a walk, %s body (#310)', (frame) => {
  it.each([0.3, 0.6, 1.0, 1.44, 2.0, 2.6, 3.6, 5])(
    '%f m/s: a standing foot stays put',
    async (v) => {
      for (const attacking of [false, true]) {
        const s = await slide(frame, v, attacking);
        expect(s.n).toBeGreaterThan(8);
        expect(s.worst).toBeLessThan(2);
      }
    },
  );

  it('the shortest and the tallest, attacking on the move', async () => {
    for (const height of [MIN_HEIGHT_M, MAX_HEIGHT_M])
      for (const v of [1.44, 3.6]) {
        const s = await slide(frame, v, true, { height });
        expect(s.worst, `height ${height}, ${v} m/s`).toBeLessThan(2);
      }
  });
});
