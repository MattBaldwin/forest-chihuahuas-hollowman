import { readFileSync } from 'node:fs';
import { MathUtils, Object3D, Quaternion, type SkinnedMesh, Texture, Vector3 } from 'three';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import type { Footprint } from '../src/engine/contact-shadows';
import { aimFromYawPitch, PlayerFlashlight } from '../src/characters/player-flashlight';
import { HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LoadedRig } from '../src/characters/rig-loader';
import { gripFrame } from '../src/characters/grip';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { amongst, inSolid, standOn } from '../src/scenes/look-trial/footing';
import { coldLight, hollowedRig } from '../src/scenes/look-trial/hollowed-rig';
import { paintedMaterial } from '../src/scenes/look-trial/painted';
import { GRIP, TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

const bin = (name: string) =>
  readBody(new Uint8Array(readFileSync(`src/scenes/look-trial/${name}.bin`)).buffer);
/** A bank as steep as the forest has them. */
const bank = (x: number, z: number) => 3 + 0.25 * x - 0.1 * z;
/** The rates every movement has to hold at: a phone in its slow state is down to 20 (pictures a second). */
const RATES = [60, 30, 20, 10];
let DT = 1 / 30;

const light = coldLight();
const rigs = {} as Record<'player' | 'hollowed', LoadedRig>;
let theirs: LoadedRig;
let now = 1000;

/** One of the new bodies in the game's own hands. */
function stand(who: LoadedRig, x = 0, z = 0) {
  const view = new CharacterView(
    PLAYER_RIGS.FEMININE,
    who.source,
    who.clips,
    undefined,
    who.combatClips,
  );
  view.groundAt = bank;
  // (A `PlayerView` holds it in a root of its own.)
  const root = new Object3D();
  root.add(view.root);
  followFights(root, () => view);
  // As far over the ground as the rules may have it.
  root.position.set(x, bank(x, z) + 0.15, z);
  return {
    view,
    live(
      seconds: number,
      input: { speed?: number; action?: string; heading?: number; mode?: string },
      dt = DT,
    ) {
      for (let t = 0; t < seconds - 1e-6; t += dt) {
        now += dt * 1000;
        if (input.speed) root.position.z -= input.speed * dt;
        view.update({ mode: 'GROUND', speed: 0, action: 'NONE', ...input } as never, dt);
        root.updateMatrixWorld(true);
      }
    },
  };
}

/** How high over the ground the lowest point of each part of the drawn body is. */
function lowest(root: Object3D): Record<string, number> {
  const low: Record<string, number> = {};
  const v = new Vector3();
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible || mesh.name.startsWith('old-')) return;
    mesh.skeleton.update();
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    for (let i = 0; i < position!.count; i += 5) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      const w = [0, 1, 2, 3].map((k) => skinWeight!.getComponent(i, k));
      const bone = skinIndex!.getComponent(i, w.indexOf(Math.max(...w)));
      const part = mesh.skeleton.bones[bone]!.name;
      low[part] = Math.min(low[part] ?? 9, v.y - bank(v.x, v.z));
    }
  });
  return low;
}

/** Every way a blow can come from, in turns of an eighth, seen from the one it strikes (0: from behind). */
const BLOWS = [0, 45, 90, 135, 180, 225, 270, 315];

describe.each(RATES)('struck down (#326), at %i pictures a second', (rate) => {
  const tuning = { ...HOLD_TUNING };
  beforeAll(async () => {
    DT = 1 / rate;
    Object.assign(HOLD_TUNING, GRIP);
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    standOn(bank);
    theirs = await loadRealRig('FEMININE');
    const paint = () => ({ color: new Texture(), relief: new Texture() });
    rigs.hollowed = hollowedRig(theirs, bin('hollowed-standing'), paintedMaterial(paint()), light);
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const player = new Dressed(bin('body'), paint());
    rigs.player = player.dress({ FEMININE: theirs, MASCULINE: theirs }).FEMININE;
  });
  afterAll(() => {
    Object.assign(HOLD_TUNING, tuning);
    standOn(null);
    vi.restoreAllMocks();
  });

  it.each([0, 110])(
    'gives at once, and nothing of it in one picture: a pause of %i ms',
    (pause) => {
      const { view, live } = stand(rigs.player);
      // (As in the game: the rules have it on the ground, and not a hand over it.)
      view.root.parent!.position.y = bank(0, 0);
      live(1.3, {});
      const bone = (n: string) => view.body.getObjectByName(n)!;
      const hips = () => bone('Hips').getWorldPosition(new Vector3()).y;
      const turns = () =>
        ['UpperArmR', 'LowerArmR', 'HandR'].map((n) =>
          bone(n).getWorldQuaternion(new Quaternion()),
        );
      const high = hips();
      let was = turns();
      for (let t = 0; t < 0.1 + DT / 2; t += DT) {
        live(DT, { action: 'DEFEATED' });
        if (!t) view.hitStop(pause);
        const is = turns();
        // (The hand had the stick up level in the very picture of the hit.)
        is.forEach((q, k) =>
          expect(MathUtils.radToDeg(q.angleTo(was[k]!)), `${k} at ${t}`).toBeLessThan(2 + 420 * DT),
        );
        was = is;
      }
      // Three pictures of a thirtieth after the hit it is on its way. (It stood there for seven of them,
      // with the word of it already on the screen.)
      expect(high - hips()).toBeGreaterThan(0.05);
    },
  );

  it.each(BLOWS.flatMap((from) => ['standing', 'walking', 'crouched'].map((as) => ({ from, as }))))(
    'falls one way from the hit to the ground: a blow at $from°, $as',
    ({ from, as }) => {
      const { view, live } = stand(rigs.player);
      const root = view.root.parent!;
      const input = as === 'walking' ? { speed: 1.6 } : {};
      live(1.3, as === 'crouched' ? ({ mode: 'CROUCH' } as never) : input);
      const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
      const axis = (n: string, i: number) =>
        new Vector3().setFromMatrixColumn(view.body.getObjectByName(n)!.matrixWorld, i).normalize();
      // It faces -z.
      const way = new Vector3(0, 0, -1).applyAxisAngle(
        new Vector3(0, 1, 0),
        MathUtils.degToRad(from),
      );
      root.userData.blow = { x: way.x, z: way.z };
      const left = new Vector3(0, 1, 0).cross(way);
      const high = (p: Vector3) => p.y - bank(p.x, p.z);
      const frames: Record<string, number>[] = [];
      const spotsAt: Vector3[][] = [];
      let was: Vector3[] | null = null;
      const NAMES = [
        'Hips',
        'Torso',
        'Head',
        'HandL',
        'HandR',
        'FootL',
        'FootR',
        'LowerLegL',
        'LowerLegR',
        'LowerArmL',
        'LowerArmR',
      ];
      for (let i = 0; i < 40; i++) {
        live(1 / 30, { action: 'DEFEATED' }, 1 / 30);
        const up = axis('Torso', 1);
        const lean = Math.atan2(up.dot(way), up.y);
        const front = axis('Torso', 2).applyAxisAngle(left, -lean);
        const spots = NAMES.map(at);
        spotsAt.push(spots);
        frames.push({
          sky: axis('Torso', 2).y,
          lean: MathUtils.radToDeg(lean),
          aside: MathUtils.radToDeg(Math.asin(up.dot(left))),
          yaw: MathUtils.radToDeg(Math.atan2(front.dot(left), front.dot(way))),
          hips: high(spots[0]!),
          shoulders: high(spots[1]!),
          knees: Math.min(high(spots[7]!), high(spots[8]!)),
          handL: high(spots[3]!),
          handR: high(spots[4]!),
          most: was ? Math.max(...spots.map((p, k) => p.distanceTo(was![k]!))) : 0,
          who: was
            ? spots
                .map((p, k) => p.distanceTo(was![k]!))
                .reduce((m, d, k, l) => (d > l[m]! ? k : m), 0)
            : 0,
        });
        was = spots;
      }
      const turnOf = (key: string) => {
        // (Angles go on past half a turn.)
        const out = frames.map((f) => f[key]!);
        for (let k = 1; k < out.length; k++)
          out[k] = out[k - 1]! + ((((out[k]! - out[k - 1]! + 180) % 360) + 360) % 360) - 180;
        return out;
      };
      const oneWay = (key: string, still: number) => {
        const v = turnOf(key);
        const to = Math.sign(v.at(-1)! - v[0]!);
        for (let k = 1; k < v.length; k++)
          expect((v[k]! - v[k - 1]!) * to, `${key} at ${k}`).toBeGreaterThan(-still);
      };
      // One direction, never back: neither the lean nor the turn changes its sign.
      oneWay('lean', 0.5);
      if (Math.abs(turnOf('yaw').at(-1)! - turnOf('yaw')[0]!) > 3) oneWay('yaw', 0.5);
      expect(frames.at(-1)!.lean).toBeGreaterThan(65);
      // Knees, hips, shoulders; and the pace grows until they are down.
      const lands = (key: string, low: number) => frames.findIndex((f) => f[key]! < low);
      const [knees, hips, shoulders] = [
        lands('knees', 0.14),
        lands('hips', 0.2),
        lands('shoulders', 0.25),
      ];
      // (Crouched, one is all but down as it is.)
      if (as !== 'crouched') expect(knees).toBeGreaterThan(4);
      // (Backwards they fold up under it, and lie down with it.)
      expect(knees).toBeLessThanOrEqual(hips + (Math.cos(MathUtils.degToRad(from)) < -0.5 ? 2 : 0));
      expect(hips).toBeLessThanOrEqual(shoulders);
      expect(shoulders).toBeLessThan(22);
      const falls = (k: number) => frames[k - 1]!.hips! - frames[k]!.hips!;
      for (let k = 3; k < hips - 1; k++)
        expect(falls(k), `hips at ${k}`).toBeGreaterThan(falls(k - 1) - 0.012);
      // The arms with the trunk; then all of it is still.
      const rest = frames.at(-8)!;
      const lies = (key: string) =>
        frames.findIndex((_, k) =>
          frames.slice(k, -7).every((f) => Math.abs(f[key]! - rest[key]!) < 0.05),
        );
      for (const hand of ['handL', 'handR']) {
        expect(lies(hand), hand).toBeLessThanOrEqual(lies('shoulders') + 3);
        for (const [k, f] of frames.entries())
          expect(f[hand], `${hand} at ${k}`).toBeGreaterThan(-0.02);
      }
      // Where they lie, and not only how high: a hand slid on over the ground for 4 pictures.
      const comesTo = (k: number) =>
        spotsAt.findIndex((_, i) =>
          spotsAt.slice(i, 33).every((p) => p[k]!.distanceTo(spotsAt[32]![k]!) < 0.05),
        );
      for (const [k, name] of NAMES.entries())
        expect(comesTo(k), name).toBeLessThanOrEqual(comesTo(NAMES.indexOf('Torso')) + 3);
      // Its chest never comes up to the sky on the way to where it lies: hit from before, it went over
      // backwards and then rolled on to its side, two turns to look at (55 of 100, and 24 from aslant).
      const ends = Math.max(frames[0]!.sky!, frames.at(-1)!.sky!);
      for (const [k, f] of frames.entries())
        expect(f.sky, `chest to the sky at ${k}`).toBeLessThan(Math.max(0, ends) + 0.12);
      for (const f of frames.slice(26)) expect(f.most).toBeLessThan(0.012);
      // Nothing leaps.
      for (const [k, f] of frames.entries())
        expect(f.most, `${NAMES[f.who!]} at ${k}`).toBeLessThan(0.36);
      for (const [part, low] of Object.entries(lowest(view.root)))
        expect(low, part).toBeGreaterThan(-0.1);
    },
  );

  // The ring of the fire, before, beside and behind the one who is struck, as near as one can stand.
  it.each(BLOWS.flatMap((from) => [0, 60, 120, 180, 240, 300].map((ring) => ({ from, ring }))))(
    'lies in no stone: a blow at $from°, the ring at $ring°',
    ({ from, ring }) => {
      const { view, live } = stand(rigs.player);
      live(1, {});
      const to = (degrees: number, far: number) =>
        new Vector3(0, 0, -far).applyAxisAngle(new Vector3(0, 1, 0), MathUtils.degToRad(degrees));
      const stones = { ...to(ring, 1.35), r: 0.9 };
      const way = to(from, 1);
      view.root.parent!.userData.blow = { x: way.x, z: way.z };
      const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
      amongst([stones]);
      try {
        live(1.2, { action: 'DEFEATED' });
        for (const n of [
          'Hips',
          'Head',
          'HandL',
          'HandR',
          'FootL',
          'FootR',
          'LowerArmL',
          'LowerArmR',
        ])
          expect(inSolid(at(n).x, at(n).z), n).toBeLessThan(0.02);
        // Drawn a little aside at most: whoever comes to help finds it where the rules have it.
        // (0.6 m as it falls, 0.4 m further on, and where its hips were at the hit.)
        expect(at('Hips').setY(0).length()).toBeLessThan(1.1);
      } finally {
        amongst();
      }
    },
  );

  // Both boots went forward at once, close over the ground, while their shade stayed: it floated off.
  it('sets off low with one boot down and still at every moment, whenever it is pushed', () => {
    const floats: string[] = [];
    for (const push of [0, 0.03, 0.07, 0.1, 0.13, 0.17, 0.2, 0.25, 0.3, 0.35, 0.4]) {
      const { view, live } = stand(rigs.player);
      view.root.parent!.position.y = bank(0, 0);
      live(1.5 + push, {});
      const { feet } = view.body.getObjectByName('Carriage') as unknown as {
        feet: { sole: Vector3[]; foot: Object3D }[];
      };
      const ends = () =>
        feet.map((f) => f.sole.map((end) => end.clone().applyMatrix4(f.foot.matrixWorld)));
      let was = ends();
      let gap = 0;
      let longest = 0;
      for (let t = 0; t < 1.3; t += DT) {
        live(DT, { mode: 'CROUCH', speed: t < push ? 0 : 1.7 });
        const root = view.root.parent!.position;
        root.y = bank(root.x, root.z);
        const now = ends();
        // (One that peels off on the spot still has him on it; one that goes along has not.)
        const carried = now.some((foot, k) =>
          foot.some((end, i) => {
            const before = was[k]![i]!;
            return Math.hypot(end.x - before.x, end.z - before.z) / DT < 0.6;
          }),
        );
        gap = carried ? 0 : gap + DT;
        longest = Math.max(longest, gap);
        was = now;
      }
      if (longest > 0) floats.push(`pushed ${push} s after: ${longest.toFixed(2)} s`);
    }
    // (At 20 and 10 a second one of the eleven still does; it was five or six of them.)
    expect(floats.length, floats.join(', ')).toBeLessThanOrEqual(rate < 30 ? 1 : 0);
  });

  it('picks the boot up that goes some way as it crouches down', () => {
    const level = () => 3;
    standOn(level);
    try {
      for (const walked of [0, 1.13, 1.27, 1.4]) {
        const { view, live } = stand(rigs.player);
        view.groundAt = level;
        view.root.parent!.position.y = 3;
        live(1, {});
        if (walked) live(walked, { speed: 1.5 });
        live(0.9, {});
        const { feet } = view.body.getObjectByName('Carriage') as unknown as {
          feet: { drawn: Vector3; hung: number }[];
        };
        const from = feet.map((f) => f.drawn.clone());
        const up = [0, 0];
        for (let t = 0; t < 1.2; t += DT) {
          live(DT, { mode: 'CROUCH' });
          feet.forEach((f, i) => (up[i] = Math.max(up[i]!, f.hung)));
        }
        feet.forEach((f, i) => {
          if (f.drawn.distanceTo(from[i]!) > 0.35)
            expect(up[i], `after ${walked} s`).toBeGreaterThan(0.037);
        });
      }
    } finally {
      standOn(bank);
    }
  });

  it('sneaks over a shade that keeps its size and strength, whatever its feet do', () => {
    const { view, live } = stand(rigs.player);
    live(4, { mode: 'CROUCH', speed: 1.2 } as never);
    const [size, high]: number[][] = [[], []];
    for (let t = 0; t < 2; t += DT) {
      live(DT, { mode: 'CROUCH', speed: 1.2 } as never);
      const shade = view.footprint({} as never);
      size!.push(shade.radius);
      high!.push(shade.height);
    }
    // (It grew to two and a half times its size and shrank again with every step.)
    expect(Math.max(...size!) / Math.min(...size!)).toBeLessThan(1.12);
  });

  it.each(
    [0, 45, 90, 135, 180, 225, 270, 315].flatMap((from) =>
      ['standing', 'walking', 'crouched'].map((as) => ({ from, as })),
    ),
  )(
    'brings its stick down over the ground, and turns no leg over: a blow at $from°, $as',
    ({ from, as }) => {
      const { view, live } = stand(rigs.player);
      const long = 0.61;
      const grip = gripFrame(view.body)!;
      const hand = view.body.getObjectByName('HandR')!;
      live(
        1.5,
        as === 'crouched' ? ({ mode: 'CROUCH' } as never) : { speed: 1.6 * +(as[0] === 'w') },
      );
      const up = new Vector3(0, 1, 0);
      const way = new Vector3(0, 0, -1).applyAxisAngle(up, MathUtils.degToRad(from));
      view.root.parent!.userData.blow = { x: way.x, z: way.z };
      const [fist, tip] = [new Vector3(), new Vector3()];
      const turns = () =>
        ['UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR'].map((n) =>
          view.body.getObjectByName(n)!.getWorldQuaternion(new Quaternion()),
        );
      let was = turns();
      let pointed: Vector3 | null = null;
      for (let i = 1; i * DT < 1.3; i++) {
        live(DT, { action: 'DEFEATED' });
        fist.copy(grip.point).applyMatrix4(hand.matrixWorld);
        tip.copy(grip.axis).transformDirection(hand.matrixWorld).multiplyScalar(long).add(fist);
        // (25 cm deep, and then out of it and up in the air, 62 degrees in one picture.)
        expect(tip.y - bank(tip.x, tip.z), `the tip at ${i}`).toBeGreaterThan(0);
        const points = tip.clone().sub(fist).divideScalar(long);
        if (pointed)
          expect(MathUtils.radToDeg(points.angleTo(pointed)), `the stick at ${i}`).toBeLessThan(
            6 + 400 * DT,
          );
        pointed = points;
        const is = turns();
        is.forEach((q, k) =>
          expect(MathUtils.radToDeg(q.angleTo(was[k]!)), `leg ${k} at ${i}`).toBeLessThan(
            12 + 1200 * DT,
          ),
        );
        was = is;
      }
      // (It lies there: it stood 40 cm up out of the fist.)
      expect(tip.y - bank(tip.x, tip.z)).toBeLessThan(0.08);
    },
  );

  it.each([12, 0])('gets up, %i m from where it fell, and no leg goes round at once', (gone) => {
    const { view, live } = stand(rigs.player);
    live(3, { action: 'DEFEATED' });
    view.root.position.add(new Vector3(gone, 0.25 * gone, 0));
    const turns = () =>
      ['UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR'].map((n) =>
        view.body.getObjectByName(n)!.getWorldQuaternion(new Quaternion()),
      );
    live(DT, {});
    let was = turns();
    for (let t = 0; t < 2.7; t += DT) {
      live(DT, {});
      const is = turns();
      // (At camp the right one went round the seat: a quarter turn of it in one picture, and back.)
      is.forEach((q, k) =>
        expect(MathUtils.radToDeg(q.angleTo(was[k]!)), `${k} at ${t}`).toBeLessThan(6 + 320 * DT),
      );
      was = is;
    }
  });

  it('at camp it gets up off its hand and over its feet, and never stops half-way', () => {
    const { view, live } = stand(rigs.player);
    live(3, { action: 'DEFEATED' });
    view.root.position.add(new Vector3(12, 3, 0));
    let was: { x: number; z: number; up: number }[] = [];
    const highest = [0, 0];
    let seat = 0;
    for (let i = 0; i < 66; i++) {
      live(1 / 30, {}, 1 / 30);
      const low = lowest(view.root);
      // One foot always stands, and stays where it is: what has to go elsewhere takes a step there.
      const feet = (['FootL', 'FootR'] as const).map((n) => {
        // (The ball of it: that stays as the heel comes down.)
        const foot = view.body.getObjectByName(n)!;
        const along = new Vector3(0, 1, 0).transformDirection(foot.matrixWorld);
        const at = new Vector3().setFromMatrixPosition(foot.matrixWorld);
        const mid = at.clone().addScaledVector(along, 0.065);
        at.addScaledVector(along, 0.13);
        return { x: at.x, z: at.z, mid, up: low[n]! };
      });
      expect(Math.min(...feet.map((f) => f.up)), `a foot at ${i}`).toBeLessThan(0.03);
      // And its shade lies under them, under the middle of their soles, not where the clip has them.
      if (i > 33) {
        const shade = view.footprint({} as Footprint);
        const [l, r] = [feet[0]!, feet[1]!];
        const under = l.mid.clone().lerp(r.mid, 0.5);
        const off = Math.hypot(shade.x - under.x, shade.z - under.z);
        expect(off, `shade at ${i}`).toBeLessThan(0.07);
      }
      if (i > 33)
        feet.forEach((f, k) => {
          const goes = Math.hypot(f.x - was[k]!.x, f.z - was[k]!.z);
          if (Math.max(f.up, was[k]!.up) < 0.012)
            expect(goes, `foot ${k} at ${i}`).toBeLessThan(0.015);
          highest[k] = Math.max(highest[k]!, f.up);
        });
      was = feet;
      // No leg goes up behind the back: its knee stood up beside the pack for two pictures.
      const place = (n: string) =>
        new Vector3().setFromMatrixPosition(view.body.getObjectByName(n)!.matrixWorld);
      const hips = place('Hips');
      // (As it sits one is drawn up before its chest, 31 cm over the hips; it went up to 42.)
      for (const n of ['LowerLegL', 'LowerLegR', 'FootL', 'FootR'])
        expect(place(n).sub(hips).y, `${n} at ${i}`).toBeLessThan(0.335);
      // The hand beside it holds until the seat is up.
      const hand = Math.min(...['HandR', 'Index4R', 'Middle4R', 'Pinky4R'].map((n) => low[n]!));
      if (low['Hips']! < 0.29) expect(hand, `hand at ${i}`).toBeLessThan(0.045);
      if (i > 33) expect(low['Hips']! - seat, `seat at ${i}`).toBeGreaterThan(0.002);
      seat = low['Hips']!;
    }
    expect(seat).toBeGreaterThan(0.85);
    for (const k of [0, 1]) expect(highest[k], `lift of ${k}`).toBeGreaterThan(0.04);
  });

  it('its light only goes out in the fall, and only comes on again once it stands', () => {
    const { view, live } = stand(rigs.player);
    const body = () => {
      let found!: { shines: number };
      view.body.traverse((o) => {
        if ('poseBody' in o) found = o as unknown as { shines: number };
      });
      return found;
    };
    live(1, {});
    expect(body().shines).toBe(1);
    const run = (n: number, input: object) =>
      Array.from({ length: n }, () => {
        live(1 / 30, input, 1 / 30);
        const head = view.body.getObjectByName('Head')!.getWorldPosition(new Vector3());
        return { lit: body().shines, high: head.y - bank(head.x, head.z) };
      });
    const down = run(60, { action: 'DEFEATED' });
    for (let i = 1; i < down.length; i++)
      expect(down[i]!.lit).toBeLessThanOrEqual(down[i - 1]!.lit);
    expect(down[8]!.lit).toBe(0);
    expect(down[2]!.lit).toBeGreaterThan(0.3);
    view.root.position.add(new Vector3(12, 3, 0));
    const up = run(120, {});
    for (let i = 1; i < up.length; i++) {
      expect(up[i]!.lit).toBeGreaterThanOrEqual(up[i - 1]!.lit);
      if (up[i]!.lit > 0) expect(up[i]!.high, `at ${i}`).toBeGreaterThan(1.4);
    }
    expect(up.at(-1)!.lit).toBe(1);
  });

  it.each(BLOWS)('says where its chest came down, not where the clip has it: %i°', (from) => {
    const { view, live } = stand(rigs.player);
    const way = new Vector3(0, 0, -1).applyAxisAngle(
      new Vector3(0, 1, 0),
      MathUtils.degToRad(from),
    );
    view.root.parent!.userData.blow = { x: way.x, z: way.z };
    live(1, {});
    for (let i = 0; i < 27; i++) live(1 / 30, { action: 'DEFEATED' }, 1 / 30);
    const drawn = view.boneWorldPosition('Torso', new Vector3())!;
    // The next picture's clips are on its bones before it is drawn: that is when it is asked.
    view.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'DEFEATED' } as never, 1 / 30);
    const says = view.liesAt(new Vector3(), 'Torso')!;
    expect(says.distanceTo(drawn)).toBeLessThan(0.01);
    expect(says.y - bank(says.x, says.z)).toBeLessThan(0.45);
  });

  it.each(BLOWS)(
    'the ground only gets darker as it falls, as the light is drawn: a blow at %i°',
    (from) => {
      const { view, live } = stand(rigs.player);
      const root = view.root.parent!;
      const way = new Vector3(0, 0, -1).applyAxisAngle(
        new Vector3(0, 1, 0),
        MathUtils.degToRad(from),
      );
      root.userData.blow = { x: way.x, z: way.z };
      // The game's own flashlight, over a stand-in for the light it moves.
      const lamp = { on: true, level: 1, local: false, from: new Vector3(), to: new Vector3() };
      const source = Object.assign(lamp, {
        aim(lens: Vector3, dir: Vector3) {
          lamp.from.copy(lens);
          lamp.to.copy(dir);
        },
      });
      const lighting = { modelSegments: 8, addFlashlight: () => source, remove: () => {} };
      const flashlight = new PlayerFlashlight(lighting as never, false);
      const spot = new Vector3();
      /** How bright each spot of the ground is where the light can get to: one may not flash. */
      const ground = () => {
        const spots: number[] = [];
        for (let x = -6; x <= 6; x += 0.5)
          for (let z = -12; z <= 6; z += 0.5) {
            spot.set(root.position.x + x, 0, root.position.z + z);
            spot.y = bank(spot.x, spot.z);
            spot.sub(lamp.from);
            const off = spot.length();
            const cone = MathUtils.smoothstep(
              spot.dot(lamp.to) / off,
              Math.cos(0.5),
              Math.cos(0.3),
            );
            spots.push((lamp.level * cone) / (1 + off * off));
          }
        return spots;
      };
      const aim = new Vector3();
      const run = (n: number, action: string) =>
        Array.from({ length: n }, () => {
          live(1 / 30, { action }, 1 / 30);
          // (As the game does it: one who lies there has the light aimed up a little, at once.)
          aimFromYawPitch(0, action === 'DEFEATED' ? 0.3 : -0.15, aim);
          flashlight.level = 1;
          flashlight.update(view.root.parent!, aim, 0, 1 / 30);
          root.updateMatrixWorld(true);
          return ground();
        });
      const before = run(45, 'NONE').at(-1)!;
      expect(Math.max(...before)).toBeGreaterThan(0.05);
      const falls = [before, ...run(40, 'DEFEATED')];
      for (let i = 1; i < falls.length; i++) {
        const brighter = Math.max(...falls[i]!.map((spot, k) => spot - falls[i - 1]![k]!));
        expect(brighter, `picture ${i}`).toBeLessThan(1e-6);
      }
      expect(Math.max(...falls[9]!)).toBe(0);
    },
  );
});
