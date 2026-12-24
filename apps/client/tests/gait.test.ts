/**
 * The authored gaits on the real player bodies (#231): planted feet stay planted while the body
 * moves at the speed the locomotion state plays them at, gaits stay in phase when they blend,
 * and both bodies get every gait.
 */
import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import { Group, Matrix4, Vector3, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import {
  cycleSeconds,
  GaitBuilder,
  GAITS,
  QUATERNIUS_GAIT_BONES,
  type GaitName,
} from '../src/characters/gait';
import { findSoles } from '../src/characters/ground-contact';
import {
  DEFAULT_LOCOMOTION_TUNING,
  headingOf,
  targetWeightsInto,
  LOCOMOTION_STATES,
  type LocomotionInput,
} from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

const FPS = 60;
/** The owner's bar: a planted foot moves less than about 3 cm a frame. */
const SLIDE_LIMIT = 0.03;
/** A sole point this close to the ground is on it. */
const PLANTED = 0.012;

/** Each gait as the client plays it: the state's input and the direction the body travels. */
const CASES: Record<GaitName, { input: LocomotionInput; travel: number }> = {
  walk: { input: { mode: 'WALK', speed: GAITS.walk.speed, vy: 0 }, travel: 0 },
  jog: { input: { mode: 'WALK', speed: GAITS.jog.speed, vy: 0 }, travel: 0 },
  run: { input: { mode: 'SPRINT', speed: GAITS.run.speed, vy: 0 }, travel: 0 },
  strafeLeft: {
    input: { mode: 'WALK', speed: GAITS.strafeLeft.speed, vy: 0, heading: Math.PI / 2 },
    travel: Math.PI / 2,
  },
  strafeRight: {
    input: { mode: 'WALK', speed: GAITS.strafeRight.speed, vy: 0, heading: -Math.PI / 2 },
    travel: -Math.PI / 2,
  },
  backpedal: {
    input: { mode: 'WALK', speed: GAITS.backpedal.speed, vy: 0, heading: Math.PI },
    travel: Math.PI,
  },
};

interface Sole {
  bone: Object3D;
  /** Heel and toe, in the foot bone's space. */
  points: readonly Vector3[];
}

function soles(view: CharacterView, source: Object3D, frame: BodyFrame): Sole[] {
  const found = findSoles(source, PLAYER_RIGS[frame].feet ?? []);
  if (!found) throw new Error('no soles');
  return found.feet.map((name, i) => ({
    bone: view.root.getObjectByName(name)!,
    points: found.points[i]!,
  }));
}

/**
 * Run a view through `seconds` of a gait with the root carried along at the input's speed, and
 * return the largest per-frame slide of a planted sole point (metres), and how many frames had
 * a foot planted.
 */
function measureSlide(
  view: CharacterView,
  feet: Sole[],
  input: LocomotionInput,
  travel: number,
  seconds: number,
): { slide: number; planted: number; lowest: number } {
  const parent = new Group();
  parent.add(view.root);
  const yaw = 0.7; // any facing
  view.root.rotation.y = yaw;
  // The sim's forward for a yaw is (-sin, -cos); the travel is turned from it by `travel`.
  const dir = new Vector3(-Math.sin(yaw + travel), 0, -Math.cos(yaw + travel));
  const dt = 1 / FPS;
  const warm = 2;
  let slide = 0;
  let planted = 0;
  let lowest = Infinity;
  const m = new Matrix4();
  let prev: Vector3[][] | null = null;
  const total = Math.round((warm + seconds) * FPS);
  for (let f = 0; f < total; f++) {
    view.root.position.addScaledVector(dir, input.speed * dt);
    view.update(input, dt);
    parent.updateMatrixWorld(true);
    const now = feet.map((s) => {
      m.copy(s.bone.matrixWorld);
      return s.points.map((p) => p.clone().applyMatrix4(m));
    });
    if (f >= warm * FPS && prev) {
      now.forEach((points, foot) => {
        points.forEach((p, k) => {
          lowest = Math.min(lowest, p.y);
          const before = prev![foot]![k]!;
          if (p.y > PLANTED || before.y > PLANTED) return;
          planted++;
          slide = Math.max(slide, Math.hypot(p.x - before.x, p.z - before.z));
        });
      });
    }
    prev = now;
  }
  view.root.removeFromParent();
  return { slide, planted, lowest };
}

describe.each(BODY_FRAMES)('%s gaits', (frame) => {
  it.each(Object.keys(GAITS) as GaitName[])(
    '%s keeps planted feet planted at its speed',
    async (gait) => {
      const rig = await loadRealRig(frame);
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      const { input, travel } = CASES[gait];
      const r = measureSlide(
        view,
        soles(view, rig.source, frame),
        input,
        travel,
        2 * cycleSeconds(GAITS[gait]),
      );
      // Feet do plant (the check is not vacuous), and do not slide while they are down.
      expect(r.planted).toBeGreaterThan(10);
      expect(r.slide).toBeLessThan(SLIDE_LIMIT);
      // Nothing sinks into the ground.
      expect(r.lowest).toBeGreaterThan(-0.02);
      view.dispose();
    },
  );

  it('plays every gait from its own clip, authored on this body', async () => {
    const rig = await loadRealRig(frame);
    for (const g of Object.values(GAITS)) {
      const clip = Object.values(rig.clips).find((c) => c.name === g.name);
      expect(clip, g.name).toBeDefined();
      expect(clip!.duration).toBeCloseTo(cycleSeconds(g), 6);
    }
  });
});

describe('gait blending', () => {
  it('keeps blended gaits in phase (walk into jog)', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
    const actions = (
      view as unknown as {
        actionList: { time: number; getClip(): { duration: number }; enabled: boolean }[];
      }
    ).actionList;
    const between: LocomotionInput = { mode: 'WALK', speed: 2.6, vy: 0 };
    for (let f = 0; f < 120; f++) view.update(between, 1 / FPS);
    const phases = actions
      .filter((a, i) => a.enabled && (i === 1 || i === 2))
      .map((a) => (a.time % a.getClip().duration) / a.getClip().duration);
    expect(phases).toHaveLength(2);
    const gap = Math.abs(phases[0]! - phases[1]!);
    expect(Math.min(gap, 1 - gap)).toBeLessThan(0.02);
    view.dispose();
  });

  it('slides no more than the limit while blending walk into jog', async () => {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
    const r = measureSlide(
      view,
      soles(view, rig.source, 'FEMININE'),
      { mode: 'WALK', speed: 2.6, vy: 0 },
      0,
      2,
    );
    expect(r.planted).toBeGreaterThan(10);
    expect(r.slide).toBeLessThan(SLIDE_LIMIT);
    view.dispose();
  });
});

describe('heading', () => {
  it('is the travel direction relative to the body facing', () => {
    // Facing -Z (yaw 0): moving -Z is ahead, +X is to the right, +Z is behind.
    expect(headingOf(0, -3, 0)).toBeCloseTo(0);
    expect(headingOf(3, 0, 0)).toBeCloseTo(-Math.PI / 2);
    expect(headingOf(-3, 0, 0)).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(headingOf(0, 3, 0))).toBeCloseTo(Math.PI);
    // Turned to face +X (yaw -π/2), moving +X is ahead.
    expect(headingOf(3, 0, -Math.PI / 2)).toBeCloseTo(0);
    expect(headingOf(0, 0, 1)).toBe(0);
  });

  it('blends sideways and backwards gaits by heading', () => {
    const w = new Float64Array(LOCOMOTION_STATES.length);
    const at = (s: string) => w[LOCOMOTION_STATES.indexOf(s as never)]!;
    targetWeightsInto(
      { mode: 'WALK', speed: 1.5, vy: 0, heading: -Math.PI / 2 },
      DEFAULT_LOCOMOTION_TUNING,
      w,
    );
    expect(at('strafeRight')).toBeGreaterThan(0.9);
    targetWeightsInto(
      { mode: 'WALK', speed: 1.5, vy: 0, heading: Math.PI },
      DEFAULT_LOCOMOTION_TUNING,
      w,
    );
    expect(at('backpedal')).toBeGreaterThan(0.9);
    targetWeightsInto(
      { mode: 'WALK', speed: 1.5, vy: 0, heading: 0 },
      DEFAULT_LOCOMOTION_TUNING,
      w,
    );
    expect(at('strafeLeft') + at('strafeRight') + at('backpedal')).toBe(0);
  });
});

describe.each(BODY_FRAMES)('%s stride', (frame) => {
  // A jog and a run land the foot near under the hips on a bent knee, and keep the hips level
  // enough not to bound (#231 review: the first run over-strode and read as a lope).
  it.each(['jog', 'run'] as const)('%s lands under the body, knee bent', async (gait) => {
    const rig = await loadRealRig(frame);
    const neutral = Object.values(rig.clips).find((c) => c.name.startsWith('Idle'));
    const builder = new GaitBuilder(rig.source, QUATERNIUS_GAIT_BONES, {
      scale: PLAYER_RIGS[frame].scale,
      ...(neutral ? { neutral } : {}),
      riders: PLAYER_RIGS[frame].animations?.withHip ?? [],
    });
    const m = builder.measure(GAITS[gait]);
    builder.dispose();
    // The heel lands at most a quarter metre ahead of the hip joint...
    expect(m.reach).toBeLessThan(0.25);
    // ...and the swing reaches little further before it comes back to land.
    expect(m.swingReach).toBeLessThan(0.42);
    // Knee bent 15–30° at contact.
    expect(m.kneeAtContact).toBeGreaterThan((15 * Math.PI) / 180);
    expect(m.kneeAtContact).toBeLessThan((30 * Math.PI) / 180);
    // Hips rise and fall under 8 cm.
    expect(m.hipRange).toBeLessThan(0.08);
  });

  // The swing leg runs (#231 review): the heel folds up behind (knee flexion), the knee drives
  // forward and up (hip flexion, against the pelvis), and in flight the thighs scissor, one
  // ahead and one behind. A run folds and drives more than a jog.
  const SWING = {
    jog: { knee: [70, 85], hip: [35, 50], midSplit: 50 },
    run: { knee: [95, 115], hip: [50, 66], midSplit: 50 },
  } as const;
  it.each(['jog', 'run'] as const)('%s swings like a runner', async (gait) => {
    const rig = await loadRealRig(frame);
    const neutral = Object.values(rig.clips).find((c) => c.name.startsWith('Idle'));
    const builder = new GaitBuilder(rig.source, QUATERNIUS_GAIT_BONES, {
      scale: PLAYER_RIGS[frame].scale,
      ...(neutral ? { neutral } : {}),
      riders: PLAYER_RIGS[frame].animations?.withHip ?? [],
    });
    const m = builder.measure(GAITS[gait]);
    builder.dispose();
    const deg = (r: number) => (r * 180) / Math.PI;
    const want = SWING[gait];
    expect(deg(m.swingKnee), 'peak knee flexion in the swing (°)').toBeGreaterThan(want.knee[0]);
    expect(deg(m.swingKnee), 'peak knee flexion in the swing (°)').toBeLessThan(want.knee[1]);
    expect(deg(m.hipFlexion), 'peak hip flexion (°)').toBeGreaterThan(want.hip[0]);
    expect(deg(m.hipFlexion), 'peak hip flexion (°)').toBeLessThan(want.hip[1]);
    // Scissored at mid-flight, and never crossing through parallel before the landing.
    expect(deg(m.midFlightSplit), 'thighs apart at mid-flight (°)').toBeGreaterThan(want.midSplit);
    expect(deg(m.flightSplit), 'thighs apart through the flight (°)').toBeGreaterThan(15);
  });
});
