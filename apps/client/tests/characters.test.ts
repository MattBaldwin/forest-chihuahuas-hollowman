import {
  AnimationClip,
  Bone,
  Group,
  NumberKeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  VectorKeyframeTrack,
} from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView, clipSource, resolveRigClips } from '../src/characters/character-view';
import { deriveClip } from '../src/characters/crouch-clip';
import { InterpolationBuffer, lerpAngle, lerpTransform } from '../src/characters/interpolation';
import {
  blendWeights,
  DEFAULT_LOCOMOTION_TUNING as T,
  LOCOMOTION_STATES,
  playbackRate,
  targetWeights,
  zeroWeights,
} from '../src/characters/locomotion';
import { PLACEHOLDER_RIG, type CharacterRig } from '../src/characters/rigs';

const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);

describe('locomotion state machine', () => {
  it('idles when still and blends walk → run → sprint by speed', () => {
    expect(targetWeights({ mode: 'IDLE', speed: 0, vy: 0 }).idle).toBe(1);
    // Only a creep mixes standing in: a slow walk is the walk taken slower, or its feet slide (#310).
    const creep = targetWeights({ mode: 'WALK', speed: T.idleSpeed * 1.5, vy: 0 });
    expect(creep.idle).toBeGreaterThan(0);
    expect(creep.walk).toBeGreaterThan(0);
    expect(targetWeights({ mode: 'WALK', speed: T.walkSpeed / 2, vy: 0 }).walk).toBe(1);
    expect(targetWeights({ mode: 'WALK', speed: T.walkSpeed, vy: 0 }).walk).toBeCloseTo(1);
    const between = targetWeights({
      mode: 'SPRINT',
      speed: (T.runSpeed + T.sprintSpeed) / 2,
      vy: 0,
    });
    expect(between.run).toBeCloseTo(0.5);
    expect(between.sprint).toBeCloseTo(0.5);
    expect(targetWeights({ mode: 'SPRINT', speed: 20, vy: 0 }).sprint).toBe(1);
  });

  it('crouches, jumps and falls', () => {
    expect(targetWeights({ mode: 'CROUCH', speed: 0, vy: 0 }).crouchIdle).toBe(1);
    expect(targetWeights({ mode: 'CROUCH', speed: T.crouchSpeed, vy: 0 }).crouchWalk).toBe(1);
    expect(targetWeights({ mode: 'AIRBORNE', speed: 3, vy: 5 }).jump).toBe(1);
    expect(targetWeights({ mode: 'AIRBORNE', speed: 3, vy: -2 }).fall).toBe(1);
  });

  it('always produces weights that sum to 1', () => {
    for (const mode of ['IDLE', 'WALK', 'SPRINT', 'CROUCH', 'AIRBORNE'] as const) {
      for (const speed of [0, 0.1, 1, 3.6, 4.2, 5, 6, 6.4, 9]) {
        expect(sum(targetWeights({ mode, speed, vy: 0 }))).toBeCloseTo(1);
      }
    }
  });

  it('matches playback rate to speed, clamped', () => {
    expect(playbackRate('walk', T.walkSpeed)).toBeCloseTo(1);
    expect(playbackRate('walk', 0)).toBe(0.5);
    expect(playbackRate('sprint', 100)).toBe(1.5);
    expect(playbackRate('idle', 3)).toBe(1);
  });

  it('cross-fades towards the target', () => {
    const from = zeroWeights();
    from.idle = 1;
    const to = targetWeights({ mode: 'WALK', speed: T.walkSpeed, vy: 0 });
    const mid = blendWeights(from, to, T.blendRate, 0.05);
    expect(mid.idle).toBeGreaterThan(0);
    expect(mid.walk).toBeGreaterThan(0);
    expect(sum(mid)).toBeCloseTo(1);
    let w = mid;
    for (let i = 0; i < 100; i++) w = blendWeights(w, to, T.blendRate, 0.05);
    expect(w.walk).toBeCloseTo(1);
    // A faded clip reaches exactly zero, so its action can be switched off (#157).
    expect(w.idle).toBe(0);
    expect(w.walk).toBe(1);
    expect(sum(blendWeights(zeroWeights(), zeroWeights(), 1, 1))).toBe(0);
  });
});

describe('interpolation', () => {
  it('lerps angles the short way round', () => {
    expect(lerpAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 5);
    expect(lerpAngle(-3, 3, 0.5)).toBeCloseTo(-Math.PI, 5);
    expect(lerpAngle(0, 1, 0.25)).toBeCloseTo(0.25);
  });

  it('samples between bracketing states and clamps at the ends', () => {
    const buf = new InterpolationBuffer(lerpTransform, 3);
    expect(buf.sample(0)).toBeUndefined();
    buf.push(0, { x: 0, y: 0, z: 0, yaw: 0 });
    buf.push(50, { x: 1, y: 2, z: 3, yaw: 1 });
    buf.push(50, { x: 9, y: 9, z: 9, yaw: 9 }); // duplicate time ignored
    buf.push(100, { x: 2, y: 2, z: 3, yaw: 1 });
    expect(buf.sample(-10)).toMatchObject({ x: 0 });
    expect(buf.sample(25)).toMatchObject({ x: 0.5, y: 1, z: 1.5, yaw: 0.5 });
    expect(buf.sample(75)!.x).toBeCloseTo(1.5);
    expect(buf.sample(500)).toMatchObject({ x: 2 });
    buf.push(150, { x: 3, y: 0, z: 0, yaw: 0 });
    expect(buf.size).toBe(3);
    expect(buf.latest?.time).toBe(150);
    expect(buf.sample(0)).toMatchObject({ x: 1 }); // oldest dropped
  });
});

function testSkeleton() {
  const root = new Group();
  const body = new Bone();
  body.name = 'Body';
  body.position.set(0, 1, 0);
  const leg = new Bone();
  leg.name = 'UpperLeg.L';
  const arm = new Bone();
  arm.name = 'Arm';
  body.add(leg, arm);
  root.add(body);
  return root;
}

describe('deriveClip', () => {
  it('layers a pose offset onto existing tracks and adds tracks for unanimated bones', () => {
    const root = testSkeleton();
    const base = new AnimationClip('Walk', 1, [
      new VectorKeyframeTrack('Body.position', [0, 1], [0, 1, 0, 0, 1.1, 0]),
      new QuaternionKeyframeTrack('UpperLeg.L.quaternion', [0], [0, 0, 0, 1]),
      new NumberKeyframeTrack('Arm.scale[x]', [0], [1]),
    ]);
    const derived = deriveClip(
      base,
      'CrouchWalk',
      {
        translate: {
          Body: { x: 0, y: -0.5, z: 0 },
          Arm: { x: 1, y: 0, z: 0 },
          Missing: { x: 0, y: 0, z: 0 },
        },
        rotate: {
          'UpperLeg.L': { x: Math.PI / 2, y: 0, z: 0 },
          Arm: { x: 0, y: Math.PI, z: 0 },
          Missing: { x: 1, y: 0, z: 0 },
        },
      },
      root,
    );
    expect(derived.name).toBe('CrouchWalk');
    const pos = derived.tracks.find((t) => t.name === 'Body.position')!;
    expect(Array.from(pos.values)).toEqual([0, 0.5, 0, 0, expect.closeTo(0.6), 0]);
    const leg = derived.tracks.find((t) => t.name === 'UpperLeg.L.quaternion')!;
    const q = new Quaternion().fromArray(leg.values);
    expect(q.angleTo(new Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2))).toBeCloseTo(0);
    expect(derived.tracks.some((t) => t.name === 'Arm.quaternion')).toBe(true);
    expect(Array.from(derived.tracks.find((t) => t.name === 'Arm.position')!.values)).toEqual([
      1, 0, 0,
    ]);
    expect(derived.tracks.some((t) => t.name.startsWith('Missing'))).toBe(false);
    // The source clip is untouched.
    expect(Array.from(base.tracks[0]!.values)).toEqual([0, 1, 0, 0, expect.closeTo(1.1), 0]);
  });
});

function testRig(): { rig: CharacterRig; root: Group; animations: AnimationClip[] } {
  const root = testSkeleton();
  const clip = (name: string, y: number) =>
    new AnimationClip(name, 1, [
      new VectorKeyframeTrack('Body.position', [0, 1], [0, y, 0, 0, y, 0]),
    ]);
  const animations = [clip('Idle', 1), clip('Walk', 1.01), clip('Run', 1.02), clip('Jump', 1.5)];
  const rig: CharacterRig = {
    asset: 'models/test',
    scale: 1,
    facing: 0,
    clips: {
      idle: { clip: 'Idle' },
      walk: { clip: 'Walk' },
      run: { clip: 'Run' },
      sprint: { clip: 'Run', rate: 1.2 },
      crouchIdle: { clip: 'Idle', pose: { translate: { Body: { x: 0, y: -0.5, z: 0 } } } },
      crouchWalk: { clip: 'Walk', pose: { translate: { Body: { x: 0, y: -0.5, z: 0 } } } },
      jump: { clip: 'Jump', once: true },
      fall: { clip: 'Jump', holdAt: 0.5 },
    },
    appearance: PLACEHOLDER_RIG.appearance,
  };
  return { rig, root, animations };
}

describe('CharacterView', () => {
  it('resolves one distinct clip per state and fails clearly on a missing clip', () => {
    const { rig, root, animations } = testRig();
    const clips = resolveRigClips(rig, root, animations);
    expect(new Set(LOCOMOTION_STATES.map((s) => clips[s])).size).toBe(LOCOMOTION_STATES.length);
    expect(() => resolveRigClips(rig, root, animations.slice(1))).toThrow(/no clip "Idle"/);
  });

  it('shares clips across instances and blends towards the movement state', () => {
    const { rig, root, animations } = testRig();
    const clips = resolveRigClips(rig, root, animations);
    const a = new CharacterView(rig, root, clips);
    const b = new CharacterView(rig, root, clips);
    const bodyOf = (v: CharacterView) => v.root.getObjectByName('Body')!;
    expect(bodyOf(a)).not.toBe(bodyOf(b));
    expect(a.currentWeights.idle).toBe(1);
    for (let i = 0; i < 60; i++) a.update({ mode: 'CROUCH', speed: 0, vy: 0 }, 1 / 30);
    expect(a.currentWeights.crouchIdle).toBeCloseTo(1, 3);
    expect(bodyOf(a).position.y).toBeCloseTo(0.5, 2);
    b.update({ mode: 'AIRBORNE', speed: 0, vy: 5 }, 1 / 30);
    b.update({ mode: 'AIRBORNE', speed: 0, vy: 5 }, 1 / 30);
    b.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / 30);
    expect(b.currentWeights.jump).toBeGreaterThan(0);
    const parent = new Group();
    parent.add(a.root);
    a.dispose();
    expect(a.root.parent).toBeNull();
  });

  it('the placeholder rig maps every locomotion state', () => {
    for (const s of LOCOMOTION_STATES) expect(clipSource(PLACEHOLDER_RIG, s).clip).toBeTruthy();
    // The directional steps are its own, not the walk's fallback (#231).
    for (const s of ['strafeLeft', 'strafeRight', 'backpedal'] as const)
      expect(PLACEHOLDER_RIG.clips[s]).toBeDefined();
  });
});

describe('PlayerView', () => {
  it('builds the body for the frame and swaps it when the frame changes', async () => {
    const { PlayerView } = await import('../src/characters/player-view');
    const { DEFAULT_APPEARANCE } = await import('@fch/protocol');
    const male = testRig();
    const female = testRig();
    female.root.name = 'FemaleRoot';
    male.root.name = 'MaleRoot';
    const rigs = {
      MASCULINE: {
        source: male.root,
        clips: resolveRigClips(male.rig, male.root, male.animations),
      },
      FEMININE: {
        source: female.root,
        clips: resolveRigClips(female.rig, female.root, female.animations),
      },
    };
    const view = new PlayerView(rigs);
    expect(view.bodyFrame).toBeNull();
    view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'MASCULINE' });
    expect(view.bodyFrame).toBe('MASCULINE');
    expect(view.root.getObjectByName('MaleRoot')).toBeDefined();
    view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'FEMININE', height: 1.6 });
    expect(view.bodyFrame).toBe('FEMININE');
    expect(view.root.getObjectByName('MaleRoot')).toBeUndefined();
    expect(view.root.getObjectByName('FemaleRoot')).toBeDefined();
    // Same frame: the body is kept, only the look changes.
    const body = view.root.children[0];
    view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'FEMININE', height: 1.9 });
    expect(view.root.children[0]).toBe(body);
    view.update({ mode: 'WALK', speed: 1, vy: 0 }, 1 / 30);
    const parent = new Group();
    parent.add(view.root);
    view.dispose();
    expect(view.root.parent).toBeNull();
  });
});
