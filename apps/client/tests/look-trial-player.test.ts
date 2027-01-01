import { readFileSync } from 'node:fs';
import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { DEFAULT_MOVEMENT, turnTowards } from '@fch/sim';
import { MathUtils, MeshBasicMaterial, Object3D, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { aimLight } from '../src/characters/flashlight-aim';
import { FlashlightHold, HOLD_TUNING } from '../src/characters/flashlight-hold';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel, FLASHLIGHT_LENGTH } from '../src/engine/lighting/flashlight-model';
import { readBody } from '../src/scenes/look-trial/body';
import { Carriage } from '../src/scenes/look-trial/carriage';
import { followFights } from '../src/scenes/look-trial/fighting';
import { standOn } from '../src/scenes/look-trial/footing';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import {
  type BodyMesh,
  GRIP,
  looseEnds,
  skinOn,
  solesOf,
  trialClips,
} from '../src/scenes/look-trial/player';
import { LookTrial } from '../src/scenes/look-trial/look-trial';
import { intoTheTrousers, seatThroughShirt } from './fixtures/seat-through-shirt';
import { loadRealRig } from './fixtures/real-rig';

/** What it walks on: the trial's own ground, or a test's. */
let ground: (x: number, z: number) => number = drawnHeight;
/** The rates that every movement has to hold at: a phone in its slow state is down to 20 (pictures a second). */
const RATES = [60, 30, 20, 10] as const;
let DT = 1 / 60;
/** How far an end of a sole may come up again on its way down (m), and half as much more at 10 a second. */
const HOPS = 0.03;
const SIDES = ['L', 'R'] as const;

interface Seen {
  at: number;
  /** Where the rules have it. */
  root: { x: number; z: number };
  /** Per foot: where its ball is, and how high over the drawn ground. */
  feet: { x: number; z: number; y: number }[];
  /** Per foot: its heel, likewise. */
  heels: { x: number; z: number; y: number }[];
  /** How far a foot on the ground is from under its own hip, at most; and the back's lean (degrees). */
  reach: number;
  lean: number;
  /** How near the lines down the middle of the two shins come to each other. */
  shins: number;
  /** How far the flashlight and the hand that holds it are clear of the hips and thighs. */
  torch: number;
  /** The hand with the flashlight and its elbow: ahead of the middle of the chest, and out to its right. */
  hand: { ahead: number; right: number };
  elbow: { ahead: number; right: number };
  /** How far out that arm's shoulder is. */
  shoulder: number;
  /** Whether the chest faces the camera, and has that hand behind it from there. */
  hidden: boolean;
  /** How far the chest is turned from where the player looks (degrees). */
  trails: number;
  /** Where the light leaves it, from the character's own place and the way that faces. */
  lens: Vector3;
  /** How high the hand with the flashlight is over the ground. */
  fist: number;
  /** How far that wrist is bent: the hand's line, to its middle knuckle, against the forearm's (degrees). */
  wrist: number;
  /** How far the light goes from where it is aimed (degrees). */
  strays: number;
  knee: number;
  hips: number;
  top: number;
  /** How far the pack has come off the back. */
  pack: number;
  /** Whether its feet have left their clips for the quick steps of a hard turn. */
  scurries: boolean;
  /** Which way the hips, the chest and the head face (radians). */
  faces: Record<'hips' | 'chest' | 'head', number>;
}

/** Measures, on the sculpt as it is drawn, from the flashlight and its hand to the hips and thighs. */
function clearance(mesh: BodyMesh, light: FlashlightHold, side: 'L' | 'R'): () => number {
  const { geometry, skeleton } = mesh;
  const names = skeleton.bones.map((bone) => bone.name.replace('.', ''));
  const [position, normal, joint, weight] = ['position', 'normal', 'skinIndex', 'skinWeight'].map(
    (name) => geometry.getAttribute(name),
  );
  const most = (i: number) => {
    const w = [0, 1, 2, 3].map((k) => weight!.getComponent(i, k));
    return names[joint!.getComponent(i, w.indexOf(Math.max(...w)))]!;
  };
  // The lighter model's points are near enough to each other, and of the cloth only its outside.
  const { full, far } = geometry.userData as { full: number; far: number };
  const all = [...new Set(geometry.index!.array.slice(full, full + far))];
  const legs = all.filter((i) => {
    if (!/^(Hips|UpperLeg|Hem|Abdomen|Torso|Chest|Pack)/.test(most(i))) return false;
    const [x, z] = [position!.getX(i), position!.getZ(i)];
    const middle = position!.getY(i) < 0.88 ? Math.sign(x) * 0.1 : 0;
    return (x - middle) * normal!.getX(i) + z * normal!.getZ(i) > 0.2 * Math.hypot(x - middle, z);
  });
  const digits = new RegExp(`^(Hand|Index|Middle|Ring|Pinky|Thumb)\\d?${side}$`);
  const hand = all.filter((i) => digits.test(most(i)));
  const drawn = (i: number, of: 0 | 1, out: number[]) => {
    const p = of ? normal! : position!;
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const at = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = weight!.getComponent(i, k);
      const m = joint!.getComponent(i, k) * 16;
      const e = skeleton.boneMatrices!;
      if (w)
        for (const c of [0, 1, 2])
          at[c]! +=
            w * (e[m + c]! * x + e[m + 4 + c]! * y + e[m + 8 + c]! * z + (of ? 0 : e[m + 12 + c]!));
    }
    out.push(...at);
  };
  return () => {
    skeleton.update();
    const [skin, out, of] = [[], [], []] as number[][];
    for (const i of legs) {
      drawn(i, 0, skin!);
      drawn(i, 1, out!);
    }
    // The barrel is 14 mm thick to its middle, the head 21.
    const points: [number[], number][] = [0, 0.2, 0.4, 0.6, 0.8, 1].map((k) => [
      light.model.root.localToWorld(new Vector3(0, FLASHLIGHT_LENGTH * k, 0)).toArray(),
      k > 0.7 ? 0.021 : 0.014,
    ]);
    hand.forEach((i, k) => {
      if (k % 5) return;
      of!.length = 0;
      drawn(i, 0, of!);
      points.push([[...of!], 0]);
    });
    let least = 1;
    for (const [[x, y, z], thick] of points as [[number, number, number], number][]) {
      const nearest: { d: number; faces: number }[] = [];
      for (let i = 0; i < skin!.length; i += 3) {
        const [a, b, c] = [x - skin![i]!, y - skin![i + 1]!, z - skin![i + 2]!];
        const d = a * a + b * b + c * c;
        if (nearest.length === 5 && d >= nearest[4]!.d) continue;
        const faces = (a * out![i]! + b * out![i + 1]! + c * out![i + 2]!) / Math.sqrt(d);
        nearest.push({ d, faces });
        nearest.sort((p, q) => p.d - q.d).splice(5);
      }
      // Behind the skin nearest to it is inside the body: the nearest five points of it, together.
      // (By one alone, a hand beside the corner of a hem is inside: the skin there faces across.)
      const near = nearest[0]!.d;
      let side =
        nearest.reduce((sum, { faces }) => sum + faces, 0) / nearest.length < -0.1 ? -1 : 1;
      // (Nor is anything inside so far from all skin: the body is some 25 cm through.)
      if (near > 0.14 ** 2) side = 1;
      least = Math.min(least, side * Math.sqrt(near) - thick);
    }
    return least;
  };
}

/** Measures, on the sculpt as it is drawn, how far the trousers' lower legs are off the ground (m). */
function legsOff(mesh: BodyMesh): () => number {
  const { geometry, skeleton } = mesh;
  const joint = geometry.getAttribute('skinIndex');
  const weight = geometry.getAttribute('skinWeight');
  const { full, far } = geometry.userData as { full: number; far: number };
  const legs = [...new Set(geometry.index!.array.slice(full, full + far))].filter((i) => {
    let own = 0;
    for (let k = 0; k < 4; k++)
      if (/^LowerLeg/.test(skeleton.bones[joint.getComponent(i, k)]!.name))
        own += weight.getComponent(i, k);
    // (Down to the boot: there the trousers lie on it.)
    return own > 0.6 && geometry.getAttribute('position').getY(i) > 0.14;
  });
  const v = new Vector3();
  return () => {
    skeleton.update();
    let least = 1;
    for (const i of legs) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      least = Math.min(least, v.y - ground(v.x, v.z));
    }
    return least;
  };
}

/** Which way that faces whose right and left side lie along `to`. */
const crosswise = (to: Vector3) => Math.atan2(-to.z, to.x);
const along = (e: readonly number[]) => [e[8]!, e[10]!] as const;

/** The game's own rig and the trial's clips: the same for every run, and a quarter of each one's time. */
let made: ReturnType<typeof make> | undefined;
async function make() {
  const rig = await loadRealRig('FEMININE');
  return { rig, clips: trialClips(rig) };
}

/** The trial's player, led about as the rules would: `lead` says how fast and which way at a time. */
async function led(
  seconds: number,
  mode: LocomotionInput['mode'] | ((t: number) => LocomotionInput['mode']),
  lead: (t: number) => { speed: number; yaw: number; way?: number; gait?: number },
  /** From when on to measure `torch`, which takes its time. */
  torchFrom = Infinity,
  /** Which way the player looks: with the light on, a standing body comes round to that (ADR 0092). */
  look: ((t: number) => number) | null = null,
  lit: (t: number) => boolean = () => true,
  /** Which hand has the flashlight. (The game puts it in the left, for the right one to strike.) */
  hand: 'L' | 'R' = 'R',
  drawn?: (body: BodyMesh) => void,
): Promise<Seen[]> {
  const { rig, clips } = await (made ??= make());
  const source = clone(rig.source);
  source.updateMatrixWorld(true);
  looseEnds(source);
  // The top of the sculpt's hair, on the head bone.
  const file = readFileSync(new URL('../src/scenes/look-trial/body.bin', import.meta.url));
  const body = readBody(new Uint8Array(file).buffer);
  const position = body.geometry.getAttribute('position');
  const crown: Vector3[] = [];
  for (let i = 0; i < position.count; i++)
    if (position.getY(i) > 1.62)
      crown.push(
        source
          .getObjectByName('Head')!
          .worldToLocal(new Vector3().fromBufferAttribute(position, i)),
      );
  const soles = solesOf(source);
  let now = 0;
  const carriage = new Carriage(soles, () => now);
  source.add(skinOn(source, body, new MeshBasicMaterial()));
  source.children.unshift(carriage);
  carriage.parent = source;
  const view = new CharacterView(PLAYER_RIGS.FEMININE, source, clips);
  view.groundAt = ground;
  // (A `PlayerView` holds it in a root of its own.)
  followFights(new Object3D().add(view.root), () => view);
  view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'FEMININE' });
  const bones = new Map<string, Object3D>();
  const bone = (name: string) => {
    const own = bones.get(name) ?? view.root.getObjectByName(name)!;
    bones.set(name, own);
    return own;
  };
  const v = new Vector3();
  const lens = new Vector3();
  const light = new FlashlightHold(createFlashlightModel(8));
  const clear = clearance(view.root.getObjectByName('TrialPlayer') as BodyMesh, light, hand);
  const worn = bone('Chest').worldToLocal(bone('Pack').getWorldPosition(new Vector3()));
  const carried = bone('Carriage') as Carriage;
  const seen: Seen[] = [];
  let [x, z] = [0, -3];
  let yaw = lead(0).yaw;
  for (now = 0; now < seconds; now += DT) {
    const { speed, yaw: goes, way, gait = speed } = lead(now);
    // The rules' own turn: to the way it walks, or slower to where the player looks.
    if (speed || !look) yaw = turnTowards(yaw, goes, DEFAULT_MOVEMENT.turnRate * DT);
    else if (lit(now)) yaw = turnTowards(yaw, look(now), DEFAULT_MOVEMENT.lookTurnRate * DT);
    const looks = look ? look(now) : yaw;
    x -= Math.sin(way ?? yaw) * speed * DT;
    z -= Math.cos(way ?? yaw) * speed * DT;
    const own = ground(x, z);
    view.root.position.set(x, own, z);
    view.root.rotation.y = yaw;
    const does = typeof mode === 'function' ? mode(now) : mode;
    view.update({ mode: does === 'WALK' && gait < 0.2 ? 'IDLE' : does, speed: gait, vy: 0 }, DT);
    // (No pass over the matrices here: the game makes none, and the hold has to do without.)
    light.bind(view.root.children[0]!, hand);
    light.model.setGlow(lit(now) ? 1 : 0); // as the game's own does
    // As the game aims it: the way the body faces, as low as what is on the camera's line of sight.
    const toward = new Vector3(-Math.sin(looks), -0.1, -Math.cos(looks));
    const eye = new Vector3(x, own + 2, z).addScaledVector(toward, -3.4);
    const point = eye.clone().addScaledVector(toward, 20);
    LookTrial.prototype.aimBeam.call(null as never, eye, { x, y: own, z }, point, 1);
    if (!now) lens.set(x, own + 1, z);
    const aim = aimLight(point, lens, { x, y: own, z }, yaw, false, new Vector3());
    const beam = new Vector3();
    light.update(aim, yaw, lit(now), DT, lens, beam);
    view.root.updateMatrixWorld(true); // the scene's own pass, after the flashlight's
    drawn?.(view.root.getObjectByName('TrialPlayer') as BodyMesh);
    const at = (name: string, out = new Vector3()) =>
      out.setFromMatrixPosition(bone(name).matrixWorld);
    const sole = (end: 0 | 1) =>
      SIDES.map((side, i) => {
        v.copy(soles[i]![end]).applyMatrix4(bone(`Foot${side}`).matrixWorld);
        return { x: v.x, z: v.z, y: v.y - ground(v.x, v.z) };
      });
    const [left, right] = SIDES.map((side) => {
      const knee = at(`LowerLeg${side}`);
      const ankle = at(`Foot${side}`);
      return Array.from({ length: 13 }, (_, k) => knee.clone().lerp(ankle, k / 12));
    });
    const [from, across] = [at('UpperArmL'), at('UpperArmR')];
    const chest = from.clone().add(across).multiplyScalar(0.5);
    across.sub(from).setY(0).normalize();
    const front = new Vector3(across.z, 0, -across.x);
    const inBody = (name: string) => {
      const off = at(name).sub(chest);
      return { ahead: off.dot(front), right: off.dot(across) };
    };
    const sight = chest.clone().sub(eye).setY(0).normalize();
    const past = at(`Hand${hand}`).sub(chest).setY(0);
    const aside = Math.abs(past.x * sight.z - past.z * sight.x);
    const height = (name: string) => at(name, v).y - own;
    seen.push({
      at: now,
      root: { x, z },
      feet: sole(1),
      heels: sole(0),
      reach: Math.max(
        0,
        ...SIDES.map((side, i) =>
          Math.min(sole(0)[i]!.y, sole(1)[i]!.y) > 0.03
            ? 0
            : at(`Foot${side}`)
                .sub(at(`UpperLeg${side}`))
                .setY(0)
                .length(),
        ),
      ),
      lean: MathUtils.radToDeg(
        at('Neck')
          .sub(at('Hips'))
          .angleTo(new Vector3(0, 1, 0)),
      ),
      shins: Math.min(...left!.flatMap((a) => right!.map((b) => a.distanceTo(b)))),
      torch: now < torchFrom || seen.length % 2 ? 1 : clear(),
      hand: inBody(`Hand${hand}`),
      elbow: inBody(`LowerArm${hand}`),
      shoulder: inBody(`UpperArm${hand}`).right,
      hidden: front.dot(sight) < 0 && past.dot(sight) > 0 && aside < 0.2,
      trails: MathUtils.radToDeg(front.angleTo(toward.clone().setY(0))),
      lens: lens
        .clone()
        .sub(view.root.position)
        .applyAxisAngle(new Vector3(0, 1, 0), -yaw),
      fist: height(`Hand${hand}`),
      wrist: MathUtils.radToDeg(
        at(`Hand${hand}`)
          .sub(at(`LowerArm${hand}`))
          .angleTo(at(`Middle2${hand}`).sub(at(`Hand${hand}`))),
      ),
      strays: MathUtils.radToDeg(beam.angleTo(aim)),
      knee: Math.min(...SIDES.map((side) => height(`LowerLeg${side}`))),
      hips: height('Hips'),
      top: Math.max(...crown.map((c) => v.copy(c).applyMatrix4(bone('Head').matrixWorld).y)) - own,
      scurries: carried.scurries,
      faces: {
        hips: crosswise(at('UpperLegL').sub(at('UpperLegR'))),
        chest: crosswise(at('UpperArmL').sub(at('UpperArmR'))),
        head: Math.atan2(...along(bone('Head').matrixWorld.elements)),
      },
      pack: at('Pack', v).distanceTo(bone('Chest').localToWorld(worn.clone())),
    });
  }
  return seen;
}

/**
 * The limits the owner's side set for a hard turn on the move (#326), over what was seen from `from`
 * on: how many frames on end both feet are over 3 cm up, how far a foot on the ground is from under
 * its hip, how near the shins get (two calves in their trousers touch at 10 to 11 cm, from middle to
 * middle), and how much further over the body leans than in its steady gait (`usual`, degrees).
 */
function turned(seen: readonly Seen[], from: number, crouched: boolean, usual: number): string[] {
  const after = seen.filter((s) => s.at > from);
  let up = 0;
  let most = 0;
  // (In sixtieths of a second from the first such picture to the last; and further apart than those,
  // a foot may be as much further behind as body and hips go meanwhile: the body 1.5 m/s here, and the
  // hips swing on over it. For hard turns alone.)
  const long = Math.round(DT * 60);
  const goes = 2 * (DT - 1 / 60);
  for (const s of after) {
    const both = s.feet.every((foot, i) => Math.min(foot.y, s.heels[i]!.y) > 0.03);
    up = both ? up + (up ? long : 1) : 0;
    most = Math.max(most, up);
  }
  const reach = Math.max(...after.map((s) => s.reach));
  const split = Math.max(
    ...after.map(({ feet: [a, b], heels: [c, d] }) =>
      Math.hypot(a!.x + c!.x - b!.x - d!.x, a!.z + c!.z - b!.z - d!.z),
    ),
  );
  const shins = Math.min(...after.map((s) => s.shins));
  const lean = Math.max(...after.map((s) => s.lean)) - usual;
  return [
    most > Math.max(2, long + 1) && `both feet up for ${most} frames`,
    reach > (crouched ? 0.5 : 0.6) + goes && `a foot ${reach.toFixed(3)} m from under its hip`,
    // (The plain sneak's own is 0.7.)
    split / 2 > (crouched ? 0.85 : 1) + goes && `legs split ${(split / 2).toFixed(2)} m`,
    shins < 0.1 && `shins ${shins.toFixed(3)} m apart`,
    lean > 25 && `leans ${lean.toFixed(0)} degrees further`,
  ].filter((fault) => fault !== false);
}

/** The rules' own walk: the speed goes to where the stick points at 50 m/s², the body at 720°/s. */
function cornering(at: number, by: number, most: number) {
  let [vx, vz, last] = [0, 0, 0];
  return (t: number) => {
    const to = t < at ? 0 : by;
    const [ax, az] = [Math.sin(to) * most - vx, Math.cos(to) * most - vz];
    const much = Math.min(1, (50 * (t - last)) / Math.max(1e-6, Math.hypot(ax, az)));
    [vx, vz, last] = [vx + ax * much, vz + az * much, t];
    const yaw = Math.sign(by) * Math.min(Math.abs(by), Math.max(0, t - at) * 12.5);
    return { speed: Math.hypot(vx, vz), yaw, way: Math.atan2(vx, vz) };
  };
}

/** How many frames on end both feet are over 3 cm up, at most. */
function aloft(seen: readonly Seen[]): number {
  let [up, most] = [0, 0];
  for (const s of seen) {
    up = s.feet.every((foot, i) => Math.min(foot.y, s.heels[i]!.y) > 0.03) ? up + 1 : 0;
    most = Math.max(most, up);
  }
  return most;
}

describe("the look trial's player in motion", () => {
  const hold = { ...HOLD_TUNING };
  beforeAll(() => void Object.assign(HOLD_TUNING, GRIP));
  afterAll(() => void Object.assign(HOLD_TUNING, hold));

  it.each(RATES)(
    'sets a foot down and leaves it there through a start, a turn and a stop, at %i',
    async (rate) => {
      DT = 1 / rate;
      try {
        const yaw = (t: number) => Math.min(1.25, Math.max(0, t - 1.9) * 12.5);
        const speed = (t: number) => (t > 0.6 && t < 3.1 ? 1.5 : 0);
        const lead = (t: number) => ({ speed: speed(t), yaw: yaw(t) });
        // (Looking where it goes: else it would turn to the light, stopped.)
        const seen = await led(4.5, 'WALK', lead, Infinity, yaw);
        // The ball of a foot on the ground may turn, not travel (metres in a sixtieth of a second): the
        // most is the one frame in which a leg at full stretch draws its foot off the ground.
        let worst = 0;
        let planted = 0;
        let whole = 0;
        const from: (Seen['feet'][0] | null)[] = [null, null];
        for (let i = 2; i < seen.length; i++)
          seen[i]!.feet.forEach((foot, k) => {
            const before = seen[i - 1]!.feet[k]!;
            // Down for a frame already: the one it touches down in is still part of its step.
            if ([foot, before, seen[i - 2]!.feet[k]!].some((f) => f.y > 0.02)) {
              from[k] = null;
              return;
            }
            planted++;
            const stood = (from[k] ??= before);
            whole = Math.max(whole, Math.hypot(foot.x - stood.x, foot.z - stood.z));
            worst = Math.max(worst, Math.hypot(foot.x - before.x, foot.z - before.z));
          });
        // (Three seconds and a third of standing feet, however many pictures those are.)
        expect(planted * DT).toBeGreaterThan(200 / 60);
        expect(worst / (DT * 60)).toBeLessThan(0.01);
        // And from set down to lifted no more than this, however far apart the pictures are.
        expect(whole).toBeLessThan(0.03);
        const hips = seen.map((s) => s.hips);
        // (An eighth of a metre: it goes down over the leg a turn leaves behind.)
        expect(Math.max(...hips) - Math.min(...hips)).toBeLessThan(0.125);
        // Stopped, it steps in under itself and is still, but for its breath.
        const [a, b] = [seen.at(-Math.round(rate / 3))!, seen.at(-1)!];
        a.feet.forEach((foot, k) =>
          expect(Math.hypot(foot.x - b.feet[k]!.x, foot.z - b.feet[k]!.z)).toBeLessThan(0.002),
        );
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it.each(RATES.flatMap((rate) => [0, 1, 2].map((third) => ({ rate, third }))))(
    'stops out of a walk with a foot on the ground all the way: $rate pictures a second, $third',
    async ({ rate, third }) => {
      DT = 1 / rate;
      try {
        const faults: string[] = [];
        // Whatever its feet are at: all round a stride, in three parts.
        for (let k = third; k < 16; k += 3) {
          const stop = 1.6 + k * 0.07;
          const seen = await led(
            stop + 0.7,
            'WALK',
            (t) => ({ speed: t > 0.3 && t < stop ? 1.5 : 0, yaw: 0 }),
            Infinity,
            () => 0,
          );
          const over = seen
            .filter((s) => s.at > stop)
            .map((s) => Math.min(...s.feet.map((foot, i) => Math.min(foot.y, s.heels[i]!.y))));
          // (It rose off the foot behind it before the other was down: 7 cm in the air, for a sixth of a second.)
          // (At 20 a second that shows on one of the two lines of the game only: the other three rates tell.)
          if (Math.max(...over) > 0.035)
            faults.push(`${stop.toFixed(2)} s: ${Math.max(...over).toFixed(3)} m`);
        }
        expect(faults).toEqual([]);
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it.each(
    RATES.flatMap((rate) =>
      [
        ['WALK', 1.5],
        ['WALK', 3.6],
        ['CROUCH', 1.7],
      ].flatMap(([mode, speed]) => [0, 1, 2, 3].map((part) => ({ rate, mode, speed, part }))),
    ) as { rate: number; mode: 'WALK' | 'CROUCH'; speed: number; part: number }[],
  )(
    'braking, sets each foot down once and leaves it there: $mode at $speed, $rate pictures a second, $part',
    async ({ rate, mode, speed, part }) => {
      DT = 1 / rate;
      try {
        const faults: string[] = [];
        for (let k = part; k < 12; k += 4) {
          // (As the rules brake: to nothing in an eighth of a second, wherever in a stride.)
          const stop = 1.6 + k * (speed > 3 ? 0.056 : 0.091);
          const seen = await led(
            stop + 0.8,
            mode,
            (t) => ({
              speed: t < 0.3 ? 0 : speed * MathUtils.clamp(1 - (t - stop) / 0.12, 0, 1),
              yaw: 0,
            }),
            Infinity,
            () => 0,
          );
          const after = seen.filter((s) => s.at >= stop);
          for (const i of [0, 1])
            for (const end of ['heels', 'feet'] as const) {
              const at = after.map((s) => ({ ...s[end][i]!, at: s.at }));
              // On its way down it doesn't come up again, not before it has stood for a moment. (A
              // heel only half down, its ball on the ground, may go straight on into the next step.)
              let [low, since, falls] = [at[0]!.y, stop, false];
              for (const { y, at: now } of at) {
                if (y < low - 0.002) {
                  falls ||= y < low - 0.02;
                  if (low > 0.02) since = now;
                  low = y;
                } else if (falls && y > low + (rate < 20 ? 1.5 : 1) * HOPS) {
                  if (now - since < 0.09 && (end === 'feet' || low < 0.025))
                    faults.push(
                      `${stop.toFixed(2)} s: ${end} ${i} hops ${(y - low).toFixed(3)} m, ${(now - stop).toFixed(2)} s on`,
                    );
                  [low, falls] = [y, false];
                } else if (y > low && !falls) low = y;
              }
              // And where it is flat on the ground it stays. (At 20 a second it may touch down in
              // the middle of a picture, and go on for the rest of that.)
              for (let n = 1; n < at.length; n++) {
                const [a, b] = [at[n - 1]!, at[n]!];
                const slides = Math.hypot(a.x - b.x, a.z - b.z);
                const flat = [n - 1, n].every((m) =>
                  [after[m]!.heels[i]!, after[m]!.feet[i]!].every(({ y }) => y < 0.015),
                );
                if (flat && slides > Math.max(0.025, 0.8 * DT))
                  faults.push(`${stop.toFixed(2)} s: ${end} ${i} slides ${slides.toFixed(3)} m`);
              }
            }
        }
        expect(faults).toEqual([]);
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it.each(
    (['WALK', 'CROUCH'] as const).flatMap((mode) =>
      [-Math.PI, -1.6, 1.6, Math.PI].flatMap((by) =>
        // Stopped with one foot ahead or with the other; then the view dragged round, or the light
        // switched on with it round there already, or walking off that way at once; or, once turned,
        // walking off the way it came from.
        [1.65, 1.7, 1.85, 2.05].flatMap((stop) =>
          ['drags', 'lights', 'goes', 'leaves'].map((then) => ({
            mode,
            by,
            stop,
            then,
            deg: Math.round(by * 57.3),
          })),
        ),
      ),
    ),
  )(
    'keeps shins, torch and hip apart: $mode, stopped at $stop s, turns $deg° and $then',
    async (is) => {
      const begins = is.stop + 0.6;
      const leaves = begins + 1.4;
      const round = (t: number, from = begins) =>
        Math.sign(is.by) * Math.min(Math.abs(is.by), Math.max(0, t - from) * 12.5);
      const seen = await led(
        is.stop + (is.then === 'leaves' ? 3.6 : 2.6),
        is.mode,
        (t) => ({
          speed:
            t < is.stop ||
            (is.then === 'goes' && t > begins) ||
            (is.then === 'leaves' && t > leaves)
              ? 1.5
              : 0,
          yaw: is.then === 'goes' ? round(t) : 0,
        }),
        begins - 0.1,
        (t) =>
          is.then === 'drags' || is.then === 'leaves' ? round(t) : is.then === 'lights' ? is.by : 0,
        (t) => is.then !== 'lights' || t > begins,
      );
      const near = Math.min(...seen.filter((s) => s.at > begins).map((s) => s.shins));
      if (is.then === 'goes' || is.then === 'leaves') {
        const from = is.then === 'goes' ? begins : leaves;
        expect(turned(seen, from, is.mode === 'CROUCH', is.mode === 'CROUCH' ? 45 : 4)).toEqual([]);
      }
      // Two calves in their trousers touch at 10 to 11 cm, from middle to middle.
      expect(near).toBeGreaterThan(0.1);
      // Nor do the flashlight and its hand go into the hip or a thigh on the way round.
      expect(Math.min(...seen.map((s) => s.torch))).toBeGreaterThan(0);
      if (is.then === 'goes' || is.then === 'leaves') return;
      // Either end of a sole that touches the ground has not moved since it came down there.
      let slid = 0;
      for (const end of ['feet', 'heels'] as const)
        for (const k of [0, 1]) {
          let down: { x: number; z: number } | null = null;
          for (const s of seen) {
            const foot = s[end][k]!;
            if (foot.y >= 0.008) down = null;
            else if (s.at > is.stop + 0.1) {
              down ??= foot;
              slid = Math.max(slid, Math.hypot(foot.x - down.x, foot.z - down.z));
            }
          }
        }
      expect(slid).toBeLessThan(0.01);
    },
  );

  it.each(
    (['WALK', 'CROUCH'] as const).flatMap((mode) =>
      [0, 1.5].flatMap((speed) =>
        // Once round in 4 s, or as fast as a thumb flicks the view about.
        [-4, 4, -0.7, 0.7].flatMap((round) =>
          (['L', 'R'] as const).map((hand) => ({ mode, speed, round, hand })),
        ),
      ),
    ),
  )(
    'keeps the flashlight clear of the body wherever the player looks: $mode at $speed m/s, once round in $round s, in the $hand hand',
    async ({ mode, speed, round, hand }) => {
      const view = (t: number) =>
        MathUtils.clamp((t - 1.2) / Math.abs(round), 0, 1) * 2 * Math.PI * Math.sign(round);
      const seen = await led(
        1.2 + Math.abs(round) + 0.6,
        mode,
        // (Walking, the body goes round with it: in a circle.)
        (t) => ({ speed, yaw: speed ? view(t) : 0 }),
        0.9,
        view,
        undefined,
        hand,
      );
      const worst = seen.reduce((a, b) => (b.torch < a.torch ? b : a));
      // Out to the side and back again it is carried, not thrown (metres in a sixtieth of a second).
      // Walking, the heading turns in a blink and the chest comes after: there it goes with the chest.
      const leaps = seen.slice(40).map((s, i) => {
        const { lens, hand } = seen[i + 39]!;
        if (!speed) return s.lens.distanceTo(lens);
        return Math.hypot(s.hand.ahead - hand.ahead, s.hand.right - hand.right, s.lens.y - lens.y);
      });
      const leap = Math.max(...leaps);
      expect(worst.torch).toBeGreaterThan(0);
      // Standing, the chest comes round with the view: never more than 45 degrees off for long.
      const trails = seen.filter((s) => s.trails > 45).length * DT;
      if (!speed && Math.abs(round) > 1) expect(trails).toBeLessThan(0.25);
      expect(leap).toBeLessThan(Math.abs(round) > 1 ? 0.06 : 0.1);
    },
  );

  it.each((['WALK', 'CROUCH'] as const).flatMap((mode) => [-1, 1].map((way) => ({ mode, way }))))(
    'steps round to the light and never has it behind the back: $mode, looking round by $way',
    async ({ mode, way }) => {
      // The light on from the start, half round: as the owner found it. Then on, 5 degrees at a time.
      const seen = await led(
        1.5 + 72 / 10 + 1,
        mode,
        () => ({ speed: 0, yaw: 0 }),
        Infinity,
        (t) =>
          Math.PI + way * MathUtils.degToRad(5 * MathUtils.clamp(Math.ceil((t - 1.5) * 10), 0, 72)),
        (t) => t > 0.5,
      );
      let hidden = 0;
      let longest = 0;
      for (const s of seen.slice(30)) {
        hidden = s.hidden ? hidden + DT : 0;
        longest = Math.max(longest, hidden);
        // An elbow goes back past the ribs, not behind them: further out than its shoulder.
        if (s.elbow.ahead < -0.05) expect(s.elbow.right).toBeGreaterThan(s.shoulder);
      }
      expect(longest).toBeLessThan(0.3);
      // Once it has turned, what it holds is before it.
      const last = seen.at(-1)!;
      expect(last.hand.ahead).toBeGreaterThan(0.1);
    },
  );

  it.each(
    (['WALK', 'CROUCH'] as const).flatMap((mode) =>
      [-180, -109, -69, 69, 109, 180].map((deg) => ({ mode, deg })),
    ),
  )(
    'makes a hard turn on the move in short quick steps: $mode, $deg°',
    async ({ mode, deg }) => {
      const by = MathUtils.degToRad(deg);
      const round = (t: number) => Math.sign(by) * Math.min(Math.abs(by), Math.max(0, t) * 12.5);
      const gait = (await led(4, mode, () => ({ speed: 1.5, yaw: 0 }))).filter((s) => s.at > 1.5);
      const usual = Math.max(...gait.map((s) => s.lean));
      // Wherever in its stride the turn catches it: 20 moments, 50 ms apart.
      const faults: string[] = [];
      for (let k = 0; k < 20; k++) {
        const at = 1.5 + k / 20;
        const seen = await led(at + 2, mode, (t) => ({ speed: 1.5, yaw: round(t - at) }));
        const what = turned(seen, at, mode === 'CROUCH', usual);
        if (what.length) faults.push(`${at.toFixed(2)}: ${what.join(', ')}`);
      }
      expect(faults).toEqual([]);
    },
    60_000,
  );

  /** How far it leans as it just walks, by rate and way of walking. */
  const leans = new Map<string, number>();
  it.each(
    RATES.slice(1).flatMap((rate) =>
      (['WALK', 'CROUCH'] as const).flatMap((mode) =>
        [-109, 69, 180].flatMap((deg) => [0, 1].map((from) => ({ rate, mode, deg, from }))),
      ),
    ),
  )(
    'and so it does at $rate pictures a second: $mode, $deg°, moments $from',
    async ({ rate, mode, deg, from }) => {
      DT = 1 / rate;
      try {
        const by = MathUtils.degToRad(deg);
        const round = (t: number) => Math.sign(by) * Math.min(Math.abs(by), Math.max(0, t) * 12.5);
        const key = `${rate} ${mode}`;
        if (!leans.has(key)) {
          const gait = await led(4, mode, () => ({ speed: 1.5, yaw: 0 }));
          leans.set(key, Math.max(...gait.filter((s) => s.at > 1.5).map((s) => s.lean)));
        }
        const usual = leans.get(key)!;
        const faults: string[] = [];
        // (Ten moments, in two halves: every second one each, or a case takes too long.)
        for (let k = from; k < 10; k += 2) {
          const at = 1.5 + k / 10;
          const seen = await led(at + 2, mode, (t) => ({ speed: 1.5, yaw: round(t - at) }));
          const what = turned(seen, at, mode === 'CROUCH', usual);
          if (what.length) faults.push(`${at.toFixed(2)}: ${what.join(', ')}`);
        }
        expect(faults).toEqual([]);
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it.each([-180, -120, -60, 60, 120, 180])(
    'turns %s° at the full walk without a lunge',
    async (deg) => {
      // On level ground, so that a bank beside the way tells nothing here.
      ground = () => 0;
      standOn(ground);
      try {
        const low = (seen: Seen[]) => Math.min(...seen.map((s) => s.hips));
        const gait = (await led(4, 'WALK', cornering(9, 0, 3.6))).filter((s) => s.at > 1.5);
        const faults: string[] = [];
        // Wherever in its stride the turn catches it: 8 moments, 83 ms apart.
        for (let k = 0; k < 8; k++) {
          const at = 1.5 + k / 12;
          const by = MathUtils.degToRad(deg);
          const seen = (await led(at + 1.2, 'WALK', cornering(at, by, 3.6))).filter(
            (s) => s.at > at,
          );
          // (The plain jog has both feet up for 8 frames, and they come down a metre apart.)
          const [drop, up] = [low(gait) - low(seen), aloft(seen)];
          const split = Math.max(
            ...seen.map(({ feet: [a, b] }) => Math.hypot(a!.x - b!.x, a!.z - b!.z)),
          );
          const shins = Math.min(...seen.map((s) => s.shins));
          if (drop > 0.06 || up > 12 || split > 1.12 || shins < 0.1)
            faults.push(
              `${at.toFixed(2)}: drops ${drop.toFixed(3)}, ${up} frames up, split ${split.toFixed(2)}, shins ${shins.toFixed(3)}`,
            );
        }
        expect(faults).toEqual([]);
      } finally {
        ground = drawnHeight;
        standOn(null);
      }
    },
    30_000,
  );

  it.each(
    (['WALK', 'CROUCH'] as const).flatMap((mode) =>
      [-90, 0, 90].flatMap((way) => [0.42, 0.8].map((speed) => ({ mode, way, speed }))),
    ),
  )(
    'keeps its feet under it, drawn along an obstacle, and stands when that ends: $mode, $way° at $speed m/s',
    async ({ mode, way, speed }) => {
      // Into a woodpile at a walk, along it for a second and a half with legs that stand, and still.
      const [hits, ends] = [1.6, 3.1];
      const seen = await led(4.1, mode, (t) =>
        t < hits
          ? { speed: mode === 'WALK' ? 3.6 : 1.7, yaw: 0 }
          : { speed: t < ends ? speed : 0, yaw: 0, way: MathUtils.degToRad(way), gait: 0 },
      );
      const middle = (s: Seen) => {
        const all = [...s.feet, ...s.heels];
        const mean = (axis: 'x' | 'z') =>
          all.reduce((sum, p) => sum + p[axis], 0) / 4 - s.root[axis];
        return new Vector3(mean('x'), 0, mean('z'));
      };
      const rests = middle(seen.at(-1)!);
      const off = seen.filter((s) => s.at > hits + 0.6).map((s) => middle(s).distanceTo(rests));
      expect(Math.max(...off)).toBeLessThan(0.3);
      expect(Math.min(...seen.map((s) => s.shins))).toBeGreaterThan(0.1);
      // The one foot steps in, then the other; from then on both are down, and stay where they are.
      const after = seen.filter((s) => s.at > ends + 0.65);
      for (const s of after)
        s.feet.forEach((foot, k) => {
          const last = after.at(-1)!.feet[k]!;
          expect(Math.min(foot.y, s.heels[k]!.y)).toBeLessThan(0.02);
          expect(foot.y - last.y).toBeLessThan(0.005);
          expect(Math.hypot(foot.x - last.x, foot.z - last.z)).toBeLessThan(0.005);
        });
    },
  );

  it.each([
    { mode: 'CROUCH', speed: 0.9 },
    { mode: 'CROUCH', speed: 1.7 },
    { mode: 'WALK', speed: 1.5 },
    { mode: 'WALK', speed: 2.6 },
  ] as const)('keeps to its clip straight on: $mode at $speed m/s', async ({ mode, speed }) => {
    const seen = await led(5, mode, () => ({ speed, yaw: 0 }));
    expect(seen.filter((s) => s.scurries)).toHaveLength(0);
  });

  it.each([1, 1.1, 1.2, 1.3, 1.4, 1.5])(
    'no foot skates after a turn aside at %f s, or as it stops: low over the ground it is slow',
    async (turns) => {
      const seen = await led(3, 'WALK', (t) => ({
        speed: t > 0.2 && t < 2.2 ? 3.6 : 0,
        yaw: t > turns ? Math.PI / 3 : 0,
      }));
      let skates = 0;
      for (const [k, s] of seen.entries()) {
        if (s.at < 0.8) continue;
        const was = seen[k - 1]!;
        for (const i of [0, 1]) {
          const [now, then] =
            s.feet[i]!.y < s.heels[i]!.y ? [s.feet, was.feet] : [s.heels, was.heels];
          const goes = Math.hypot(now[i]!.x - then[i]!.x, now[i]!.z - then[i]!.z) / (s.at - was.at);
          // (It touches down and leaves at some speed, in one picture. It was 12 of them at a turn.)
          if (now[i]!.y < 0.025 && goes > 1.5) skates++;
        }
      }
      expect(skates).toBeLessThan(5);
    },
  );

  it('sneaks with both knees off the ground and its head level, below 1.35 m', async () => {
    const seen = (await led(3, 'CROUCH', () => ({ speed: 1.7, yaw: 0 }))).filter((s) => s.at > 1);
    // (The joint; there are 6 cm of knee under it.)
    expect(Math.min(...seen.map((s) => s.knee))).toBeGreaterThan(0.16);
    const tops = seen.map((s) => s.top);
    expect(Math.max(...tops)).toBeLessThan(1.35);
    // (6 cm, and a little for legs that keep further apart.)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(0.061);
  });

  it.each(
    [0, 0.5, 1].flatMap((slope) =>
      [0, 90, 180, 270, 45].flatMap((way) => [0, 1.7].map((speed) => ({ slope, way, speed }))),
    ),
  )(
    'keeps knees and shins out of the ground in a crouch: slope $slope, going $way° to it, at $speed m/s',
    async ({ slope, way, speed }) => {
      // (A slope of 1 is the 45° that the rules let a player climb.)
      ground = (_x, z) => -z * slope;
      standOn(ground);
      try {
        const yaw = MathUtils.degToRad(way);
        let off: (() => number) | undefined;
        let least = 1;
        let k = 0;
        const seen = await led(
          2.4,
          'CROUCH',
          () => ({ speed, yaw }),
          Infinity,
          null,
          () => true,
          'R',
          (body) => {
            off ??= legsOff(body);
            if (k++ > 50) least = Math.min(least, off());
          },
        );
        const hips = seen.filter((s) => s.at > 1).map((s) => s.hips);
        // And its hips go along evenly, not up and down with each correction (the ground's own steps
        // took 6 cm in a picture before there was one).
        const jumps = hips.slice(1).map((h, i) => Math.abs(h - hips[i]!));
        expect(Math.max(...jumps)).toBeLessThan(0.066);
        // (On level ground it kneels: that knee touches.)
        expect(least).toBeGreaterThan(-0.008);
      } finally {
        ground = drawnHeight;
        standOn(null);
      }
    },
  );

  it('holds the lit flashlight out past its own ribs, where it shows from behind', async () => {
    // Standing, facing where the camera looks: the hand is well out from its own shoulder.
    const still = (await led(3, 'WALK', () => ({ speed: 0, yaw: 0 }))).filter((s) => s.at > 1);
    expect(Math.min(...still.map((s) => s.hand.right - s.shoulder))).toBeGreaterThan(0.17);
    // And so it stays at a walk.
    const walks = (await led(4, 'WALK', () => ({ speed: 1.5, yaw: 0 }))).filter((s) => s.at > 1);
    expect(Math.min(...walks.map((s) => s.hand.right - s.shoulder))).toBeGreaterThan(0.17);
  });

  it.each([
    { mode: 'WALK', speed: 0 },
    { mode: 'WALK', speed: 3.6 },
    { mode: 'CROUCH', speed: 0 },
    { mode: 'CROUCH', speed: 1.7 },
  ] as const)(
    'carries the light on a wrist that is hardly bent: $mode at $speed m/s',
    async ({ mode, speed }) => {
      const seen = (await led(2, mode, () => ({ speed, yaw: 0 }))).filter((s) => s.at > 1);
      // (It was 52 degrees at a jog and in a crouch.)
      expect(Math.max(...seen.map((s) => s.wrist))).toBeLessThan(36);
    },
  );

  it('has the light on its mark from the moment it is switched on', async () => {
    const lit = (t: number) => t < 0.2 || t > 1;
    const still = () => ({ speed: 0, yaw: 0 });
    const seen = await led(1.6, 'IDLE', still, Infinity, () => 0, lit);
    // (A held light droops 7 degrees. While the arm came up it went 14 further aside.)
    for (const s of seen) if (lit(s.at)) expect(s.strays).toBeLessThan(7.6);
  });

  it.each(
    [1.6, 3.2].flatMap((speed) =>
      [-1, 1].flatMap((way) => [0, 0.17, 0.34].map((later) => ({ speed, way, later }))),
    ),
  )(
    'turns a corner in about eight pictures: $speed m/s, way $way, $later s later',
    async ({ speed, way, later }) => {
      const from = 1.2 + later;
      const yaw = (t: number) => way * MathUtils.clamp((t - from) * 4 * Math.PI, 0, Math.PI / 2);
      const seen = await led(from + 0.8, 'WALK', (t) => ({ speed, yaw: yaw(t) }), Infinity, yaw);
      // (Hips and shoulders swing with every step: what they do in the same walk straight on.)
      const plain = await led(from + 0.8, 'WALK', () => ({ speed, yaw: 0 }));
      const every = Math.round(1 / 30 / DT); // a picture is two frames of the rules
      const start = seen.findIndex((s) => s.at > from) - 1;
      for (const part of ['hips', 'chest', 'head'] as const) {
        const at = (picture: number) => {
          const i = start + picture * every;
          const by = seen[i]!.faces[part] - plain[i]!.faces[part];
          return way * MathUtils.radToDeg(Math.atan2(Math.sin(by), Math.cos(by)));
        };
        // The rules are round after four. The body comes after them, and no part of it in a jerk.
        expect(at(4), part).toBeLessThan(60);
        for (let k = 1; k < 16; k++) expect(at(k) - at(k - 1), `${part} at ${k}`).toBeLessThan(25);
        expect(at(12), part).toBeGreaterThan(55);
      }
      // As one foot stands, the other goes past it, faster than a stroll, clear of the ground, not with its toe in the grass.
      const low = (s: Seen, foot: number) => Math.min(s.feet[foot]!.y, s.heels[foot]!.y);
      for (const foot of [0, 1]) {
        let stood = 0;
        for (let k = 1; k < 16; k++) {
          const [is, was] = [seen[start + k * every]!, seen[start + (k - 1) * every]!];
          const [a, b] = [is.feet[foot]!, was.feet[foot]!];
          if (low(is, foot) < 0.025 && Math.hypot(a.x - b.x, a.z - b.z) < 0.015) stood++;
          else {
            // Where the two are nearest to each other, unless that is as it comes or goes.
            const stand = Array.from(
              { length: stood },
              (_, n) => seen[start + (k - 1 - n) * every]!,
            );
            const apart = stand.map(({ feet: [l, r] }) => Math.hypot(l!.x - r!.x, l!.z - r!.z));
            const by = apart.indexOf(Math.min(...apart));
            if (speed > 2 && by > 0 && by < stood - 1)
              expect(low(stand[by]!, 1 - foot), `past ${foot} at ${k}`).toBeGreaterThan(0.075);
            stood = 0;
          }
        }
      }
    },
  );

  const low = (t: number): LocomotionInput['mode'] => (t < 0.6 ? 'WALK' : 'CROUCH');
  const seats: Record<
    string,
    [typeof low | 'WALK', (t: number) => { speed: number; yaw: number }]
  > = {
    'sets off at a walk': ['WALK', (t) => ({ speed: t < 0.6 ? 0 : 1.5, yaw: 0 })],
    'sets off at a jog': ['WALK', (t) => ({ speed: t < 0.6 ? 0 : 3.6, yaw: 0 })],
    'stops from a jog': [
      'WALK',
      (t) => ({ speed: MathUtils.clamp(3.6 - 30 * (t - 1.2), 0, 3.6), yaw: 0 }),
    ],
    'turns at a jog': ['WALK', (t) => ({ speed: 3.6, yaw: t > 1.2 ? -1.6 : 0 })],
    'sneaks slowly': [low, (t) => ({ speed: t < 0.6 ? 0 : 1.2, yaw: 0 })],
    sneaks: [low, (t) => ({ speed: t < 0.6 ? 0 : 1.7, yaw: 0 })],
    'stops in a crouch': [low, (t) => ({ speed: t < 0.6 || t > 1.6 ? 0 : 1.7, yaw: 0 })],
  };
  it.each(RATES.flatMap((rate) => Object.keys(seats).map((way) => ({ rate, way }))))(
    'keeps its seat under its shirt: $way, $rate pictures a second',
    async ({ rate, way }) => {
      DT = 1 / rate;
      try {
        const [mode, lead] = seats[way]!;
        const most = { through: 0, inside: 0 };
        let first = 3;
        await led(2.2, mode, lead, Infinity, undefined, undefined, undefined, (body) => {
          if (first-- > 0) return;
          most.through = Math.max(most.through, seatThroughShirt(body));
          if (first % 2) most.inside = Math.max(most.inside, intoTheTrousers(body));
        });
        // (Square centimetres, from behind. Setting off at a jog, up to 141 of the trousers came through.)
        expect(most.through).toBeLessThan(16);
        // (In a sneak one looked into them over their waistband, 20 of it, to the undershirt in front.)
        expect(most.inside).toBeLessThan(4);
      } finally {
        DT = 1 / 60;
      }
    },
  );

  const ways = [
    ['WALK', 1.5],
    ['WALK', 3.6],
    ['CROUCH', 1.7],
  ] as const;
  const stops = [0, 1, 2, 3];
  it.each(
    RATES.flatMap((rate) =>
      ways.flatMap(([mode, speed]) => stops.map((part) => ({ rate, mode, speed, part }))),
    ),
  )(
    'stopped, stands: no boot leaves the ground again: $mode at $speed, $rate pictures a second ($part)',
    async ({ rate, mode, speed, part }) => {
      DT = 1 / rate;
      try {
        const again: string[] = [];
        for (let k = part; k < 14; k += stops.length) {
          const stop = 1.6 + 0.08 * k;
          const seen = await led(
            stop + 1.8,
            mode,
            (t) => ({ speed: speed * MathUtils.clamp(1 - (t - stop) / 0.12, 0, 1), yaw: 0 }),
            Infinity,
            () => 0,
          );
          // (One may leave as the other lands, for that is still the same stop: nearly down looks down.)
          let since = -1;
          let stands = false;
          let most = 0;
          for (const s of seen) {
            if (s.at < stop + 0.12) continue;
            const high = Math.max(...[0, 1].map((i) => Math.max(s.heels[i]!.y, s.feet[i]!.y)));
            if (stands) most = Math.max(most, high);
            if (high > 0.03) since = -1;
            else if (since < 0) since = s.at;
            else stands ||= s.at - since > 0.07;
          }
          // (A heel comes up a little as the weight goes over to the other leg, standing at ease.)
          if (most > 0.035) again.push(`${stop.toFixed(2)} s: ${most.toFixed(3)} m`);
        }
        expect(again).toEqual([]);
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it.each(RATES)('goes down into a crouch without a hop, at %i pictures a second', async (rate) => {
    DT = 1 / rate;
    try {
      for (const speed of [0, 1.5, 3.6])
        for (const gap of [0.1, 0.3, 0.5]) {
          const stop = 1.2;
          const down = stop + gap;
          const seen = await led(
            down + 1.1,
            (t) => (t < down ? 'WALK' : 'CROUCH'),
            (t) => ({ speed: speed * MathUtils.clamp(1 - (t - stop) / 0.12, 0, 1), yaw: 0 }),
          );
          // Once it has been down, a heel is only taken along to its place: 13 cm of lift was a hop.
          for (const i of [0, 1]) {
            let stood = false;
            let most = 0;
            for (const s of seen) {
              if (s.at < down) continue;
              stood ||= Math.max(s.heels[i]!.y, s.feet[i]!.y) < 0.025;
              if (stood) most = Math.max(most, s.heels[i]!.y);
            }
            expect(most, `from ${speed} m/s, ${gap} s after`).toBeLessThan(0.08);
          }
        }
    } finally {
      DT = 1 / 60;
    }
  });

  // What the eye follows: a sole that bears weight stays where it is, one in the air is on its way
  // somewhere, and one that goes somewhere is picked up for it.
  const ends: Record<string, [(t: number) => LocomotionInput['mode'], number, number]> = {
    'a jog ends': [() => 'WALK', 3.6, 1.6],
    'a run ends': [() => 'SPRINT', 5.6, 1.6],
    'a sneak ends': [() => 'CROUCH', 1.5, 1.6],
    'it goes low out of a walk': [(t) => (t < 1.7 ? 'WALK' : 'CROUCH'), 1.5, 1.6],
    'it goes low and gets up': [(t) => (t > 0.8 && t < 1.7 ? 'CROUCH' : 'WALK'), 0, 0],
  };
  it.each(
    RATES.flatMap((rate) =>
      Object.keys(ends).flatMap((way) => [0, 0.15].map((slope) => ({ rate, way, slope }))),
    ),
  )(
    'neither glides nor hangs as $way, at $rate pictures a second, slope $slope',
    async ({ rate, way, slope }) => {
      const [mode, speed, from] = ends[way]!;
      DT = 1 / rate;
      try {
        const faults: string[] = [];
        for (const k of [0, 1, 2, 3, 4]) {
          ground = (_x, z) => slope * z;
          standOn(ground);
          const stop = from + k * 0.13;
          const shift = (t: number) => mode(from ? t - k * 0.13 : t);
          const seen = await led(stop + 1.6 + (from ? 0 : 1.2), shift, (t) => ({
            speed: speed * MathUtils.clamp(1 - (t - stop) / 0.12, 0, 1),
            yaw: 0,
          }));
          const after = seen.filter((s) => s.at >= stop - 1e-6);
          for (const i of [0, 1]) {
            const where = `slope ${slope}, ${stop.toFixed(2)} s, foot ${i}`;
            let [hangs, lift, since] = [0, 0, 0];
            let stands: { x: number; z: number } | null = null;
            let left = after[0]!.feet[i]!;
            for (let n = 1; n < after.length; n++) {
              const [was, is] = [after[n - 1]!, after[n]!];
              const [ball, heel] = [is.feet[i]!, is.heels[i]!];
              const up = Math.min(ball.y, heel.y);
              const flat = Math.max(ball.y, heel.y) < 0.015;
              const goes = Math.hypot(ball.x - was.feet[i]!.x, ball.z - was.feet[i]!.z);
              const sinks = Math.abs(up - Math.min(was.feet[i]!.y, was.heels[i]!.y));
              if (flat) {
                const far = Math.hypot(ball.x - left.x, ball.z - left.z);
                // (At 10 a second a whole step may fall between two pictures.)
                const seen = since > 1 || rate > 10;
                if (far > 0.15 && lift < (rate > 10 ? 0.03 : 0.025) && seen)
                  faults.push(`${where}: goes ${far.toFixed(2)} m, ${lift.toFixed(3)} m up`);
                stands ??= ball;
                const slid = Math.hypot(ball.x - stands.x, ball.z - stands.z);
                if (slid > 0.03 && lift < 0.015 && seen)
                  faults.push(`${where}: slides ${slid.toFixed(3)} m at ${is.at.toFixed(2)}`);
                if (lift >= 0.015 || !seen) stands = ball;
                [left, lift, since] = [ball, 0, 0];
              } else lift = Math.max(lift, ball.y, heel.y);
              since++;
              // In the air, and going nowhere.
              if (up > 0.02 && goes < 0.15 * DT && sinks < 0.1 * DT) hangs += DT;
              else hangs = 0;
              if (hangs > 0.14)
                faults.push(`${where}: hangs ${up.toFixed(3)} m up at ${is.at.toFixed(2)}`);
            }
          }
        }
        expect(faults).toEqual([]);
      } finally {
        DT = 1 / 60;
        ground = drawnHeight;
        standOn(ground);
      }
    },
  );

  it.each(
    RATES.flatMap((rate) =>
      (
        [
          ['WALK', 1.5],
          ['CROUCH', 1.5],
          ['WALK', 3.6],
          ['SPRINT', 5.6],
        ] as const
      ).map(([mode, speed]) => ({ rate, mode, speed })),
    ),
  )(
    'stands where it stopped, and sets no foot again: $mode at $speed m/s, $rate pictures a second',
    async ({ rate, mode, speed }) => {
      DT = 1 / rate;
      ground = () => 0;
      standOn(ground);
      try {
        const faults: string[] = [];
        // (After a jog the front foot was set 20 cm back, when it had stood for half a second.)
        for (let k = 0; k < 6; k++) {
          const stop = 1.6 + k * 0.12;
          const seen = await led(
            stop + 2.2,
            () => mode,
            (t) => ({ speed: speed * MathUtils.clamp(1 - (t - stop) / 0.15, 0, 1), yaw: 0 }),
          );
          // How often a foot that stands is set elsewhere: each that leaves after the second has closed up.
          const flat = (s: Seen, i: number) => Math.max(s.feet[i]!.y, s.heels[i]!.y) < 0.015;
          const steps: string[] = [];
          for (const i of [0, 1]) {
            let stands: { x: number; z: number } | null = null;
            let left = 0;
            for (const s of seen.filter((s) => s.at > stop + 0.15 && flat(s, i))) {
              const far = stands ? Math.hypot(s.feet[i]!.x - stands.x, s.feet[i]!.z - stands.z) : 0;
              if (stands && far < 0.03) left = s.at;
              else {
                if (left > stop + 0.45)
                  steps.push(`${(left - stop).toFixed(2)} s: ${far.toFixed(2)} m`);
                [stands, left] = [s.feet[i]!, s.at];
              }
            }
          }
          if (steps.length) faults.push(`let go at ${stop.toFixed(2)}: ${steps.join(', ')}`);
        }
        expect(faults).toEqual([]);
      } finally {
        DT = 1 / 60;
        ground = drawnHeight;
        standOn(ground);
      }
    },
  );

  it.each(RATES)(
    'gets up with its weight: no start at full speed, at %i a second',
    async (rate) => {
      DT = 1 / rate;
      try {
        const seen = await led(
          2.6,
          (t) => (t < 1.4 ? 'CROUCH' : 'IDLE'),
          () => ({ speed: 0, yaw: 0 }),
        );
        const first = seen.findIndex((s) => s.at >= 1.4 - 1e-6);
        const [from, to] = [seen[first - 1]!.hips, seen.at(-1)!.hips];
        const rise = (n: number) => (seen[first - 1 + n]!.hips - from) / (to - from);
        // (Half of it was in the first picture at 20 a second, and 18 % at 60.)
        expect(rise(1)).toBeLessThan(4.5 * DT);
        expect(rise(Math.ceil(0.7 / DT))).toBeGreaterThan(0.9);
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it('goes down into a crouch over eight pictures, not in a drop', async () => {
    for (const speed of [0, 1.5]) {
      const seen = await led(
        2.4,
        (t) => (t < 1 ? 'WALK' : 'CROUCH'),
        (t) => ({ speed: t < 1 ? 0 : speed, yaw: 0 }),
      );
      const every = Math.round(1 / 30 / DT);
      const start = seen.findIndex((s) => s.at >= 1) - 1;
      const high = (picture: number) => seen[start + picture * every]!.hips;
      const whole = high(0) - Math.min(...seen.slice(start).map((s) => s.hips));
      expect(high(0) - high(4)).toBeLessThan(0.75 * whole);
      expect(high(0) - high(12)).toBeGreaterThan(0.7 * whole);
      for (let k = 1; k < 12; k++) expect(high(k - 1) - high(k)).toBeLessThan(0.3 * whole);
    }
  });

  it('leaves no straight leg behind as it goes from a stand down into a sneak', async () => {
    // As in the game: the stick first, and the crouch a tenth of a second after it.
    const speed = (t: number) => (t < 1 ? 0 : t < 1.1 ? Math.min(3.6, (t - 1) * 40) : 1.7);
    const straight: string[] = [];
    let now = -DT;
    await led(
      1.6,
      (t) => (t < 1.1 ? 'WALK' : 'CROUCH'),
      (t) => ({ speed: speed(t), yaw: 0 }),
      Infinity,
      undefined,
      undefined,
      undefined,
      (body) => {
        now += DT;
        // (The two pictures after the press it is still a step upright.)
        if (now < 1.17) return;
        const at = (name: string) =>
          new Vector3().setFromMatrixPosition(
            body.skeleton.bones.find((bone) => bone.name.replace('.', '') === name)!.matrixWorld,
          );
        for (const side of SIDES) {
          const [hip, knee, foot] = [
            at(`UpperLeg${side}`),
            at(`LowerLeg${side}`),
            at(`Foot${side}`),
          ];
          const bend = MathUtils.radToDeg(hip.sub(knee).angleTo(knee.clone().sub(foot)));
          if (bend < 45) straight.push(`${side} ${bend.toFixed(0)} degrees at ${now.toFixed(2)} s`);
        }
      },
    );
    expect(straight).toEqual([]);
  });

  it('goes round the corner of a cooler it ran into on bent knees', async () => {
    // As recorded in the game, thirty pictures a second: along the box, and off past its corner.
    const aside = [0.17, 0.37, 0.62, 0.87, 1.04, 1.26, 1.72, 2.03, 2.39, 2.88, 2.81, 2.68, 0.19];
    const on = [4.4, 2.44, 0.06, 0.14, 0.2, 0.29, 0.58, 0.88, 1.26, 2.39, 3.33, 4.45, 6.26];
    const bends: number[] = [];
    const tall: number[] = [];
    for (const start of [1.5, 1.6, 1.7, 1.8])
      for (const side of [1, -1]) {
        let now = -DT;
        await led(
          start + 0.6,
          'SPRINT',
          (t) => {
            const k = Math.floor((t - start) * 30 + 1e-6);
            const [x, z] = k < 0 || k >= on.length ? [0, 6.4] : [side * aside[k]!, on[k]!];
            return { speed: Math.hypot(x, z), yaw: 0, way: Math.atan2(x, z) };
          },
          Infinity,
          undefined,
          undefined,
          undefined,
          (body) => {
            now += DT;
            if (now < start + 3 / 30 || now > start + 10 / 30) return;
            const at = (name: string) =>
              new Vector3().setFromMatrixPosition(
                body.skeleton.bones.find((bone) => bone.name.replace('.', '') === name)!
                  .matrixWorld,
              );
            const [l, r] = SIDES.map((leg) => {
              const [hip, knee, foot] = [
                at(`UpperLeg${leg}`),
                at(`LowerLeg${leg}`),
                at(`Foot${leg}`),
              ];
              return MathUtils.radToDeg(hip.sub(knee).angleTo(knee.clone().sub(foot)));
            });
            bends.push(Math.min(l!, r!));
            tall.push(at('Hips').y - ground(at('Hips').x, at('Hips').z));
          },
        );
      }
    // (They rode up to 0.84 m on two straight legs. A foot the run left behind may trail a moment.)
    expect(Math.max(...tall)).toBeLessThan(0.78);
    expect(bends.filter((bend) => bend < 30).length / bends.length).toBeLessThan(0.2);
  });

  it('takes no longer a first step into a sneak than the others', async () => {
    const seen = await led(
      2.4,
      (t) => (t < 1 ? 'WALK' : 'CROUCH'),
      (t) => ({ speed: t < 1 ? 0 : Math.min(1.7, (t - 1) * 40), yaw: 0 }),
    );
    const split = (s: Seen) => {
      const [a, b] = s.feet as [Seen['feet'][0], Seen['feet'][0]];
      return Math.hypot(a.x - b.x, a.z - b.z);
    };
    // (It was 1.04 m: the clip began at a heel strike, with the whole of a stance still to come.)
    const steady = Math.max(...seen.filter((s) => s.at > 1.9).map(split));
    const first = Math.max(...seen.filter((s) => s.at > 1 && s.at < 1.6).map(split));
    expect(first).toBeLessThan(steady + 0.03);
  });

  it.each(RATES.flatMap((rate) => (['stand', 'crouch'] as const).map((from) => ({ rate, from }))))(
    'nor at $rate pictures a second, from a $from',
    async ({ rate, from }) => {
      DT = 1 / rate;
      try {
        for (const ramp of [40, 1000])
          for (const sets of [1, 1.04]) {
            const seen = await led(
              1.7,
              (t) => (t < sets && from === 'stand' ? 'WALK' : 'CROUCH'),
              (t) => ({ speed: t < sets ? 0 : Math.min(1.7, (t - sets) * ramp), yaw: 0 }),
            );
            const first = seen
              .filter((s) => s.at > 1 && s.at < 1.6)
              .map(({ feet: [a, b] }) => Math.hypot(a!.x - b!.x, a!.z - b!.z));
            // (Out of a crouch it was 1.1 to 1.4 m, at any rate.)
            expect(Math.max(...first), `off at ${sets} s`).toBeLessThan(0.85);
          }
      } finally {
        DT = 1 / 60;
      }
    },
  );

  it('crouches still at about 1.1 m', async () => {
    const top = (await led(2, 'CROUCH', () => ({ speed: 0, yaw: 0 }))).at(-1)!.top;
    expect(top).toBeGreaterThan(1.05);
    expect(top).toBeLessThan(1.2);
  });

  it('goes down into a crouch and up again with its feet on the ground', async () => {
    const seen = await led(
      3,
      (t) => (t > 0.8 && t < 2 ? 'CROUCH' : 'IDLE'),
      () => ({ speed: 0, yaw: 0 }),
    );
    const lowest = seen.slice(1).map((s) => Math.min(...s.feet.map((f) => f.y)));
    expect(Math.max(...lowest)).toBeLessThan(0.015);
    expect(Math.min(...lowest)).toBeGreaterThan(-0.015);
  });

  it.each([
    ['walk', 1.5],
    ['jog', 3.6],
  ])('stops from a %s with its raised foot straight down, and then stands', async (_, speed) => {
    for (const stop of [1.6, 1.72, 1.84]) {
      const seen = await led(stop + 1.5, 'WALK', (t) => ({
        speed: t < stop ? speed : Math.max(0, speed - 50 * (t - stop)),
        yaw: 0,
      }));
      const low = (s: Seen, i: number) => Math.min(s.feet[i]!.y, s.heels[i]!.y);
      const after = seen.filter((s) => s.at > stop + 0.3);
      // Never on one leg for long, and at the end on both, whichever way the ground slopes.
      expect(Math.max(...after.map((s) => Math.min(low(s, 0), low(s, 1))))).toBeLessThan(0.02);
      for (const i of [0, 1]) expect(low(after.at(-1)!, i)).toBeLessThan(0.02);
      const last = after.at(-1)!;
      const settled = after.filter((s) => s.at > stop + 0.6);
      for (const s of settled)
        for (const i of [0, 1])
          expect(
            Math.hypot(s.feet[i]!.x - last.feet[i]!.x, s.feet[i]!.z - last.feet[i]!.z),
          ).toBeLessThan(0.01);
    }
  });

  it.each([
    [60, 3],
    [60, 7],
    [120, 7],
  ])(
    'kicks no leg out behind when a turn of %i° ends at a woodpile (step %i of 8)',
    async (deg, k) => {
      const at = 1.5 + k / 12;
      ground = () => 0;
      standOn(ground);
      const turns = cornering(at, MathUtils.degToRad(deg), 3.6);
      const seen = await led(at + 1.2, 'WALK', (t) =>
        t > at + 0.35 ? { ...turns(t), speed: 0, gait: 0 } : turns(t),
      );
      // A jog's own heels come up to 26 cm; on a body that had just come round and stood it was 45.
      const high = seen
        .filter((s) => s.at > at)
        .map((s) => Math.max(...s.feet.map((f, i) => Math.min(f.y, s.heels[i]!.y))));
      expect(Math.max(...high)).toBeLessThan(0.27);
    },
  );

  it('sets its raised foot down at once when it runs into something, and shuffles along that', async () => {
    try {
      ground = () => 0;
      standOn(ground);
      for (const into of [1.6, 1.68, 1.76, 1.84]) {
        const seen = await led(into + 1.6, 'WALK', (t) =>
          t < into
            ? { speed: 3.6, yaw: 0 }
            : {
                speed: t < into + 1 ? 0.42 : 0,
                yaw: 0,
                way: Math.PI / 2,
                gait: t < into + 0.1 ? 3.6 : 0,
              },
        );
        const high = (from: number, to: number) =>
          Math.max(
            ...seen
              .filter((s) => s.at > into + from && s.at < into + to)
              .map((s) => Math.max(...s.feet.map((f, i) => Math.min(f.y, s.heels[i]!.y)))),
          );
        // Whatever leg was swung out behind is in (it hung there at 12 cm); then one low step to
        // stand well, and no more than a shuffle.
        expect(high(0.12, 0.14)).toBeLessThan(0.06);
        expect(high(0.14, 0.6)).toBeLessThan(0.1);
        expect(high(0.6, 1.6)).toBeLessThan(0.05);
      }
    } finally {
      ground = drawnHeight;
      standOn(null);
    }
  });

  it('keeps the pack on the back at a sprint, but not nailed to it', async () => {
    const off = (await led(3, 'SPRINT', () => ({ speed: 6, yaw: 0 }))).map((s) => s.pack);
    expect(Math.max(...off)).toBeLessThan(0.03);
    expect(Math.max(...off)).toBeGreaterThan(0.003);
  });

  it('lets the arm sink with the light off to where that hangs, and stays there', async () => {
    const seen = await led(
      2,
      'IDLE',
      () => ({ speed: 0, yaw: 0 }),
      Infinity,
      () => 0,
      (t) => t < 0.5,
    );
    // It once took the arm it had posed for the one the clip had, and went up with it, over the head.
    const down = seen.filter(({ at }) => at > 0.5).map(({ fist }) => fist);
    expect(Math.max(...down)).toBeLessThan(1.02);
    const hangs = down.at(-1)!;
    for (const [i, high] of down.entries())
      if (i * DT > 0.6) expect(Math.abs(high - hangs)).toBeLessThan(0.02);
  });
});
