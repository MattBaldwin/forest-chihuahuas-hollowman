import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { stickToBones } from '../src/characters/stick-reach';
import { fightStage } from './fixtures/fight-stage';
import { atPause } from './fixtures/paced';
import { fromSkin } from './fixtures/skin-depth';

/*
 * The flash of a hit in the frame as it is drawn (#372). In a reviewed film it stood a head and a half
 * beside the man, over grass, two frames after the stick had been on his face.
 */
const FPS = 30;
/** The flash is no further from the skin of the one hit than this (m). */
const OFF_SKIN = 0.05;
/** It comes no more than this many frames after the stick is first on them. */
const LATE = 3;
/** The stick is on them when it is this near the line from hips to head (m). */
const TOUCHES = 0.16;
/**
 * As it flashes the stick has come this near to them (m), in all but one hit in ten: whoever is only
 * brushed by the end of the sim's sweep, or steps away in it, bleeds a little further off.
 */
const NEAR = 0.35;
const BRUSHED = 0.1;
/**
 * ... and never so far off as this (m). It was 0.96 to 1.03: struck itself, or tapped on, the drawing
 * gave up the blow with the stick on its way round to the second one it had hit.
 */
const FAR = 0.55;
/** What the enemies wait between two attacks (ms): as made, and what builds have been tuned to. */
const PAUSES = [undefined, 200, 500, 900];

const FIGHTS = [
  {
    name: 'two at once, chains of three',
    seconds: 7,
    foes: [
      { ahead: 2, right: 0 },
      { ahead: 2.4, right: 1.6 },
    ],
    taps: [0.8, 1.2, 1.6, 3, 3.4, 3.8, 5.4, 5.8, 6.2],
    dodge: 2.4,
  },
  {
    name: 'three all round, tapping fast',
    seconds: 8,
    foes: [
      { ahead: 2.4, right: 0 },
      { ahead: 2.6, right: 1.8 },
      { ahead: 2.6, right: -1.8 },
    ],
    taps: [1.02, 1.36, 1.76, 2.22, 3.62, 3.92, 4.22, 4.56, 6.19, 6.66, 7.02, 7.29],
    dodge: 2.8,
  },
];

interface Hit {
  readonly on: number;
  touched: number | null;
  shown: number | null;
  skin: number;
  stick: number;
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('the flash of a hit', () => {
  it.each(
    PAUSES.flatMap((pause) => FIGHTS.map((f) => ({ ...f, pause, paced: pause ?? 'as made' }))),
  )('is on the skin as the stick gets there: $name, pause $paced', async (fight) => {
    const stage = await fightStage({
      foe: 'enemy.hollowed',
      foes: fight.foes,
      fps: FPS,
      simContent: atPause(fight.pause),
    });
    const presenter = stage.presenter as unknown as {
      damaged(e: object): void;
      flashAt(at: Vector3, ...rest: unknown[]): void;
    };
    const hits = new Map<object, Hit>();
    stage.session.onEvents((events) => {
      for (const e of events)
        if (e.type === 'ENTITY_DAMAGED' && e.sourceId === stage.me && !hits.has(e))
          hits.set(e, { on: e.entityId, touched: null, shown: null, skin: 0, stick: 0 });
    });
    const { damaged, flashAt } = presenter;
    let showing: Hit | undefined;
    let puff: Vector3 | null = null;
    let shown: { hit: Hit; at: Vector3 }[] = [];
    presenter.damaged = (e) => {
      showing = hits.get(e);
      puff = null;
      damaged.call(presenter, e);
      if (showing && puff) shown.push({ hit: showing, at: puff });
      showing = undefined;
    };
    presenter.flashAt = (at, ...rest) => {
      flashAt.call(presenter, at, ...rest);
      puff = at.clone();
    };
    const last = [new Vector3(), new Vector3()] as const;
    const now = [new Vector3(), new Vector3()] as const;
    const [a, b, on, body] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    for (let f = -FPS; f < fight.seconds * FPS; f++) {
      const press = (action: 'jump' | 'attackLight' | 'dodge', times: readonly number[]) => {
        if (times.some((t) => Math.round(t * FPS) === f)) stage.input.touchAction(action, true);
        if (times.some((t) => Math.round(t * FPS) === f - 2))
          stage.input.touchAction(action, false);
      };
      press('jump', [-1]);
      press('attackLight', fight.taps);
      press('dodge', [fight.dodge]);
      shown = [];
      stage.step();
      const seen = stage.seen();
      const { character } = seen.find((s) => s.id === stage.me)!.view;
      character!.weaponAt(0, now[0]);
      character!.weaponAt(1, now[1]);
      for (const hit of hits.values()) {
        const flash = shown.find((s) => s.hit === hit);
        if (hit.shown !== null) continue;
        const them = seen.find((s) => (s.id as number) === hit.on)!.view.character!;
        let gap = Infinity;
        for (let u = 0.25; u <= 1; u += 0.25) {
          a.lerpVectors(last[0], now[0], u);
          b.lerpVectors(last[1], now[1], u);
          gap = Math.min(gap, stickToBones(them.trunk!, a, b, on, body));
        }
        if (gap < TOUCHES) hit.touched ??= f;
        if (!flash) continue;
        hit.shown = f;
        hit.stick = gap;
        hit.skin = fromSkin(flash.at, them.body);
      }
      last[0].copy(now[0]);
      last[1].copy(now[1]);
    }
    stage.dispose();
    const all = [...hits.values()].filter((h) => h.shown !== null);
    expect(all.length).toBeGreaterThan(7);
    let off = 0;
    for (const h of all) {
      const what = `frame ${h.shown}, on ${h.on}`;
      expect.soft(h.skin, `${what}: metres from the skin`).toBeLessThan(OFF_SKIN + 0.01);
      if (h.touched !== null)
        expect.soft(h.shown! - h.touched, `${what}: frames late`).toBeLessThanOrEqual(LATE);
      expect.soft(h.stick, `${what}: metres from the stick`).toBeLessThan(FAR);
      if (h.stick > NEAR) off++;
    }
    expect(off, 'hits with the stick elsewhere').toBeLessThanOrEqual(
      Math.ceil(all.length * BRUSHED),
    );
  });
});
