import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { type Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * Struck from the front, the player folded into the attacker's chest, and the two bodies shared one
 * place (#310). Head and chest go away from the blow first, and whoever lunges stops an arm's length off.
 */
const FPS = 30;
/** So many pictures the head goes away from them, one after the other. */
const PICTURES = 4;
/** ... and so far in all (m). */
const AWAY = 0.2;
/** Trunk to trunk, over the ground, while the claw is out (m): 0.65 before. */
const APART = 0.72;
const BLOWS = 3;

const at = (o: { getObjectByName(n: string): unknown }, name: string): Vector3 =>
  (o.getObjectByName(name) as Object3D).getWorldPosition(new Vector3());
const flat = (a: Vector3, b: Vector3): number => Math.hypot(a.x - b.x, a.z - b.z);

describe.each(BODY_FRAMES)('a claw from the front at a %s body', (frame) => {
  it.each([1.6, 2.2])(
    'begun %f m off: the head goes away, and the trunks stay apart',
    async (ahead) => {
      const stage = await fightStage({
        foe: 'enemy.hollowed',
        foes: [{ ahead, right: 0 }],
        fps: FPS,
        weapon: null,
        health: 1000,
        appearance: { ...DEFAULT_APPEARANCE, bodyFrame: frame },
      });
      let hit = -Infinity;
      let blows = 0;
      let f = -FPS;
      stage.session.onEvents((events) => {
        for (const e of events)
          if (e.type === 'ENTITY_DAMAGED' && e.entityId === stage.me) {
            hit = f;
            blows++;
          }
      });
      const head = new Vector3();
      const from = new Vector3();
      const way = new Vector3();
      for (; f < 9 * FPS && (blows < BLOWS || f <= hit + PICTURES); f++) {
        stage.input.touchAction('jump', f < 2 - FPS);
        stage.step();
        const seen = stage.seen();
        const me = seen.find((s) => s.id === stage.me)!.view;
        const them = seen.find((s) => s.id !== stage.me)?.view;
        if (!them) continue;
        const now = at(me.root, 'Head');
        if (f === hit) {
          way.copy(now).sub(at(them.root, 'Chest')).setY(0).normalize();
          from.copy(now);
        } else if (f <= hit + PICTURES)
          expect
            .soft(
              now.clone().sub(head).dot(way),
              `${f - hit} pictures after hit ${blows}: head (m)`,
            )
            .toBeGreaterThan(-0.005);
        if (f === hit + PICTURES)
          expect.soft(now.clone().sub(from).dot(way), `hit ${blows} (m)`).toBeGreaterThan(AWAY);
        head.copy(now);
        const phase = them.character!.swing?.phase ?? 0;
        if (phase > 0.8 && phase < 1.5)
          for (const part of ['Hips', 'Chest'])
            expect
              .soft(flat(at(me.root, part), at(them.root, part)), `picture ${f}: ${part} (m)`)
              .toBeGreaterThan(APART);
      }
      stage.dispose();
      expect(blows).toBe(BLOWS);
    },
  );
});
