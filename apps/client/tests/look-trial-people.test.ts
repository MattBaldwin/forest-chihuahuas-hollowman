import { readFileSync } from 'node:fs';
import { DEFAULT_APPEARANCE } from '@fch/protocol';
import {
  BoxGeometry,
  type BufferGeometry,
  MathUtils,
  Matrix4,
  type InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  ShaderLib,
  type SkinnedMesh,
  Texture,
  Vector3,
} from 'three';
import { afterAll, beforeAll, describe, expect, it, vi, onTestFinished } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold, HOLD_TUNING } from '../src/characters/flashlight-hold';
import { HeldItem, type HeldModels } from '../src/characters/held-item';
import type { LoadedRig } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import {
  CONTACT_SHADOW,
  contactShadowStrength,
  type Footprint,
} from '../src/engine/contact-shadows';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { readBody } from '../src/scenes/look-trial/body';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import {
  COLD_SHINE,
  coldLight,
  hollowedRig,
  shineCold,
} from '../src/scenes/look-trial/hollowed-rig';
import { newPeople } from '../src/scenes/look-trial/people';
import { paintedMaterial } from '../src/scenes/look-trial/painted';
import { GRIP, Soles, TrialPlayer } from '../src/scenes/look-trial/player';
import { rises } from './fixtures/eyes-at-dusk';
import { loadRealRig } from './fixtures/real-rig';

const bin = (name: string) =>
  readBody(new Uint8Array(readFileSync(`src/scenes/look-trial/${name}.bin`)).buffer);
/** A bank as steep as the forest has them. */
const bank = (x: number, z: number) => 3 + 0.25 * x - 0.1 * z;
const DT = 1 / 30;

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
    live(seconds: number, input: { speed?: number; action?: string; heading?: number }, dt = DT) {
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
function lowest(root: Object3D, ground = bank): Record<string, number> {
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
      low[part] = Math.min(low[part] ?? 9, v.y - ground(v.x, v.z));
    }
  });
  return low;
}

describe('the new people in play (#326)', () => {
  const tuning = { ...HOLD_TUNING };
  beforeAll(async () => {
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

  it('come only when asked for, and only where the look trial may', () => {
    expect(newPeople('?people=new', true)).toBe('new');
    expect(newPeople('?people=player', true)).toBe('player');
    expect(newPeople('?people=old', true)).toBeNull();
    expect(newPeople('', true)).toBeNull();
    expect(newPeople('?people=new', false)).toBeNull();
  });

  it.each(['player', 'hollowed'] as const)('the %s faces the way it goes', (who) => {
    const { view, live } = stand(rigs[who]);
    live(1, { speed: 2 });
    const across = (bone: string) =>
      new Vector3().setFromMatrixPosition(view.body.getObjectByName(bone)!.matrixWorld);
    // Facing down -z, its left is at -x.
    expect(across('UpperLegL').x).toBeLessThan(across('UpperLegR').x - 0.05);
    view.body.traverse((o) => {
      if ((o as { isBone?: boolean }).isBone) expect(o.name).not.toBe('');
    });
  });

  it.each(['player', 'hollowed'] as const)('the %s goes down flat, on a bank too', (who) => {
    const { view, live } = stand(rigs[who], 2, 1);
    live(0.5, {});
    live(3, { action: 'DEFEATED' });
    const low = lowest(view.root);
    for (const [part, high] of Object.entries(low)) {
      if (part === 'Neck' || part === 'Pack') continue;
      expect(high, part).toBeGreaterThan(-0.09);
      // (The shirt's back lies on top of the hips, and its edge on the thigh that is drawn up.)
      const top = part === 'Tail' ? 0.24 : part === 'HemL' && who === 'player' ? 0.31 : 0.12;
      expect(high, part).toBeLessThan(top);
    }
    // And up again on its feet.
    live(1.5, {});
    const up = lowest(view.root);
    expect(up['Head']).toBeGreaterThan(1);
    expect(Math.min(...Object.values(up))).toBeGreaterThan(-0.04);
    expect(Math.min(...Object.values(up))).toBeLessThan(0.04);
  });

  it('the player lies there collapsed: one knee drawn up, both feet turned out, its head to the side', () => {
    const { view, live } = stand(rigs.player);
    live(3, { action: 'DEFEATED' });
    const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
    const way = (n: string, axis: number) =>
      new Vector3()
        .setFromMatrixColumn(view.body.getObjectByName(n)!.matrixWorld, axis)
        .normalize();
    const on = at('Neck').sub(at('Hips')).setY(0).normalize();
    const left = new Vector3(0, 1, 0).cross(on);
    const bent = (s: string) =>
      at(`UpperLeg${s}`)
        .sub(at(`LowerLeg${s}`))
        .angleTo(at(`Foot${s}`).sub(at(`LowerLeg${s}`)));
    expect(bent('L')).toBeLessThan(1.9);
    expect(bent('R')).toBeGreaterThan(2.6);
    expect(at('LowerLegL').sub(at('Hips')).dot(left)).toBeGreaterThan(0.3);
    // (A foot's own +z is its back: with the toes out, that looks to the other leg.)
    expect(way('FootL', 2).dot(left)).toBeLessThan(-0.3);
    expect(way('FootR', 2).dot(left)).toBeGreaterThan(0.3);
    expect(way('Head', 2).dot(left)).toBeGreaterThan(0.6);
  });

  it('falling, each leg keeps to its own side and goes one way to where it lies', () => {
    const { view, live } = stand(rigs.player);
    live(1, {});
    const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
    let [contact, highest] = [false, 0];
    for (let i = 0; i < 90; i++) {
      live(DT, { action: 'DEFEATED' });
      const left = at('UpperLegL').sub(at('UpperLegR')).setY(0).normalize();
      const [a, b] = ['L', 'R'].map((side) => [at(`LowerLeg${side}`), at(`Foot${side}`)]) as [
        [Vector3, Vector3],
        [Vector3, Vector3],
      ];
      // One calf is 7 cm thick to its middle: nearer than this one goes through the other.
      for (let k = 0; k <= 10; k++)
        for (let l = 0; l <= 10; l++) {
          const apart = a[0].clone().lerp(a[1], k / 10);
          expect(apart.distanceTo(b[0].clone().lerp(b[1], l / 10)), `at ${i}`).toBeGreaterThan(
            0.12,
          );
        }
      expect(a[1].clone().sub(b[1]).dot(left), `at ${i}`).toBeGreaterThan(0.02);
      const high = (p: Vector3) => p.y - bank(p.x, p.z);
      // Once the body is down no foot goes up again.
      const feet = Math.max(high(a[1]), high(b[1]));
      if (contact) expect(feet, `at ${i}`).toBeLessThan(highest + 0.03);
      contact ||= high(at('Hips')) < 0.3;
      if (contact) highest = Math.max(contact ? feet : 0, 0.05);
    }
  });

  it.each(
    (['L', 'R'] as const).flatMap((side) =>
      [true, false].flatMap((lit) => [true, false].map((armed) => ({ side, lit, armed }))),
    ),
  )(
    'lies with both arms flat, forearm and hand to be seen ($side, lit $lit, armed $armed)',
    (c) => {
      const { view } = stand(rigs.player);
      const hold = new FlashlightHold(createFlashlightModel(8));
      const stick = new Object3D();
      stick.name = 'held-item';
      const other = c.side === 'L' ? 'HandR' : 'HandL';
      if (c.armed) view.body.getObjectByName(other)!.add(stick);
      const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
      const high = (p: Vector3) => p.y - bank(p.x, p.z);
      const [lens, beam] = [new Vector3(), new Vector3()];
      for (let t = 0; t < 6; t += DT) {
        now += DT * 1000;
        const action = t < 1 ? 'NONE' : 'DEFEATED';
        view.update({ mode: 'IDLE', speed: 0, vy: 0, action } as never, DT);
        hold.bind(view.root.children[0]!, c.side);
        hold.model.setGlow(c.lit ? 1 : 0);
        hold.update(new Vector3(0.6, -0.1, -0.8).normalize(), 0, c.lit, DT, lens, beam);
        view.root.parent!.updateMatrixWorld(true);
        if (t < 2.6) continue;
        const on = at('Neck').sub(at('Hips')).setY(0).normalize();
        for (const side of ['L', 'R']) {
          const [elbow, wrist] = [at(`LowerArm${side}`), at(`Hand${side}`)];
          const knuckle = at(`Middle2${side}`);
          for (const p of [elbow, wrist, knuckle]) {
            expect(high(p), side).toBeGreaterThan(0.01);
            expect(high(p), side).toBeLessThan(0.16);
          }
          const fore = wrist.clone().sub(elbow);
          expect(Math.hypot(fore.x, fore.z) / fore.length(), side).toBeGreaterThan(0.8);
          // Out from under the head and the body, either of them.
          const out = wrist.clone().sub(at('Neck'));
          expect(Math.abs(out.dot(new Vector3(on.z, 0, -on.x))), side).toBeGreaterThan(0.35);
        }
        // The flashlight lies there, and shines along the ground if it does.
        expect(high(lens)).toBeGreaterThan(0.021);
        expect(Math.abs(beam.y + 0.25 * -beam.x + 0.1 * beam.z)).toBeLessThan(0.3);
      }
    },
  );

  it.each(
    (['L', 'R'] as const).flatMap((side) =>
      [
        { gait: 'standing', mode: 'IDLE', speed: 0 },
        { gait: 'walking', mode: 'WALK', speed: 1.5 },
        { gait: 'crouched', mode: 'CROUCH', speed: 0 },
      ].map((c) => ({ side, ...c })),
    ),
  )('$gait, the light in hand $side goes up and down in one even turn', ({ side, mode, speed }) => {
    const { view } = stand(rigs.player);
    const hold = new FlashlightHold(createFlashlightModel(8));
    const step = 1 / 30;
    const points: Vector3[] = [];
    for (let i = 0; i < 180; i++) {
      now += step * 1000;
      const lit = i >= 60 && i < 120;
      view.root.parent!.position.z -= speed * step;
      view.update({ mode, speed, vy: 0, action: 'NONE' } as never, step);
      hold.bind(view.root.children[0]!, side);
      hold.model.setGlow(lit ? 1 : 0);
      const aim = new Vector3(0, -0.1, -1).normalize();
      hold.update(aim, 0, lit, step, new Vector3(), new Vector3());
      view.root.parent!.updateMatrixWorld(true);
      points.push(new Vector3().setFromMatrixColumn(hold.model.root.matrixWorld, 1).normalize());
    }
    const degrees = (a: number, b: number) => MathUtils.radToDeg(points[a]!.angleTo(points[b]!));
    for (const from of [60, 120]) {
      for (let i = from; i < from + 12; i++)
        expect(degrees(i, i - 1), `${from} + ${i - from}`).toBeLessThan(25);
      // Off on the move, the arm is its own swing's again at once, and that goes to and fro.
      if (from === 120 && speed) continue;
      // Each picture nearer to where it goes: it never turns back.
      const till = from + 10;
      for (let i = from + 1; i < till; i++)
        expect(degrees(i, till), `${from} + ${i - from}`).toBeLessThan(degrees(i - 1, till) + 1);
      // And spread over six pictures or more, not all in the first ones.
      const whole = degrees(from - 1, till);
      let took = 1;
      while (degrees(from - 1 + took, till) > 0.1 * whole) took++;
      expect(took, `${from}`).toBeGreaterThanOrEqual(6);
    }
  });

  it.each([
    ['a walk', 'WALK', 1.6],
    ['a brisk walk', 'WALK', 3.2],
    ['a run', 'SPRINT', 5.5],
    ['a sneak', 'CROUCH', 1],
  ])('through %s the soft dark stays under the feet: it never blinks', (_, mode, speed) => {
    const { view } = stand(rigs.player);
    let soles: InstancedMesh | null = null;
    view.root.traverse((o) => {
      if (o instanceof Soles) soles = o;
    });
    const seen: { soft: number; left: number; right: number }[] = [];
    const step = 1 / 30;
    const at = view.root.parent!.position;
    for (let i = 0; i < 120; i++) {
      now += step * 1000;
      at.z -= speed * step;
      at.y = bank(at.x, at.z);
      view.update({ mode, speed, vy: 0, action: 'NONE' } as never, step);
      view.root.parent!.updateMatrixWorld(true);
      const { height, apart } = view.footprint({} as Footprint);
      const { wideFrom, wideTo, wideShare } = CONTACT_SHADOW;
      const wide = MathUtils.smoothstep(apart ?? 0, wideFrom, wideTo);
      const own = soles!.instanceColor!.array;
      const soft = contactShadowStrength(height, 0) * MathUtils.lerp(1, wideShare, wide);
      if (i > 45) seen.push({ soft, left: own[0]!, right: own[3]! });
    }
    for (let i = 1; i < seen.length; i++) {
      const [was, is] = [seen[i - 1]!, seen[i]!];
      // (A run leaves the ground, and it is a little lighter then. It was a quarter of itself.)
      expect(is.soft, `at ${i}`).toBeGreaterThan(speed > 5 ? 0.45 : 0.6);
      expect(Math.abs(is.soft - was.soft), `at ${i}`).toBeLessThan(0.12);
      // Under each boot it comes and goes over three pictures or more.
      for (const side of ['left', 'right'] as const)
        expect(Math.abs(is[side] - was[side]), `${side} at ${i}`).toBeLessThan(0.21);
    }
  });

  it('the player gets up off its hands and one knee, over the ground, and at once if it must', () => {
    const { view, live } = stand(rigs.player, 2, 1);
    const head = () => lowest(view.root)['Head']!;
    live(3, { action: 'DEFEATED' });
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) {
      live(0.2, {});
      const low = lowest(view.root);
      seen.push(low['Head']!);
      for (const foot of ['FootL', 'FootR'])
        expect(low[foot], `${foot} ${i}`).toBeGreaterThan(-0.09);
    }
    // Lying, on its hands and knees, on one knee, standing: never down again on the way.
    expect(seen[0]).toBeLessThan(0.4);
    expect(seen[3]).toBeGreaterThan(0.6);
    expect(seen[3]).toBeLessThan(1);
    expect(seen.at(-1)).toBeGreaterThan(1.5);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThan(seen[i - 1]! - 0.02);
    live(3, { action: 'DEFEATED' });
    live(0.8, { action: 'BLOCK' });
    expect(head()).toBeGreaterThan(1.3);
    // Felled and up again before it lay: it only straightens.
    live(0.5, { action: 'DEFEATED' });
    live(0.4, {});
    expect(head()).toBeGreaterThan(1.3);
  });

  it('lies with its hands on the ground, not in it, however that rises and it breathes', () => {
    // A bank with a step in it, as beside the path: the ground under a hand is not the slope.
    const rough = (x: number, z: number) =>
      bank(x, z) + 0.12 * MathUtils.smoothstep(Math.hypot(x, z), 0.5, 0.9);
    standOn(rough);
    onTestFinished(() => standOn(bank));
    const { view, live } = stand(rigs.player);
    live(1, {});
    live(2.4, { action: 'DEFEATED' });
    const [p, was] = [new Vector3(), new Map<string, Vector3>()];
    for (let i = 0; i < 40; i++) {
      live(0.1, { action: 'DEFEATED' });
      for (const name of ['HandL', 'HandR', 'Middle2L', 'Middle2R']) {
        view.body.getObjectByName(name)!.getWorldPosition(p);
        const high = p.y - rough(p.x, p.z);
        expect(high, `${name} at ${i}`).toBeGreaterThan(0.045);
        expect(high, `${name} at ${i}`).toBeLessThan(0.12);
        // They do not go up and down with the back.
        const first = was.get(name) ?? p.clone();
        was.set(name, first);
        expect(p.distanceTo(first), `${name} at ${i}`).toBeLessThan(0.05);
      }
    }
  });

  // (The skin as it is drawn: the joints in it say nothing of how thick a hand is.)
  it.each([
    ['level ground', () => 0, 0.01],
    ['a bank', bank, 0.04],
  ] as const)('lies with the edge of each drawn hand on %s', (_, ground, over) => {
    standOn(ground);
    onTestFinished(() => standOn(bank));
    const { view, live } = stand(rigs.player);
    live(1, {});
    live(3, { action: 'DEFEATED' });
    for (let i = 0; i < 3; i++) {
      live(1, { action: 'DEFEATED' });
      const low = Object.entries(lowest(view.body, ground));
      for (const side of ['L', 'R']) {
        const hand = low.filter(([part]) => /^(Hand|Thumb|Index|Middle|Ring|Pinky)/.test(part));
        const least = Math.min(...hand.filter(([part]) => part.endsWith(side)).map(([, v]) => v));
        expect(least, `${side} at ${i}`).toBeGreaterThan(-0.015);
        expect(least, `${side} at ${i}`).toBeLessThan(over);
      }
    }
  });

  it('lies and sits on the ground with a shade under all of it, and breathes', () => {
    const { view, live } = stand(rigs.player);
    let shades!: InstancedMesh;
    view.root.traverse((o) => {
      if ((o as InstancedMesh).isInstancedMesh) shades = o as InstancedMesh;
    });
    const under = () => {
      const m = new Matrix4();
      shades.getMatrixAt(5, m);
      const hips = view.body.getObjectByName('Hips')!.getWorldPosition(new Vector3());
      const at = new Vector3().setFromMatrixPosition(m);
      return { dark: shades.instanceColor!.getX(5), off: Math.hypot(at.x - hips.x, at.z - hips.z) };
    };
    live(1, {});
    expect(under().dark).toBe(0);
    live(3, { action: 'DEFEATED' });
    // The game's own shade lies under it too, and the two darken each other: with 7 % of the light left
    // it lay on a black hole in the grass, and so did its blood (#310). About half is a shade.
    const own = view.footprint({ x: 0, z: 0, ground: 0, radius: 0, height: 0 });
    const left = (1 - under().dark) * (1 - own.shown! * contactShadowStrength(own.height, 0));
    expect(left, 'the light left under a body').toBeLessThan(0.6);
    expect(left, 'the light left under a body').toBeGreaterThan(0.4);
    const seat = view.body.getObjectByName('Hips')!.getWorldPosition(new Vector3());
    expect(Math.hypot(own.x - seat.x, own.z - seat.z)).toBeLessThan(0.5);
    // Its back rises and sinks, by a few centimetres, and it comes back to where it was.
    const chest = () => view.body.getObjectByName('Neck')!.getWorldPosition(new Vector3());
    const seen: Vector3[] = [];
    for (let i = 0; i < 36; i++) {
      live(0.1, { action: 'DEFEATED' });
      seen.push(chest());
    }
    const moves = Math.max(...seen.map((v) => v.distanceTo(seen[0]!)));
    expect(moves).toBeGreaterThan(0.012);
    expect(moves).toBeLessThan(0.06);
    expect(seen.at(-1)!.distanceTo(seen[0]!)).toBeLessThan(0.01);
    // The finger that stirs comes back too, after many breaths, and doesn't curl a bit more each time.
    const finger = () => {
      let found!: Object3D;
      view.body.traverse((o) => {
        if (/^Index2R$/.test(o.name)) found = o;
      });
      return found.quaternion.clone();
    };
    // (From where it lies still, not from the middle of a stir.)
    let before = finger();
    for (let i = 0; i < 40; i++) {
      live(0.1, { action: 'DEFEATED' });
      const next = finger();
      if (next.angleTo(before) < 1e-4) break;
      before = next;
    }
    const turns: number[] = [];
    for (let i = 0; i < 224; i++) {
      live(0.1, { action: 'DEFEATED' });
      turns.push(finger().angleTo(before));
    }
    expect(Math.max(...turns)).toBeGreaterThan(0.1);
    expect(Math.max(...turns)).toBeLessThan(0.45);
    expect(Math.min(...turns.slice(-30))).toBeLessThan(0.02);
    view.root.position.add(new Vector3(12, 3, 0));
    live(0.3, {});
    expect(under().dark).toBeGreaterThan(0.5);
    live(2.5, {});
    expect(under().dark).toBe(0);
  });

  it('at camp it wakes sitting, looks up, and stands; at once if it must', () => {
    const { view, live } = stand(rigs.player);
    live(3, { action: 'DEFEATED' });
    view.root.position.add(new Vector3(12, 3, 0));
    live(0.3, {});
    const sat = lowest(view.root);
    expect(sat['Head']).toBeGreaterThan(0.5);
    expect(sat['Head']).toBeLessThan(0.95);
    expect(sat['Hips']).toBeLessThan(0.12);
    let was = sat['Head']!;
    for (let i = 0; i < 12; i++) {
      live(0.2, {});
      const low = lowest(view.root);
      for (const foot of ['FootL', 'FootR'])
        expect(low[foot], `${foot} ${i}`).toBeGreaterThan(-0.09);
      expect(low['Head']).toBeGreaterThan(was - 0.06);
      was = low['Head']!;
    }
    expect(was).toBeGreaterThan(1.4);
    live(3, { action: 'DEFEATED' });
    view.root.position.add(new Vector3(12, 3, 0));
    live(1, { speed: 1.5 });
    expect(lowest(view.root)['Head']).toBeGreaterThan(1.35);
  });

  it('stands about with its arms hanging, and a stick hanging from its hand off the ground', () => {
    const { view, live } = stand(rigs.player);
    const stick = new Mesh(new BoxGeometry(0.05, 0.9, 0.05).translate(0, 0.38, 0));
    stick.name = 'held-item';
    stick.rotation.x = Math.PI / 2;
    const hand = view.body.getObjectByName('HandR')!;
    stick.scale.divideScalar(hand.getWorldScale(new Vector3()).x);
    hand.add(stick);
    live(2, {});
    const at = (name: string) => view.body.getObjectByName(name)!.getWorldPosition(new Vector3());
    const down = new Vector3(0, -1, 0);
    for (const side of ['L', 'R']) {
      const arm = at(`Hand${side}`).sub(at(`UpperArm${side}`));
      expect(arm.angleTo(down), side).toBeLessThan(0.32);
    }
    const ends = [-0.07, 0.83].map((y) => stick.localToWorld(new Vector3(0, y, 0)));
    const low = Math.min(...ends.map((p) => p.y - bank(p.x, p.z)));
    expect(low).toBeGreaterThan(0.02);
    // It was held out level, like a tray.
    expect(Math.abs(ends[1]!.y - ends[0]!.y)).toBeGreaterThan(0.35);
    // Walking off, the arms are the gait's again.
    live(0.6, { speed: 1.5 });
    expect(at('HandR').distanceTo(at('Hips'))).toBeGreaterThan(0.2);
  });

  it.each([
    ['60', 1 / 60],
    ['30', 1 / 30],
    ['20', 1 / 20],
    ['10', 0.1],
    ['4', 0.25],
  ])('it is up in the same time at %s pictures a second, and in half that if it walks', (_, dt) => {
    const up = (input: object) => {
      const { view, live } = stand(rigs.player);
      live(3, { action: 'DEFEATED' });
      let t = 0;
      // (Its head goes up and down between 1.41 and 1.46 m as it walks.)
      while (t < 4 && lowest(view.root)['Head']! < 1.4) {
        live(dt, input, dt);
        t += dt;
      }
      return t;
    };
    expect(up({})).toBeLessThan(1.8);
    expect(up({ speed: 1.5 })).toBeLessThan(0.9);
  });

  it.each([
    ['60', 1 / 60],
    ['30', 1 / 30],
    ['20', 1 / 20],
    ['10', 0.1],
  ])(
    'is never in the ground on its way up, nor over it after, at %s pictures a second',
    (_, dt) => {
      const { view, live } = stand(rigs.player);
      live(1, {}, dt);
      const stood = lowest(view.root)['Head']!;
      live(3, { action: 'DEFEATED' }, dt);
      const lay = lowest(view.root)['Hips']!;
      for (let t = 0; t < 0.3; t += dt) {
        live(dt, {}, dt);
        // (It went 36 cm down, and hung in the air for seconds after.)
        expect(lowest(view.root)['Hips']!).toBeGreaterThan(lay - 0.03);
      }
      live(2, {}, dt);
      expect(Math.abs(lowest(view.root)['Head']! - stood)).toBeLessThan(0.02);
    },
  );

  it.each([
    ['60', 1 / 60],
    ['30', 1 / 30],
    ['20', 1 / 20],
    ['10', 0.1],
  ])('a jog has its feet back soon after a hard turn, at %s pictures a second', (_, dt) => {
    for (const deg of [90, 180])
      for (const from of [1.6, 1.8, 2, 2.1]) {
        const { view, live } = stand(rigs.player);
        const root = view.root.parent!;
        live(from, { speed: 2.8 }, dt);
        const at = (name: string) =>
          view.body.getObjectByName(name)!.getWorldPosition(new Vector3());
        let yaw = 0;
        let far = 0;
        for (let t = 0; t < 3; t += dt) {
          yaw = Math.min(MathUtils.degToRad(deg), yaw + 12.5 * dt);
          root.rotation.y = yaw;
          root.position.x -= Math.sin(yaw) * 2.8 * dt;
          root.position.z += (1 - Math.cos(yaw)) * 2.8 * dt;
          root.position.y = bank(root.position.x, root.position.z) + 0.02;
          live(dt, { speed: 2.8 }, dt);
          if (t < 2) continue;
          for (const side of ['L', 'R'])
            far = Math.max(
              far,
              at(`Foot${side}`)
                .sub(at(`UpperLeg${side}`))
                .setY(0)
                .length(),
            );
        }
        // (One was left 2 m behind, on a leg drawn out straight, for as long as it ran.)
        expect(far, `${deg} degrees after ${from} s`).toBeLessThan(0.65);
      }
  });

  it.each(['player', 'hollowed'] as const)('one %s fades, and no other does with it', (who) => {
    const [near, far] = [stand(rigs[who]).view, stand(rigs[who]).view];
    const drawn = (v: CharacterView) => {
      v.setAppearance(DEFAULT_APPEARANCE);
      const body = v.body.getObjectByName({ player: 'TrialPlayer', hollowed: 'NewHollowed' }[who]);
      return (body as Mesh).material as Material;
    };
    const [a, b] = [drawn(near), drawn(far)];
    near.setOpacity(0.3);
    expect(a.opacity).toBeCloseTo(0.3);
    expect(b.opacity).toBe(1);
    expect(b.transparent).toBe(false);
    near.setOpacity(1);
    expect(a.customProgramCacheKey()).toBe(b.customProgramCacheKey());
  });

  it.each(['player', 'hollowed'] as const)('a %s that fades takes its shade along', (who) => {
    const { view, live } = stand(rigs[who]);
    const dark = () => {
      live(DT, {});
      let sum = 0;
      view.body.traverse((o) => {
        const m = o as InstancedMesh;
        if (m.isInstancedMesh && m.instanceColor) sum += (m.instanceColor.array[0] ?? 0) as number;
      });
      return sum;
    };
    live(0.5, {});
    const whole = dark();
    expect(whole).toBeGreaterThan(0.3);
    view.setOpacity(0.3);
    expect(dark() / whole).toBeCloseTo(0.3, 1);
    view.setOpacity(1);
    expect(dark() / whole).toBeCloseTo(1, 1);
  });

  it('the player and the Hollowed are drawn by one program', () => {
    const paint = { color: new Texture(), relief: new Texture() };
    const [player, hollowed] = [{ rim: 1, roughness: 0.92 }, {}].map((o) => {
      const m = paintedMaterial(paint, o);
      const { vertexShader, fragmentShader } = ShaderLib.standard;
      const shader = { uniforms: {}, vertexShader, fragmentShader };
      m.onBeforeCompile(shader as never, null as never);
      return { key: m.customProgramCacheKey(), ...shader };
    });
    expect(player!.key).toBe(hollowed!.key);
    expect(player!.fragmentShader).toBe(hollowed!.fragmentShader);
    expect(player!.vertexShader).toBe(hollowed!.vertexShader);
    expect(player!.uniforms).toMatchObject({ ltEdge: { value: 1 } });
    expect(hollowed!.uniforms).toMatchObject({ ltEdge: { value: 0.8 } });
  });

  it('a blow is posed as the combat clips have it, whatever the body was doing', () => {
    const [mine, own] = [stand(rigs.player), stand(theirs)];
    for (const s of [mine, own]) {
      s.live(1, { speed: 2 });
      s.live(0.35, { action: 'LIGHT_ATTACK' });
    }
    const fist = (v: CharacterView) =>
      new Vector3().setFromMatrixPosition(v.body.getObjectByName('HandR')!.matrixWorld);
    expect(mine.view.combatLayer.weight).toBeGreaterThan(0.9);
    expect(fist(mine.view).distanceTo(fist(own.view))).toBeLessThan(0.05);
  });

  it('its left hand closes round the flashlight, and hangs open without it', () => {
    const { view, live } = stand(rigs.player);
    const left = view.body.getObjectByName('HandL')!;
    let mesh: SkinnedMesh | null = null;
    view.body.traverse((o) => {
      const own = o as SkinnedMesh;
      if (own.isSkinnedMesh && !own.name.startsWith('old-')) mesh = own;
    });
    const { skeleton } = mesh!;
    /** How far a bone of the hand is turned from its open pose, as drawn (degrees). */
    const bent = (name: string) => {
      skeleton.update();
      const of = (n: string) => {
        const i = skeleton.bones.findIndex((b) => b.name === n);
        const drawn = new Matrix4().fromArray(skeleton.boneMatrices as Float32Array, i * 16);
        return new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(drawn));
      };
      return (of(name).angleTo(of(`Hand${name.at(-1)}`)) * 180) / Math.PI;
    };
    const fingers = ['Index4', 'Middle4', 'Ring4', 'Pinky4', 'Thumb4'];
    const light = new Object3D();
    light.name = 'flashlight';
    live(0.5, {});
    for (const f of fingers) expect(bent(`${f}L`), f).toBeLessThan(0.7 * bent(`${f}R`));
    left.add(light);
    for (const speed of [0, 2, 5]) {
      live(0.5, { speed });
      for (const f of fingers) expect(bent(`${f}L`), f).toBeCloseTo(bent(`${f}R`), 0);
    }
    light.removeFromParent();
    live(0.5, {});
    for (const f of fingers) expect(bent(`${f}L`), f).toBeLessThan(0.7 * bent(`${f}R`));
  });

  // The game's own order: the clips, then the hold, and only then the pass over the whole scene.
  it.each([
    ['standing', {}, {}],
    ['walking', { mode: 'WALK', speed: 1.5 }, {}],
    ['crouched', { mode: 'CROUCH' }, {}],
    ['sneaking', { mode: 'CROUCH', speed: 1 }, {}],
    ['struck', {}, { action: 'STAGGER' }],
    ['blocking', {}, { action: 'BLOCK' }],
    ['down', {}, { action: 'DEFEATED' }],
    ['struck in a crouch', { mode: 'CROUCH' }, { action: 'STAGGER' }],
  ])('%s, the light switched off leaves the arm to the clips', (_, input, then) => {
    const own = stand(rigs.player);
    const mine = stand(rigs.player); // (last: the trial's grip asks the newest about its arm)
    const hold = new FlashlightHold(createFlashlightModel(8));
    // (The other has one that was never on: it hangs further out than an empty hand.)
    const dark = new Object3D();
    dark.name = 'flashlight';
    own.view.body.getObjectByName('HandR')!.add(dark);
    const at = (v: CharacterView, bone: string) =>
      new Vector3().setFromMatrixPosition(v.body.getObjectByName(bone)!.matrixWorld);
    const apart: number[] = [];
    let [highest, highestLit] = [0, 0];
    for (let t = 0; t < 3; t += DT) {
      now += DT * 1000;
      const lit = t < 1;
      const does = { mode: 'IDLE', speed: 0, vy: 0, action: 'NONE', ...input };
      if (t >= 1) Object.assign(does, then);
      for (const { view } of [mine, own]) view.update(does as never, DT);
      hold.bind(mine.view.root.children[0]!);
      hold.model.setGlow(lit ? 1 : 0);
      hold.update(new Vector3(0, -0.1, -1).normalize(), 0, lit, DT, new Vector3(), new Vector3());
      for (const { view } of [mine, own]) view.root.parent!.updateMatrixWorld(true);
      const [hand, free] = [at(mine.view, 'HandR'), at(own.view, 'HandR')];
      if (lit) highestLit = Math.max(highestLit, hand.y);
      else highest = Math.max(highest, hand.y - Math.max(free.y, highestLit));
      if (t > 2)
        apart.push(hand.distanceTo(free), at(mine.view, 'Head').distanceTo(at(own.view, 'Head')));
    }
    // On its way it is never higher than both where it was and where it goes, and it gets there.
    expect(highest).toBeLessThan(0.03);
    expect(Math.max(...apart)).toBeLessThan(0.01);
  });

  it('blocks with the weapon hand up before its chest, and the other behind it', () => {
    const { view, live } = stand(rigs.player);
    live(1, { action: 'BLOCK' });
    const at = (bone: string) =>
      new Vector3().setFromMatrixPosition(view.body.getObjectByName(bone)!.matrixWorld);
    const chest = at('Chest');
    for (const hand of ['HandL', 'HandR']) {
      expect(at(hand).y - bank(0, 0)).toBeGreaterThan(1.05);
      // It faces down -z.
      expect(chest.z - at(hand).z).toBeGreaterThan(0.2);
      expect(Math.abs(at(hand).x - chest.x)).toBeLessThan(0.3);
    }
    // What the fist holds goes up, and across.
    const holds = at('Index2R').sub(at('Pinky2R')).normalize();
    expect(holds.y).toBeGreaterThan(0.5);
    expect(holds.x).toBeLessThan(-0.3);
  });

  it('the light in its one eye is there at night, and goes out when it goes down', () => {
    const { view, live } = stand(rigs.hollowed);
    const eyes = () => {
      const seen: boolean[] = [];
      view.body.traverse((o) => o.name === 'cold-eye' && seen.push(o.visible));
      return seen;
    };
    shineCold(light, 0);
    live(0.2, {});
    expect(eyes()).toEqual([true]);
    // Sized for how far off it is, it stays where it was: in the face.
    const eye = view.body.getObjectByName('cold-eye') as Mesh;
    const at = () => new Vector3().setFromMatrixPosition(eye.matrixWorld);
    const was = at();
    const camera = new PerspectiveCamera();
    camera.position.set(0, 2, -9);
    camera.updateMatrixWorld();
    eye.onBeforeRender(...([null, null, camera] as unknown as Parameters<Mesh['onBeforeRender']>));
    expect(at().distanceTo(was)).toBeLessThan(1e-6);
    const head = view.body.getObjectByName('Head')!.getWorldPosition(new Vector3());
    expect(was.distanceTo(head)).toBeLessThan(0.3);
    // Near by, its own surface shines there, and the point of light is out of the way.
    const body = view.body.getObjectByName('NewHollowed') as Mesh;
    const draw = (o: Mesh) =>
      o.onBeforeRender(...([null, null, camera] as unknown as Parameters<Mesh['onBeforeRender']>));
    camera.position.copy(was).add(new Vector3(0, 0, -1.5));
    camera.updateMatrixWorld();
    draw(body);
    draw(eye);
    expect(COLD_SHINE.eyes[0].distanceTo(was)).toBeLessThan(1e-6);
    expect(COLD_SHINE.color.g).toBeGreaterThan(0.5);
    expect(new Vector3().setFromMatrixScale(eye.matrixWorld).x).toBeLessThan(1e-4);
    live(1, { action: 'DEFEATED' });
    expect(eyes()).toEqual([false]);
    draw(body);
    expect(COLD_SHINE.color.g).toBe(0);
    live(1, { action: 'DEFEATED' });
    expect(eyes()).toEqual([false]);
    live(1, {});
    shineCold(light, 1);
    live(0.1, {});
    expect(eyes()).toEqual([false]);
  });

  it('the light in its eyes comes up through dusk, never from one frame to the next', () => {
    const { view, live } = stand(rigs.hollowed);
    live(0.1, {});
    const eye = view.body.getObjectByName('cold-eye') as Mesh<BufferGeometry, MeshBasicMaterial>;
    rises((daylight) => {
      shineCold(light, daylight);
      view.root.updateMatrixWorld(true);
      return eye.visible ? eye.material.color.r : 0;
    });
  });

  describe('the arm with the flashlight', () => {
    const models = {
      get: (id: string | undefined) =>
        id && {
          object: new Mesh(new BoxGeometry(0.03, 0.6, 0.03), new MeshBasicMaterial()),
          hold: { along: [0, 1, 0], at: [0, -0.2, 0] },
          length: 0.5,
        },
    } as unknown as HeldModels;

    /** The player with the flashlight on, and another one dressed after them who stands arms out. */
    function play(drawnFirst = true) {
      const own = stand(rigs.player);
      // (The game draws a body, or warms its shaders up, before the first time it moves.)
      if (drawnFirst) own.view.root.parent!.updateMatrixWorld(true);
      const hand = new HeldItem(models);
      const hold = new FlashlightHold(createFlashlightModel(8));
      const other = stand(rigs.player, 5);
      other.view.body.getObjectByName('UpperArmR')!.rotateZ(1.5);
      other.view.body.updateMatrixWorld(true);
      const { view } = own;
      const at = (name: string) => view.body.getObjectByName(name)!.getWorldPosition(new Vector3());
      return {
        go(seconds: number, item?: string, input: Parameters<typeof own.live>[1] = {}, on = true) {
          for (let t = 0; t < seconds; t += DT) {
            own.live(DT, input);
            hand.show(view.body, item);
            hand.update();
            hold.bind(view.root.children[0]!, hand.shown ? 'L' : 'R');
            hold.model.setGlow(on ? 1 : 0);
            hold.update(
              new Vector3(0, -0.1, -1).normalize(),
              0,
              on,
              DT,
              new Vector3(),
              new Vector3(),
            );
          }
        },
        /** Which way each half of an arm goes. */
        arm: (side: 'L' | 'R') => [
          at(`LowerArm${side}`)
            .sub(at(`UpperArm${side}`))
            .normalize(),
          at(`Hand${side}`)
            .sub(at(`LowerArm${side}`))
            .normalize(),
        ],
      };
    }
    /** (It breathes: that moves an arm by a degree or two.) */
    const same = (a: Vector3[], b: Vector3[]) =>
      a.forEach((way, i) => expect(way.angleTo(b[i]!)).toBeLessThan(0.1));

    it('is the same whether or not the body was drawn before it first moved', () => {
      const [early, late] = [play(), play(false)];
      for (const who of [early, late]) who.go(1.5, undefined, { speed: 1.4 });
      same(early.arm('R'), late.arm('R'));
      same(early.arm('L'), late.arm('L'));
    });

    it('is held as at the start after waking at camp with empty hands', () => {
      const [bare, woken] = [play(), play()];
      bare.go(1.5);
      expect(bare.arm('R')[0]!.y).toBeLessThan(-0.8);
      woken.go(1, 'stick');
      woken.go(2, 'stick', { action: 'DEFEATED' });
      woken.go(4);
      same(woken.arm('R'), bare.arm('R'));
      // And walked, and with the light switched off and on.
      for (const who of [bare, woken]) {
        who.go(1.5, undefined, { speed: 1.4 });
        who.go(1, undefined, {}, false);
        who.go(1);
      }
      same(woken.arm('R'), bare.arm('R'));
    });

    it('is held as at the start once the weapon is put away', () => {
      const [bare, freed] = [play(), play()];
      bare.go(1.5);
      freed.go(1.5, 'stick');
      expect(freed.arm('L')[0]!.y).toBeLessThan(-0.8);
      freed.go(1.5);
      bare.go(1.5); // (as long: the arm moves with its breath, and that in time with it)
      same(freed.arm('R'), bare.arm('R'));
    });
  });
});
