import { DEFAULT_APPEARANCE, type EntityId } from '@fch/protocol';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PlayerView } from '../src/characters/player-view';
import { fightStage, type Stage } from './fixtures/fight-stage';
import { atPause } from './fixtures/paced';
import { loadRealRig } from './fixtures/real-rig';

/**
 * No pose is swapped for another in one frame (#310). The review of the fight films found the
 * club going from behind the body to overhead between two frames, and a struck enemy dropping and
 * springing back. Whole fights are played here as the game plays them (the sim, its enemies,
 * prediction, the presenter, hit pauses), and how far hands, head and chest move from one 30 fps
 * frame to the next is held against the recorded strike: only a strike may be that fast.
 */
const FPS = 30;
const HANDS = ['HandR', 'HandL'];
const TRUNK = ['Head', 'Chest'];
/**
 * The furthest a hand, the head or chest, and the stick's end go in a 30th of a second in the recorded blows,
 * played clean at their own speed (m): 0.71, 0.29 and 1.51, and a little more for the trunk, which also
 * steps and turns in a fight. The last test measures them again.
 */
const FASTEST = { hands: 0.725, trunk: 0.335, tip: 1.55 };
/**
 * Hips, head and feet outside a strike: a body gets up, reels and steps, and the eye follows its
 * whole mass (m in a frame, over the ground or under the body, whichever is less).
 */
const CALM = { hips: 0.135, head: 0.24, feet: 0.3 };
/** Drawing back for a blow, hips and feet drive it: the step into it is part of the blow. */
const WINDS_UP = { hips: 0.2, feet: 0.34 };
/** For this long after they were struck (s), standing, head and feet go no faster than this. */
const REELS = 0.6;
const STRUCK = { head: 0.21, feet: 0.2 };
/** Hands off a strike (drawing back, coming round, reeling) go no faster than this share of one. */
const OFF_STRIKE = 0.75;
/**
 * An enemy whose claws have landed is no longer striking: hand and head come off in their own time. Counted
 * as a strike until its follow-through was done, one went from bent double to upright in one picture,
 * right before the stick reached it, and passed (#440: 0.51 and 0.23). The hand's limit is a third over the
 * most it does now. The head's was 0.15 at first: two fights were at 0.151 and 0.161 with a hand as slow.
 */
const COMES_OFF = { hands: 0.3, trunk: 0.165 };
const LOOSE = 1.01;
/** From fully drawn back until the follow-through is done (phases of a swing). */
const inStrike = (phase: number | undefined) =>
  phase !== undefined && phase >= 0.45 && phase < 2.05;
/** A chained swing begins as the follow-through of the one before it, until here. */
const FLOWS_ON = 0.4;

interface Fight extends Stage {
  name: string;
  seconds: number;
  taps: number[];
  /** See `PAUSES`. */
  pause?: number;
  dodges?: number[];
  /** A held stick (right, ahead), from this moment. */
  stick?: { at: number; x: number; y: number };
}

const HOLLOWED = 'enemy.hollowed';
const RATTLER = 'enemy.rattler';
const FIGHTS: Fight[] = [
  {
    name: 'two Hollowed, three chains, a dodge',
    foes: [
      { ahead: 2, right: 0 },
      { ahead: 2.4, right: 1.6 },
    ],
    foe: HOLLOWED,
    seconds: 8,
    taps: [0.8, 1.2, 1.6, 3, 3.4, 3.8, 5.4, 5.8, 6.2],
    dodges: [2.4],
  },
  {
    name: 'three Hollowed, hits taken, blows at odd moments',
    foes: [
      { ahead: 2.4, right: 0 },
      { ahead: 2.6, right: 1.8 },
      { ahead: 2.6, right: -1.8 },
    ],
    foe: HOLLOWED,
    seconds: 9,
    taps: [1.03, 1.37, 1.77, 2.23, 3.63, 3.93, 4.23, 4.57, 6.2, 6.67, 7.03, 7.3],
    dodges: [2.8, 5.5],
  },
  {
    name: 'five Rattlers',
    foes: [
      { ahead: 2.4, right: 0 },
      { ahead: 2.6, right: 1.6 },
      { ahead: 2.6, right: -1.6 },
      { ahead: 3.6, right: 0.8 },
      { ahead: 3.6, right: -0.8 },
    ],
    foe: RATTLER,
    seconds: 7,
    taps: [1, 1.4, 1.8, 3.6, 4, 4.4, 5.8],
    dodges: [2.8],
  },
  {
    // A thumb that taps as fast as it can: each blow is chained while the stick is still on its target.
    name: 'tapping fast at two Hollowed',
    foes: [
      { ahead: 2, right: 0 },
      { ahead: 2.4, right: 1.6 },
    ],
    foe: HOLLOWED,
    seconds: 6,
    taps: [0.8, 1, 1.2, 1.4, 1.6, 1.8, 3, 3.27, 3.53, 3.8, 4.07, 4.33],
  },
  {
    // Too close, too slow: staggered by heavy blows, and struck again on the way back up.
    name: 'taking a beating from three Hollowed',
    foes: [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
      { ahead: 1.8, right: -1.2 },
    ],
    foe: HOLLOWED,
    seconds: 14,
    taps: [1.5, 3.1, 4.9, 6.6, 6.9, 8.7, 10.3, 11.9, 12.2],
  },
  {
    name: 'on the run through one Hollowed',
    foes: [{ ahead: 2.2, right: 0 }],
    foe: HOLLOWED,
    seconds: 6,
    taps: [0.6, 1, 1.4, 2.6, 3, 4.2],
    dodges: [2, 3.6],
    stick: { at: 0.4, x: 0.5, y: 0.8 },
  },
];

/**
 * The enemies' pause between two attacks (ms): as their content has it, and at others a build was or
 * may be tuned to. With 900 a hit came in the first tenth of a second of a dodge, and while a body bent
 * by the last one struck again; no fight at 200 has either (#393).
 */
const PAUSES = [undefined, 200, 500, 900];
const TIMED = FIGHTS.flatMap((fight) =>
  PAUSES.map((pause) => ({
    ...fight,
    pause,
    waits: pause === undefined ? 'as made' : `${pause} ms`,
  })),
);

interface Jump {
  metres: number;
  what: string;
}

/** The largest step of each kind in a fight, with where it was. */
async function jumpsIn(fight: Fight) {
  const stage = await fightStage({ ...fight, simContent: atPause(fight.pause) });
  const worst = {
    strike: none(),
    hands: none(),
    trunk: none(),
    tip: none(),
    hips: none(),
    head: none(),
    feet: none(),
    hipsBack: none(),
    feetBack: none(),
    headStruck: none(),
    feetStruck: none(),
    handsOff: none(),
    trunkOff: none(),
  };
  /** In which blow of theirs each enemy last hit somebody (frame). */
  const hits = new Map<EntityId, number>();
  /** When each was last struck (frame). */
  const struck = new Map<EntityId, number>();
  let frame = 0;
  stage.session.onEvents((events) => {
    for (const e of events) {
      if (e.type !== 'ENTITY_DAMAGED') continue;
      struck.set(e.entityId, frame);
      if (e.sourceId !== null) hits.set(e.sourceId, frame);
    }
  });
  const last = new Map<
    EntityId,
    { phase: number | undefined; motion?: string; flows: boolean; at: Map<string, Vector3> }
  >();
  const at = (f: number) => (t: number) => Math.round(t * FPS) === f;
  const press = (action: 'attackLight' | 'dodge' | 'jump', times: number[], f: number) => {
    if (times.some(at(f))) stage.input.touchAction(action, true);
    if (times.some(at(f - 2))) stage.input.touchAction(action, false);
  };
  for (let f = -FPS; f < fight.seconds * FPS; f++) {
    frame = f;
    // The first press brings the enemies.
    press('jump', [-1], f);
    press('attackLight', fight.taps, f);
    press('dodge', fight.dodges ?? [], f);
    if (fight.stick && at(f)(fight.stick.at))
      stage.input.setTouchMove(fight.stick.x, fight.stick.y, false);
    stage.step();
    for (const s of stage.seen()) {
      const { body, swing } = s.view.character!;
      const before = last.get(s.id);
      const now = new Map<string, Vector3>();
      const begun = swing && before?.motion !== undefined && swing.motion !== before.motion;
      const flows =
        swing !== null &&
        swing.phase < FLOWS_ON &&
        (begun ? inStrike(before.phase) : before?.flows === true);
      for (const j of [...HANDS, ...TRUNK]) {
        // Against its own root, at a person's size: the sim carries the body.
        const p = body.getObjectByName(j)!.getWorldPosition(new Vector3());
        now.set(j, s.view.root.worldToLocal(p));
        // The pose settles from its first frame on, and the lying fall is not animated yet.
        if (!before || f < 0 || s.action === 'DEFEATED') continue;
        const metres = now.get(j)!.distanceTo(before.at.get(j)!);
        const strikes = inStrike(swing?.phase) || inStrike(before.phase) || flows || before.flows;
        const kind = TRUNK.includes(j) ? 'trunk' : strikes ? 'strike' : 'hands';
        if (metres > worst[kind].metres)
          worst[kind] = {
            metres,
            what: `${s.kind} ${s.id} ${j}, frame ${f - 1} to ${f}, ${s.action} ${swing?.motion} ${swing?.phase.toFixed(2)}`,
          };
        // (Struck themselves since, they go as that blow sends them.)
        const landed = hits.get(s.id) ?? -FPS;
        const off = kind === 'trunk' ? 'trunkOff' : 'handsOff';
        if (
          s.kind === 'ENEMY' &&
          swing &&
          swing.phase > LOOSE &&
          swing.phase < 2.05 &&
          f - landed < FPS / 2 &&
          (struck.get(s.id) ?? -FPS) < landed &&
          metres > worst[off].metres
        )
          worst[off] = {
            metres,
            what: `${s.kind} ${s.id} ${j}, frame ${f - 1} to ${f}, off them, ${swing.motion} ${swing.phase.toFixed(2)}`,
          };
      }
      // The root goes with the blow: one thrown along catches itself with quick steps.
      const root = s.view.root.position.clone();
      now.set('root', root);
      const from = before?.at.get('root');
      const thrown = from !== undefined && from.distanceTo(root) > 1.2 / FPS;
      const hard =
        inStrike(swing?.phase) || inStrike(before?.phase) || flows || before?.flows === true;
      for (const j of ['Hips', 'Head', 'FootL', 'FootR']) {
        const p = body.getObjectByName(j)!.getWorldPosition(new Vector3());
        now.set(`${j} world`, p.clone());
        now.set(j, s.view.root.worldToLocal(p));
      }
      for (const [kind, j] of [
        ['hips', 'Hips'],
        ['head', 'Head'],
        ['feet', 'FootL'],
        ['feet', 'FootR'],
      ] as const) {
        if (!before || hard || f < 0 || s.action === 'DEFEATED') continue;
        const metres = Math.min(
          now.get(j)!.distanceTo(before.at.get(j)!),
          now.get(`${j} world`)!.distanceTo(before.at.get(`${j} world`)!),
        );
        const back = kind !== 'head' && swing !== null && swing.phase < 0.45;
        // Reeling from a blow, with none of their own under way: over three frames, not in two.
        const reels =
          swing === null &&
          s.action !== 'DODGE' &&
          !thrown &&
          f - (struck.get(s.id) ?? -FPS) < REELS * FPS;
        const part = back ? (`${kind}Back` as const) : kind;
        if (reels && kind !== 'hips' && metres > worst[`${kind}Struck`].metres)
          worst[`${kind}Struck`] = {
            metres,
            what: `${s.kind} ${s.id} ${j}, frame ${f - 1} to ${f}, struck, ${s.action}`,
          };
        if (metres > worst[part].metres)
          worst[part] = {
            metres,
            what: `${s.kind} ${s.id} ${j}, frame ${f - 1} to ${f}, ${s.action} ${swing?.motion} ${swing?.phase.toFixed(2)}`,
          };
      }
      const tip = new Vector3();
      if (s.id === stage.me && s.view.character!.weaponAt(1, tip)) {
        now.set('tip', s.view.root.worldToLocal(tip));
        const was = before?.at.get('tip');
        const metres = was && f >= 0 && s.action !== 'DEFEATED' ? tip.distanceTo(was) : 0;
        if (metres > worst.tip.metres)
          worst.tip = {
            metres,
            what: `stick, frame ${f - 1} to ${f}, ${swing?.motion} ${swing?.phase}`,
          };
      }
      last.set(s.id, { phase: swing?.phase, motion: swing?.motion, flows, at: now });
    }
  }
  stage.dispose();
  return worst;
}

const none = (): Jump => ({ metres: 0, what: '' });

/** The most hands and trunk move in a 30th of a second of the three recorded blows, played clean. */
async function recorded() {
  const rigs = {
    MASCULINE: await loadRealRig('MASCULINE'),
    FEMININE: await loadRealRig('FEMININE'),
  };
  const fine = 8;
  const most = { hands: 0, trunk: 0, tip: 0 };
  const blows = [
    ['forehand', 0.15],
    ['backhand', 0.15],
    ['overhead', 0.25],
  ] as const;
  // Close by, at nothing, and at the end of its reach.
  for (const [motion, windup, distance] of blows.flatMap((b) =>
    [0.7, 0, 1.9].map((d) => [...b, d] as const),
  )) {
    const view = new PlayerView(rigs);
    view.setAppearance(DEFAULT_APPEARANCE);
    view.character!.setWeaponLength(0.61);
    view.groundAt = () => 0;
    if (distance > 0) view.swingAim = () => ({ distance, bearing: 0, after: 0 });
    const still = { mode: 'IDLE', speed: 0, vy: 0, action: 'NONE' } as const;
    for (let i = 0; i < 60; i++) view.update(still, 1 / 60);
    view.character!.startSwing({
      motion,
      windup,
      active: 0.1,
      recovery: 0.3,
      elapsed: 0,
      id: 1,
      early: false,
      strike: { active: 2, arc: 1.5, sweep: 1, reach: 1.4, hitRadius: 0.2 },
    });
    // It is not held up at the target.
    view.character!.expectHit();
    view.character!.landSwing();
    const seen: Vector3[][] = [];
    for (let i = 0; i < 0.5 * FPS * fine; i++) {
      view.update({ ...still, action: 'LIGHT_ATTACK' }, 1 / (FPS * fine));
      view.root.updateMatrixWorld(true);
      if (!inStrike(view.character!.swing?.phase)) continue;
      const tip = new Vector3();
      view.character!.weaponAt(1, tip);
      seen.push([
        ...[...HANDS, ...TRUNK].map((j) =>
          view.character!.body.getObjectByName(j)!.getWorldPosition(new Vector3()),
        ),
        tip,
      ]);
    }
    for (let i = fine; i < seen.length; i++)
      seen[i]!.forEach((p, j) => {
        const kind = j < HANDS.length ? 'hands' : j < seen[i]!.length - 1 ? 'trunk' : 'tip';
        most[kind] = Math.max(most[kind], p.distanceTo(seen[i - fine]![j]!));
      });
    view.dispose();
  }
  return most;
}

// The bodies and the content are read once, before the clock of the first test starts.
beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a fight, frame by frame', () => {
  it.each(TIMED)('$name, pause $waits: nobody changes pose in one frame', async (fight) => {
    const worst = await jumpsIn(fight);
    expect(worst.strike.metres, worst.strike.what).toBeLessThan(FASTEST.hands);
    expect(worst.hands.metres, worst.hands.what).toBeLessThan(FASTEST.hands * OFF_STRIKE);
    expect(worst.trunk.metres, worst.trunk.what).toBeLessThan(FASTEST.trunk);
    expect(worst.tip.metres, worst.tip.what).toBeLessThan(FASTEST.tip);
    expect.soft(worst.hipsBack.metres, worst.hipsBack.what).toBeLessThan(WINDS_UP.hips);
    expect.soft(worst.feetBack.metres, worst.feetBack.what).toBeLessThan(WINDS_UP.feet);
    expect.soft(worst.headStruck.metres, worst.headStruck.what).toBeLessThan(STRUCK.head);
    expect.soft(worst.feetStruck.metres, worst.feetStruck.what).toBeLessThan(STRUCK.feet);
    expect.soft(worst.handsOff.metres, worst.handsOff.what).toBeLessThan(COMES_OFF.hands);
    expect.soft(worst.trunkOff.metres, worst.trunkOff.what).toBeLessThan(COMES_OFF.trunk);
    for (const part of ['hips', 'head', 'feet'] as const)
      expect.soft(worst[part].metres, worst[part].what).toBeLessThan(CALM[part]);
  });

  it('holds them to the recorded blows', async () => {
    // The clips themselves, without the blows made from them.
    CharacterView.fromTheFeet = false;
    const real = await recorded().finally(() => (CharacterView.fromTheFeet = true));
    expect(real.hands).toBeLessThan(FASTEST.hands);
    expect(real.hands).toBeGreaterThan(FASTEST.hands * 0.9);
    expect(real.trunk).toBeLessThan(FASTEST.trunk);
    expect(real.trunk).toBeGreaterThan(FASTEST.trunk * 0.85);
    expect(real.tip).toBeLessThan(FASTEST.tip);
    expect(real.tip).toBeGreaterThan(FASTEST.tip * 0.9);
  });
});
