/** How the trial's player jumps and lands (#326). */
import { readFileSync } from 'node:fs';
import { MathUtils, Object3D, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { readBody } from '../src/scenes/look-trial/body';
import type { Carriage } from '../src/scenes/look-trial/carriage';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

const CASES = [60, 30, 20, 10].flatMap((rate) =>
  [0, 3.6].flatMap((speed) => [0, 0.5].map((crate) => ({ rate, speed, crate }))),
);
let rig: LoadedRig;
let now = 1000;

/** What one sees of it in a picture (m, degrees). */
interface Seen {
  /** Seconds since it took off; and since it landed (less than 0: not yet). */
  t: number;
  landed: number;
  /** Each hand's height over its elbow's place in a hanging arm, and how far it is from the middle. */
  hands: { over: number; wide: number }[];
  /** Each knee: 0 is straight. */
  knees: number[];
  /** The hips over the character's own place, and each ankle over what it stands on. */
  hips: number;
  ankles: number[];
}

function jump(rate: number, speed: number, crate: number, lamp?: 'lit' | 'off'): Seen[] {
  const dt = 1 / rate;
  const view = new CharacterView(
    PLAYER_RIGS.FEMININE,
    rig.source,
    rig.clips,
    undefined,
    rig.combatClips,
  );
  let floor = 0;
  // (A crate is no terrain: only the character's own place says that it stands on one, #483.)
  view.groundAt = () => 0;
  const root = new Object3D();
  root.add(view.root);
  followFights(root, () => view);
  const bone = (n: string) => view.body.getObjectByName(n)!;
  const at = (n: string) => new Vector3().setFromMatrixPosition(bone(n).matrixWorld);
  if (lamp) {
    const light = new Object3D();
    light.name = 'flashlight';
    const glow = new Object3D();
    glow.name = 'flashlight-glow';
    glow.visible = lamp === 'lit';
    bone('HandL').add(light.add(glow));
  }
  const seen: Seen[] = [];
  let took = -1;
  let landed = -1;
  for (let i = -Math.round(1.5 * rate); i < 1.8 * rate; i++) {
    now += dt * 1000;
    root.position.z -= speed * dt;
    const t = i * dt;
    if (i >= 0 && took < 0) took = t;
    const y = took < 0 ? 0 : 6.5 * (t - took) - 10 * (t - took) ** 2;
    const falls = t - took > 0.35;
    if (took >= 0 && landed < 0 && falls && y <= crate) {
      landed = t;
      floor = crate;
    }
    const airborne = took >= 0 && landed < 0;
    root.position.y = airborne ? y : floor;
    // (The flashlight's hold raises it in the game.)
    if (lamp === 'lit')
      for (const carry of (bone('Carriage') as Carriage).carries.slice(0, 1)) carry.lifted = 1;
    // (Its speed up is what tells a jump from stepping off something, #483.)
    const vy = airborne ? 6.5 - 20 * (t - took) : 0;
    const mode = airborne ? 'AIRBORNE' : 'GROUND';
    view.update({ mode, speed, vy, action: 'NONE' } as never, dt);
    root.updateMatrixWorld(true);
    const middle = at('Hips');
    seen.push({
      t,
      landed: landed < 0 ? -1 : t - landed,
      hands: ['L', 'R'].map((s) => ({
        over: at(`Hand${s}`).y - (at(`UpperArm${s}`).y - 0.27),
        wide: Math.abs(at(`Hand${s}`).x - middle.x),
      })),
      knees: ['L', 'R'].map((s) => {
        const [hip, knee, foot] = [at(`UpperLeg${s}`), at(`LowerLeg${s}`), at(`Foot${s}`)];
        return MathUtils.radToDeg(foot.sub(knee).angleTo(knee.clone().sub(hip)));
      }),
      hips: middle.y - root.position.y,
      ankles: ['L', 'R'].map((s) => at(`Foot${s}`).y - root.position.y),
    });
  }
  return seen;
}

describe('a jump (#326)', () => {
  beforeAll(async () => {
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    standOn(() => 0);
    const theirs = await loadRealRig('FEMININE');
    const file = readFileSync('src/scenes/look-trial/body.bin');
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const player = new Dressed(readBody(new Uint8Array(file).buffer), {
      color: new Texture(),
      relief: new Texture(),
    });
    rig = player.dress({ FEMININE: theirs, MASCULINE: theirs }).FEMININE;
  });
  afterAll(() => {
    standOn(null);
    vi.restoreAllMocks();
  });

  it.each(CASES)(
    'holds its arms low and wide, and its knees bent: $rate a second, $speed m/s, onto $crate m',
    ({ rate, speed, crate }) => {
      const air = jump(rate, speed, crate).filter((s) => s.landed < 0 && s.t > 0.2);
      expect(air.length).toBeGreaterThan(2);
      for (const { hands, knees, t } of air) {
        // (The left hand was over the head till it landed, and both legs were straight.)
        for (const { over, wide } of hands) {
          expect(Math.abs(over), `hand at ${t}`).toBeLessThan(0.17);
          expect(wide, `hand at ${t}`).toBeGreaterThan(0.36);
        }
        for (const knee of knees) expect(knee, `knee at ${t}`).toBeGreaterThan(18);
      }
    },
  );

  it.each(CASES)(
    'gives at the knees as it lands, on its feet: $rate a second, $speed m/s, onto $crate m',
    ({ rate, speed, crate }) => {
      const seen = jump(rate, speed, crate);
      const rest = seen.filter((s) => s.landed > 0.7).map((s) => s.hips);
      const after = seen.filter((s) => s.landed >= 0 && s.landed < 0.5);
      const mean = rest.reduce((a, b) => a + b) / rest.length;
      // (At 20 a second it stood 12 cm deep in the crate until it walked off.)
      const stood = seen.filter((s) => s.t < 0).map((s) => s.hips);
      if (!speed) expect(Math.abs(mean - stood.at(-1)!)).toBeLessThan(0.03);
      const low = after.reduce((a, b) => (b.hips < a.hips ? b : a));
      expect(mean - low.hips).toBeGreaterThan(0.08);
      expect(mean - low.hips).toBeLessThan(0.17);
      expect(low.landed).toBeGreaterThan(0.06);
      expect(low.landed).toBeLessThan(0.26);
      // (No deeper than the same feet are at rest or in that gait.)
      const before = seen.filter((s) => s.t < 0 || s.landed > 0.7).flatMap((s) => s.ankles);
      const floor = Math.min(...before) - 0.01;
      for (const s of after) expect(Math.min(...s.ankles), `at ${s.landed}`).toBeGreaterThan(floor);
      if (!speed)
        for (const s of after.filter((s) => s.landed > 0.1))
          expect(Math.max(...s.ankles), `at ${s.landed}`).toBeLessThan(0.16);
    },
  );

  it('leaves the hand alone that holds up a light, and only that one', () => {
    const [bare, off, lit] = [jump(60, 0, 0), jump(60, 0, 0, 'off'), jump(60, 0, 0, 'lit')];
    const mid = bare.findIndex((s) => s.t > 0.35);
    const over = (seen: Seen[], i: number) => seen[mid]!.hands[i]!.over;
    // (Switched off it is in that hand still, which was beside the head then.)
    expect(over(off, 0)).toBeCloseTo(over(bare, 0), 2);
    expect(Math.abs(over(bare, 0) - over(lit, 0))).toBeGreaterThan(0.05);
    expect(over(lit, 1)).toBeCloseTo(over(bare, 1), 2);
  });
});
