import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import type { Trunk } from '../src/characters/arm-stop';
import { FallsClear } from '../src/characters/falls-clear';
import { StandsOff } from '../src/characters/stands-off';
import { PlayerView } from '../src/characters/player-view';
import { swingFor } from '../src/combat-fx/swing-for';
import { gameContent } from '../src/content';
import { fightStage } from './fixtures/fight-stage';
import { loadRealRig } from './fixtures/real-rig';

/*
 * No picture leaves a bone nowhere (#310). In a night fight at a few pictures a second, a stick's blow
 * landed in a picture that stood still for a hit: 0 / 0. He healed in the next; the Hollowed that leant
 * back from him kept it for good, and its blood and its sounds went there.
 */

/** The first bone of `root` that is not at a place, or ''. */
function nowhere(root: Object3D): string {
  let name = '';
  root.traverse((o) => {
    const { position: p, quaternion: q, scale: s } = o;
    const sum = p.x + p.y + p.z + q.x + q.y + q.z + q.w + s.x + s.y + s.z;
    if (!name && !Number.isFinite(sum)) name = o.name || 'root';
  });
  return name;
}

interface Fight {
  fps: number;
  weapon: string | null;
  seconds: number;
  seed: number;
}

/** Blow after blow among three who strike, run in, reel and go down, the pauses falling where they like. */
async function fight({ fps, weapon, seconds, seed }: Fight) {
  let turn = seed * 7919;
  const chance = () => (turn = (turn * 16807) % 2147483647) / 2147483647;
  const stage = await fightStage({
    foes: [
      { ahead: 1.4, right: 0 },
      { ahead: 5, right: 1.5 },
      { ahead: -1.6, right: 0.6 },
    ],
    foe: 'enemy.hollowed',
    health: 30 + 60 * chance(),
    weapon,
    fps,
    assist: true,
  });
  const found: string[] = [];
  const states = new Set<string>();
  let next = 0;
  let held = 0;
  let pauses = 0;
  while (stage.t < seconds) {
    if (held > 0 && --held === 0) stage.input.touchAction('attackLight', false);
    if (held === 0 && stage.t >= next) {
      next = stage.t + 0.3 + 0.4 * chance();
      // (Down and up again within one long picture, or still down in the next ones: a tap or a hold.)
      held = Math.floor(chance() * 3 + chance() * 0.2 * fps);
      stage.input.touchAction('attackLight', true);
      if (held === 0) stage.input.touchAction('attackLight', false);
      const moves = chance() < 0.4;
      stage.input.setTouchMove(moves ? chance() * 2 - 1 : 0, moves ? chance() * 2 - 1 : 0, false);
    }
    // Any of them is stopped for a hit, whoever gave it.
    for (const s of stage.seen())
      if (chance() < Math.min(0.4, 5 / fps)) {
        s.view.character?.hitStop(60 + 100 * chance());
        pauses++;
      }
    stage.step();
    for (const s of stage.seen()) {
      states.add(`${s.kind} ${s.action}`);
      const bone = nowhere(s.view.root);
      if (bone) found.push(`${s.kind} ${s.action} ${bone} at ${stage.t.toFixed(2)}`);
    }
  }
  stage.dispose();
  return { found, states, pauses };
}

describe('every bone is at a place after every picture (#310)', () => {
  describe.each([60, 30, 10, 4, 2])('%i pictures a second', (fps) => {
    it.each(['item.stick', null])('with %s in the hand', async (weapon) => {
      const states = new Set<string>();
      // (As many pictures at each rate, or near it.)
      const [runs, seconds] = fps >= 30 ? [1, 6] : fps === 10 ? [2, 10] : [5, 16];
      for (let seed = 1; seed <= runs; seed++) {
        const seen = await fight({ fps, weapon, seconds, seed });
        expect(seen.found.slice(0, 3)).toEqual([]);
        expect(seen.pauses).toBeGreaterThan(0);
        for (const s of seen.states) states.add(s);
      }
      // It was a fight.
      for (const s of ['PLAYER LIGHT_ATTACK', 'ENEMY LIGHT_ATTACK', 'ENEMY STAGGER'])
        expect([...states]).toContain(s);
    });
  });

  /** Drawn from the tap for two pictures of `long` s; then one in which the sim has it and a hit stops him. */
  async function stoppedAsItLands(long: number, next: number) {
    const rigs = {
      MASCULINE: await loadRealRig('MASCULINE'),
      FEMININE: await loadRealRig('FEMININE'),
    };
    const [me, foe] = [new PlayerView(rigs), new PlayerView(rigs)];
    for (const v of [me, foe]) v.setAppearance(DEFAULT_APPEARANCE);
    foe.root.position.z = -1.3;
    foe.character!.useClaws();
    foe.bodiesNear = () => [{ id: 1, x: 0, y: 0, z: 0, trunk: me.character!.trunk }] as never;
    me.groundAt = foe.groundAt = () => 0;
    me.character!.setWeaponLength(0.61);
    me.bodiesNear = () => [{ id: 2, x: 0, y: 0, z: -1.3, trunk: foe.character!.trunk }] as never;
    me.swingAim = () => ({ id: 2, distance: 1.3, bearing: 0, after: 0, radius: 0.35, height: 1.8 });
    const { motion } = swingFor(gameContent(), 'moveset.club:LIGHT', 0)!;
    const draw = (dt: number, swing: object | null, action = 'NONE') => {
      me.update({ mode: 'IDLE', speed: 0, vy: 0, action, swing } as never, dt);
      foe.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' } as never, dt);
    };
    for (let i = 0; i < 30; i++) draw(1 / 30, null);
    // (As the game gave it.)
    const times = { windup: 0.1, active: 0.1, recovery: 0.3 };
    const drive = { motion, ...times, elapsed: 0, id: 7, early: true, turns: 0 };
    draw(long, drive);
    draw(long, drive);
    me.character!.hitStop(100);
    draw(next, { ...drive, early: false, elapsed: next }, 'LIGHT_ATTACK');
    const at = [nowhere(me.root), nowhere(foe.root)];
    for (let i = 0; i < 10; i++)
      draw(1 / 30, { ...drive, early: false, elapsed: next + i / 30 }, 'LIGHT_ATTACK');
    return [...at, nowhere(me.root), nowhere(foe.root)].join('');
  }

  it.each([0.25, 0.2, 0.15, 0.1, 0.05, 1 / 30, 1 / 60])(
    'a blow lands in a picture that stands still, after one of %d s',
    async (long) => {
      for (const next of [0.25, 0.1, 1 / 30, 1 / 60])
        expect(await stoppedAsItLands(long, next)).toBe('');
    },
  );

  it('one who is nowhere takes nobody along', () => {
    const body = (z: number): Trunk & { root: Object3D } => {
      const [root, hips, back, head] = [0, 1, 2, 3].map(() => new Object3D());
      root!.add(hips!);
      hips!.add(back!);
      back!.add(head!);
      root!.position.z = z;
      hips!.position.y = 0.9;
      back!.position.y = 0.1;
      head!.position.set(0, 0.5, 0.2);
      root!.updateMatrixWorld(true);
      return { root: root!, hips: hips!, head: head! } as unknown as Trunk & { root: Object3D };
    };
    const own = body(0);
    const lost = body(0.5);
    lost.hips.position.x = Number.NaN;
    lost.root.updateMatrixWorld(true);
    const stands = new StandsOff(own);
    for (let i = 0; i < 3; i++) stands.update(0.25, true, [{ trunk: lost }]);
    const model = new Object3D();
    const holds = new Object3D();
    holds.add(model);
    const falls = new FallsClear(own);
    for (let i = 0; i < 3; i++) falls.update(0.25, true, model, [{ trunk: lost }]);
    expect(nowhere(own.root)).toBe('');
    expect(nowhere(holds)).toBe('');
  });
});
