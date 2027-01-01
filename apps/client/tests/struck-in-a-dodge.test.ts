import { BODY_FRAMES } from '@fch/protocol';
import { DEFAULT_COMBAT, dodgeTravelled } from '@fch/sim';
import { Group, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { DODGE_TRAVEL } from '../src/characters/dodge-travel';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { fightStage } from './fixtures/fight-stage';
import { atPause } from './fixtures/paced';
import { loadRealRig } from './fixtures/real-rig';

/*
 * A heavy blow that lands as a dodge sets off (#393). The dodge went on being drawn under the stagger,
 * and the front foot stepped further out: the feet slid into a split of 1.3 m with the hips at the
 * knees, one of them 0.28 m in a 30th of a second. Here the dodge is pressed at every picture of
 * half a second around the blow, whatever the enemies' pause is tuned to.
 */
const FPS = 30;
const FOES = [
  { ahead: 2, right: 0 },
  { ahead: 2.4, right: 1.6 },
];
const TAPS = [0.8, 1.2, 1.6];
/**
 * What the enemies wait between two attacks (ms): as made, and what builds have been tuned to. With
 * the Hollowed's run-up (#310) a blow meets the dodge at one picture in each (76, or 64), where it
 * met three in a row at 71 to 73: 500 keeps more than three such cases to look at.
 */
const PAUSES = [undefined, 200, 500, 900];
/** The dodge itself opens the feet to 0.75 (m). */
const APART = 0.95;
/** Standing hips are at 0.8, and a dodge takes them half of the way down (m). */
const HIPS = 0.42;
/** A step in a 30th of a second, under a body no longer thrown along (m). */
const STEP = 0.2;
const REELS = 0.6 * FPS;

describe('struck as a dodge sets off', () => {
  beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

  // (Few fights to a case: each is played whole.)
  for (const pause of PAUSES)
    for (let from = 58; from < 78; from += 4)
      it(`pause ${pause ?? 'as made'}, from picture ${from} on: the feet stay under the body`, async () => {
        for (let dodge = from; dodge < from + 4; dodge++) runs.push(await run(dodge, pause));
      });

  it('has seen such blows', () => {
    expect(runs.reduce((a, b) => a + b, 0)).toBeGreaterThan(3);
  });
});

const runs: number[] = [];

/** 1 if a blow broke the dodge off in its first fifth of a second. */
async function run(dodge: number, pause: number | undefined): Promise<number> {
  const stage = await fightStage({
    foe: 'enemy.hollowed',
    foes: FOES,
    fps: FPS,
    simContent: atPause(pause),
  });
  const taps = TAPS.map((t) => Math.round(t * FPS));
  const was = [new Vector3(), new Vector3()];
  const root = new Vector3();
  let staggers = -1;
  let last = 'NONE';
  for (let f = -FPS; f < dodge + 40; f++) {
    if (f === -FPS) stage.input.touchAction('jump', true);
    if (f === -FPS + 2) stage.input.touchAction('jump', false);
    if (taps.includes(f)) stage.input.touchAction('attackLight', true);
    if (taps.includes(f - 2)) stage.input.touchAction('attackLight', false);
    if (f === dodge) stage.input.touchAction('dodge', true);
    if (f === dodge + 2) stage.input.touchAction('dodge', false);
    stage.step();
    const s = stage.seen().find((x) => x.id === stage.me)!;
    if (last === 'DODGE' && s.action === 'STAGGER' && f < dodge + 8) {
      staggers = f;
    }
    last = s.action;
    const { body, swing } = s.view.character!;
    const at = (n: string) => body.getObjectByName(n)!.getWorldPosition(new Vector3());
    const feet = [at('FootL'), at('FootR')];
    const thrown = s.view.root.position.distanceTo(root) > 1.2 / FPS;
    if (staggers >= 0 && f > staggers && f < staggers + REELS && !swing) {
      const what = `pause ${pause ?? 'as made'}, dodge at ${dodge}, picture ${f}`;
      const [l, r] = feet as [Vector3, Vector3];
      expect.soft(Math.hypot(l.x - r.x, l.z - r.z), `${what}: apart`).toBeLessThan(APART);
      expect.soft(at('Hips').y, `${what}: hips`).toBeGreaterThan(HIPS);
      if (!thrown)
        for (const i of [0, 1])
          expect.soft(feet[i]!.distanceTo(was[i]!), `${what}: foot ${i}`).toBeLessThan(STEP);
    }
    feet.forEach((p, i) => was[i]!.copy(p));
    root.copy(s.view.root.position);
  }
  stage.dispose();
  return staggers >= 0 ? 1 : 0;
}

/*
 * The same at every moment of a dodge, on the body alone. The rules let nothing touch it from 0.05 to
 * 0.3 s, but a blow may come right after that, with the body low and its feet coming down: letting go of
 * the dodge at once must not make a jump of its own.
 */
describe.each(BODY_FRAMES)('a %s body struck out of a dodge', (frame) => {
  const WAYS = [
    ['back', Math.PI],
    ['left', Math.PI / 2],
    ['right', -Math.PI / 2],
    ['ahead', 0],
  ] as const;
  const { dodgeMs, dodgeSpeed } = DEFAULT_COMBAT;
  const seconds = dodgeMs / 1000;
  /** As far as a heavy blow sends it (m), and how soon it comes to rest (1/e, s). */
  const SENT = 0.4;
  const RESTS = 0.08;

  it.each(WAYS)('%s: no part of it jumps, whenever the blow comes', async (_, heading) => {
    const rig = await loadRealRig(frame);
    const way = new Vector3(-Math.sin(heading), 0, -Math.cos(heading));
    for (let hit = 1; hit <= 15; hit++)
      for (const push of [new Vector3(0, 0, 1), new Vector3(0.8, 0, 0.6)]) {
        const view = new CharacterView(
          PLAYER_RIGS[frame],
          rig.source,
          rig.clips,
          undefined,
          rig.combatClips,
          rig.swings,
        );
        view.dodgeTravel = DODGE_TRAVEL;
        const holder = new Group();
        holder.add(view.root);
        const at = (n: string) =>
          view.body.getObjectByName(n)!.getWorldPosition(new Vector3()).sub(holder.position);
        const pose = () => ['FootL', 'FootR', 'Hips', 'Head'].map(at);
        for (let i = 0; i < 20; i++) view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / FPS);
        let was: Vector3[] = [];
        for (let i = 1; i < hit + 24; i++) {
          const reels = i >= hit;
          const dodged = Math.min(i, hit - 1) / FPS;
          const since = (i - hit + 1) / FPS;
          holder.position.copy(way).multiplyScalar(dodgeSpeed * seconds * dodgeTravelled(dodged));
          if (reels) holder.position.addScaledVector(push, SENT * (1 - Math.exp(-since / RESTS)));
          if (i === hit) {
            view.struck(push.x, push.z, 1);
            view.stumble();
          }
          const on = !reels && i / FPS <= seconds + 1e-6;
          const action = reels ? (since < 0.3 ? 'STAGGER' : 'NONE') : on ? 'DODGE' : 'NONE';
          const speed = on ? dodgeSpeed : reels ? (SENT / RESTS) * Math.exp(-since / RESTS) : 0;
          view.update(
            { mode: speed > 0.1 ? 'WALK' : 'IDLE', speed, vy: 0, heading, action },
            1 / FPS,
          );
          holder.updateMatrixWorld(true);
          const now = pose();
          if (reels && i > hit) {
            const what = `struck at ${(hit / FPS).toFixed(2)} s, picture ${i}`;
            // (Under the body or over the ground, whichever is less: it is being carried along.)
            const ground = holder.position.clone().sub(before);
            const by = now.map((p, k) =>
              Math.min(p.distanceTo(was[k]!), p.clone().add(ground).distanceTo(was[k]!)),
            );
            const [l, r, hips] = now as [Vector3, Vector3, Vector3];
            const most = ground.length() > 1.2 / FPS ? THROWN : BODY;
            expect.soft(Math.max(by[0]!, by[1]!), `${what}: a foot`).toBeLessThan(most.foot);
            expect.soft(by[2], `${what}: hips`).toBeLessThan(BODY.hips);
            expect.soft(by[3], `${what}: head`).toBeLessThan(most.head);
            expect.soft(Math.hypot(l.x - r.x, l.z - r.z), `${what}: apart`).toBeLessThan(APART);
            expect.soft(hips.y, `${what}: hips' height`).toBeGreaterThan(HIPS);
          }
          was = now;
          before.copy(holder.position);
        }
        view.dispose();
      }
  });
});
const before = new Vector3();
/** In a 30th of a second (m): what `fight-pose-jumps` lets a struck body move, and one still thrown along. */
const BODY = { foot: 0.2, hips: 0.135, head: 0.21 };
const THROWN = { foot: 0.3, head: 0.24 };
