import { type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * What gives a blow its weight (#310). The first blows from the feet kept every limit on speed and
 * lost a blind review for it: the body hardly loaded any more, and no number said so. These are
 * floors: the depth of the load as the recorded blows have it, and the hips going before the chest.
 */
const FPS = 60;
const DEGREES = 180 / Math.PI;
/** Tap to contact is 200 ms; the load lies this far back from the contact (s). */
const LOADS = 0.3;

/**
 * The recorded blows, measured as these are here: how far the hips sink (m) and how far the chest
 * turns from the load to the contact (degrees). A blow keeps at least nine tenths of it. (The
 * recorded backhand turns by 157, most of it a spin over glued feet: a quarter turn is asked of it.)
 */
const RECORDED = {
  forehand: { sinks: 0.098, turns: 90.7 },
  backhand: { sinks: 0.164, turns: 100 },
  overhead: { sinks: 0.182, turns: 81.9 },
};
const OF_IT = 0.9;
/** The backhand sinks less by so much (m): from behind, the front thigh of a deeper one hid the belt. */
const HIGHER = { forehand: 0, backhand: 0.07, overhead: 0 };
/** The hips are half way there this much before the chest is (s): as good as together, before. */
const LEADS = 0.03;

type Blow = keyof typeof RECORDED;
interface Picture {
  blow: Blow | null;
  phase: number;
  hips: number;
  chest: number;
  height: number;
}

let pictures: Picture[] = [];

beforeAll(async () => {
  const stage = await fightStage({ foes: [{ ahead: 1.6, right: 0 }], fps: FPS });
  const taps = [0.8, 1.2, 1.6].map((t) => Math.round(t * FPS));
  const from = new Vector3();
  const to = new Vector3();
  pictures = [];
  for (let f = 0; f < 2.6 * FPS; f++) {
    if (taps.includes(f)) stage.input.touchAction('attackLight', true);
    if (taps.includes(f - 4)) stage.input.touchAction('attackLight', false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    const bone = (n: string): Object3D => character!.body.getObjectByName(n)!;
    /** Which way the line from one side to the other is turned, against the body's heading. */
    const line = (left: string, right: string) => {
      root.worldToLocal(bone(left).getWorldPosition(from));
      root.worldToLocal(bone(right).getWorldPosition(to));
      return Math.atan2(-(to.z - from.z), to.x - from.x) * DEGREES;
    };
    const swing = character!.swing;
    pictures.push({
      blow: (swing?.motion as Blow | undefined) ?? null,
      phase: swing?.phase ?? 9,
      hips: line('UpperLegL', 'UpperLegR'),
      chest: line('UpperArmL', 'UpperArmR'),
      height: bone('Hips').getWorldPosition(from).y - root.position.y,
    });
  }
  stage.dispose();
});

/** The pictures of `blow` from its load up to and with its contact. */
function strike(blow: Blow): Picture[] {
  const contact = pictures.findIndex((p) => p.blow === blow && p.phase >= 1);
  expect(contact).toBeGreaterThan(0);
  const all = pictures.slice(Math.max(0, contact - LOADS * FPS), contact + 1);
  const begins = all.findIndex((p) => p.blow === blow);
  return all.slice(begins);
}

/** Where in `values` (as a picture, with its fraction) the way from furthest back to the end is half done. */
function halfWay(values: number[]): { at: number; turns: number } {
  const end = values.at(-1)!;
  let load = 0;
  values.forEach((v, i) => {
    if (Math.abs(v - end) > Math.abs(values[load]! - end)) load = i;
  });
  const done = (v: number) => (v - values[load]!) / (end - values[load]!);
  for (let i = load + 1; i < values.length; i++) {
    const now = done(values[i]!);
    if (now < 0.5) continue;
    const before = done(values[i - 1]!);
    return { at: i - (now - 0.5) / (now - before), turns: Math.abs(end - values[load]!) };
  }
  return { at: values.length - 1, turns: 0 };
}

describe.each(['forehand', 'backhand', 'overhead'] as const)('the weight of a %s', (blow) => {
  it('sinks into its load', () => {
    const stands = pictures[Math.round(0.7 * FPS)]!.height;
    const low = Math.min(...strike(blow).map((p) => p.height));
    expect(stands - low).toBeGreaterThan(RECORDED[blow].sinks * OF_IT - HIGHER[blow]);
  });

  it('turns the chest away and through', () => {
    expect(halfWay(strike(blow).map((p) => p.chest)).turns).toBeGreaterThan(
      RECORDED[blow].turns * OF_IT,
    );
  });

  it('goes from the hips', () => {
    const hips = halfWay(strike(blow).map((p) => p.hips));
    const chest = halfWay(strike(blow).map((p) => p.chest));
    expect((chest.at - hips.at) / FPS).toBeGreaterThan(LEADS);
  });
});
