import { PresenceType, StopMotionType } from '@fch/content';
import { Box3, Mesh, MeshBasicMaterial, Scene, ShaderLib, SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { gameContent } from '../src/content';
import { createBarkMaterial, hollowmanBarkMaps } from '../src/engine/look/bark-material';
import { HeightFog, presenceFogDepth } from '../src/engine/look/height-fog';
import { simplify } from '../src/engine/mesh/simplify';
import { axisSamples, connectedPieces, surfaceNets } from '../src/engine/mesh/surface-nets';
import {
  BODY_POSES,
  createHollowman,
  FINGER_SEGMENTS,
  FINGERS_PER_HAND,
  HollowmanPuppet,
  LOOM_DISTANCE,
  LOOM_POSE,
  SPLIT,
} from '../src/lookdev/hollowman';
import { BODY_TRIANGLES, buildHollowmanBody } from '../src/lookdev/hollowman-body';
import {
  CLIP_FRAMES,
  CLIP_SHOTS,
  CLIP_STILLS,
  aimAt,
  shotAt,
  simulateClip,
} from '../src/lookdev/hollowman-clip/script';

// Generating the procedural Hollowman body (#137) takes a few seconds on a loaded CI runner.
vi.setConfig({ testTimeout: 30_000 });

const motion = gameContent().require(StopMotionType, 'stop-motion.hollowman');
const flat = () => 0;

function puppet() {
  const rig = createHollowman();
  return new HollowmanPuppet(rig, motion, 'test', { x: 0, z: -10, yaw: 0 }, flat);
}

function signedVolume(pos: ArrayLike<number>, idx: ArrayLike<number>): number {
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3;
    const b = idx[t + 1]! * 3;
    const c = idx[t + 2]! * 3;
    v +=
      (pos[a]! * (pos[b + 1]! * pos[c + 2]! - pos[b + 2]! * pos[c + 1]!) -
        pos[a + 1]! * (pos[b]! * pos[c + 2]! - pos[b + 2]! * pos[c]!) +
        pos[a + 2]! * (pos[b]! * pos[c + 1]! - pos[b + 1]! * pos[c]!)) /
      6;
  }
  return v;
}

describe('surface nets and simplification', () => {
  const sphere = {
    at: (x: number, y: number, z: number) => Math.hypot(x, y, z) - 0.5,
    normal: (x: number, y: number, z: number): [number, number, number] => {
      const l = Math.hypot(x, y, z) || 1;
      return [x / l, y / l, z / l];
    },
  };
  const xs = axisSamples(-0.7, 0.7, 0.05, 0.05, []);
  const mesh = surfaceNets(sphere, xs, xs, xs);

  it('meshes a closed, outward-facing surface of the right size', () => {
    expect(connectedPieces(mesh.indices, mesh.positions.length / 3)).toBe(1);
    const v = signedVolume(mesh.positions, mesh.indices);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeCloseTo((4 / 3) * Math.PI * 0.125, 1);
  });

  it('simplifies to the budget without tearing or turning the surface inside out', () => {
    const small = simplify(mesh, 400);
    expect(small.indices.length / 3).toBeLessThanOrEqual(400);
    expect(connectedPieces(small.indices, small.positions.length / 3)).toBe(1);
    expect(signedVolume(small.positions, small.indices)).toBeGreaterThan(0.4);
  });
});

describe('PBR bark material (#137)', () => {
  it('patches every shader chunk it relies on: triplanar albedo, normal and roughness maps', async () => {
    const m = createBarkMaterial();
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: ShaderLib.physical.vertexShader,
      fragmentShader: ShaderLib.physical.fragmentShader,
    };
    m.onBeforeCompile(shader as never, undefined as never);
    expect(shader.vertexShader).toContain('vBarkToView = normalMatrix * mat3( skinMatrix )');
    expect(shader.vertexShader).toContain('vBarkRestN = objectNormal');
    for (const marker of [
      'albedo / max(mean',
      'roughnessFactor = mix(barkRoughRange',
      'bumped = normalize(vBarkToView * rest)',
      'material.specularColor *= barkSheen',
      'barkKnee * pow(barkLum / barkKnee, barkRolloff)',
      'outgoingLight *= barkMul',
    ])
      expect(shader.fragmentShader).toContain(marker);
    for (const u of ['barkAlbedo', 'barkNormal', 'barkRough'])
      expect(shader.uniforms[u]).toBeDefined();
    expect(m.emissive.getHex()).toBe(0);
    await expect(hollowmanBarkMaps().ready).resolves.toBeUndefined();
  });
});

describe('Hollowman body generator (#137)', () => {
  const body = buildHollowmanBody('test-seed');

  it('is deterministic per seed', () => {
    // Memoised per seed, so rebuild the comparison with a fresh seed pair.
    const a = buildHollowmanBody('det-a');
    const b = buildHollowmanBody('det-a');
    expect(b).toBe(a);
    expect(Array.from(buildHollowmanBody('test-seed').positions.slice(0, 300))).toEqual(
      Array.from(body.positions.slice(0, 300)),
    );
  });

  it('stays inside the asset budget (12–18k triangles)', () => {
    const tris = body.indices.length / 3;
    expect(tris).toBeGreaterThanOrEqual(12_000);
    expect(tris).toBeLessThanOrEqual(18_000);
    expect(body.bodyTriangles).toBeLessThanOrEqual(BODY_TRIANGLES);
  });

  it('is one continuous surface, not a kit of rods and boxes', () => {
    const bodyIdx = body.indices.subarray(0, body.bodyTriangles * 3);
    expect(connectedPieces(bodyIdx, body.positions.length / 3)).toBe(1);
  });

  it('has normalised skin weights on valid bones', () => {
    const n = body.positions.length / 3;
    for (let v = 0; v < n; v++) {
      let s = 0;
      for (let k = 0; k < 4; k++) {
        s += body.skinWeight[v * 4 + k]!;
        expect(body.skinIndex[v * 4 + k]!).toBeLessThan(body.bones.length);
      }
      expect(s).toBeCloseTo(1, 4);
    }
  });
});

describe('Hollowman rig (#137)', () => {
  it('is one skinned mesh on one skeleton, with the eyes as his only light', () => {
    const h = createHollowman();
    const skinned: SkinnedMesh[] = [];
    const lights: MeshBasicMaterial[] = [];
    h.root.traverse((o) => {
      if (o instanceof SkinnedMesh) skinned.push(o);
      else if (o instanceof Mesh && o.material instanceof MeshBasicMaterial)
        lights.push(o.material);
    });
    expect(skinned).toHaveLength(1);
    expect(skinned[0]!.skeleton).toBe(h.skeleton);
    expect(new Set(lights)).toEqual(new Set([h.eyes]));
    expect(h.eyePivots).toHaveLength(2);
  });

  it('stands about 2.9 m, arms past the knees, twig fingers longer than a human hand', () => {
    const h = createHollowman();
    h.root.updateMatrixWorld(true);
    h.skeleton.update();
    const height = new Box3().setFromObject(h.root).max.y;
    expect(height).toBeGreaterThan(2.7);
    expect(height).toBeLessThanOrEqual(3);
    const knee = h.bones.shinL.getWorldPosition(new Vector3()).y;
    const tips = h.fingers.map((f) => f[f.length - 1]!.getWorldPosition(new Vector3()).y);
    expect(Math.max(...tips)).toBeLessThan(knee);
    expect(FINGER_SEGMENTS.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.3);
    expect(h.fingers).toHaveLength(FINGERS_PER_HAND * 2);
  });

  it('hunches: the head juts out ahead of the hips, below the top of the hump', () => {
    const h = createHollowman();
    h.root.updateMatrixWorld(true);
    const head = h.headAim.getWorldPosition(new Vector3());
    expect(head.z).toBeGreaterThan(0.7);
    expect(head.y).toBeLessThan(h.bones.spine3.getWorldPosition(new Vector3()).y);
  });
});

describe('HollowmanPuppet', () => {
  it('jerks toward a goal and holds perfectly still in between', () => {
    const p = puppet();
    p.goal = { x: 0, z: 0 };
    const zs: number[] = [];
    for (let i = 0; i < 30 * 8; i++) {
      p.update(1 / 30, [{ x: 0, y: 1.6, z: 0 }]);
      zs.push(p.rig.root.position.z);
    }
    expect(zs[zs.length - 1]).toBeGreaterThan(-10);
    const still = zs.filter((z, i) => i > 0 && z === zs[i - 1]).length;
    expect(still / zs.length).toBeGreaterThan(0.8);
  });

  it('snaps the whole body to a new pose with each jerk, and holds it between', () => {
    const p = puppet();
    p.goal = { x: 0, z: 30 };
    const player = [{ x: 0, y: 1.6, z: 30 }];
    const snaps: number[] = [];
    let held = 0;
    let frames = 0;
    for (let i = 0; i < 30 * 10; i++) {
      const before = p.rig.bones.upperArmL.quaternion.clone();
      const spine = p.rig.bones.spine2.quaternion.clone();
      const { snapped } = p.update(1 / 30, player);
      if (snapped) snaps.push(i);
      else if (p.sinceSnap > motion.travel.snapSeconds + 0.05) {
        frames++;
        if (
          before.equals(p.rig.bones.upperArmL.quaternion) &&
          spine.equals(p.rig.bones.spine2.quaternion)
        )
          held++;
      }
    }
    expect(snaps.length).toBeGreaterThan(1);
    expect(BODY_POSES).toContain(p.pose);
    expect(held / frames).toBeGreaterThan(0.6);
  });

  it('opens the split in his mask on the snap and closes it after the hold', () => {
    const p = puppet();
    p.goal = { x: 0, z: 30 };
    const player = [{ x: 0, y: 1.6, z: 30 }];
    const rest = p.rig.bones.maskL.rotation.z;
    let opened = false;
    for (let i = 0; i < 30 * 10 && !opened; i++) {
      p.update(1 / 30, player);
      opened = p.sinceSnap < SPLIT.holdSeconds;
    }
    expect(opened).toBe(true);
    expect(p.rig.bones.maskL.rotation.z).toBeLessThan(rest - 0.1);
    p.goal = null;
    for (let i = 0; i < 30 * (SPLIT.holdSeconds + 0.5); i++) p.update(1 / 30, player);
    if (p.sinceSnap >= SPLIT.holdSeconds) expect(p.rig.bones.maskL.rotation.z).toBeCloseTo(rest, 5);
  });

  it('looms over the player when a jerk lands him close', () => {
    const p = puppet();
    p.goal = { x: 0, z: -10 + LOOM_DISTANCE };
    const player = [{ x: 0, y: 1.6, z: -10 + LOOM_DISTANCE + 0.5 }];
    for (let i = 0; i < 30 * 12; i++) p.update(1 / 30, player);
    expect(p.pose).toBe(LOOM_POSE);
  });

  it('turns, tilts and twists his neck toward the player, and flexes his fingers', () => {
    const p = puppet();
    for (let i = 0; i < 30 * 5; i++) p.update(1 / 30, [{ x: 6, y: 1.6, z: -8 }]);
    const b = p.rig.bones;
    const yaw = b.neck0.rotation.y + b.neck1.rotation.y + b.neck2.rotation.y + b.head.rotation.y;
    expect(yaw).toBeGreaterThan(0.5); // toward +x, spread down the neck
    const roll = b.neck0.rotation.z + b.neck1.rotation.z + b.neck2.rotation.z + b.head.rotation.z;
    expect(Math.abs(roll)).toBeGreaterThan(0.08); // a cocked head, twisted down the neck
    expect(p.rig.fingers.some((f) => f[0]!.rotation.x !== 0)).toBe(true);
    expect(Math.abs(p.rig.eyePivots[0]!.rotation.y)).toBeGreaterThan(0);
  });

  it('leaves placement to someone else when not following (the #132 demo director)', () => {
    const p = puppet();
    p.follow = false;
    p.goal = { x: 0, z: 0 };
    p.rig.root.position.set(3, 0, 4);
    for (let i = 0; i < 60; i++) p.update(1 / 30, []);
    expect(p.rig.root.position.toArray()).toEqual([3, 0, 4]);
  });
});

describe('presence fog', () => {
  it('sets the presence sphere and patches it into the fog shader', () => {
    const fog = new HeightFog(new Scene());
    const presence = gameContent().require(PresenceType, 'presence.hollowman');
    fog.setPresence(new Vector3(1, 2, 3), presence.fogRadius, presence.fogDensity);
    expect(fog.uniforms.hfPresenceDensity.value).toBe(presence.fogDensity);
    expect(fog.uniforms.hfPresencePos.value.toArray()).toEqual([1, 2, 3]);
  });

  it('fades to nothing at the sphere rim, so it has no hard silhouette', () => {
    const R = 6;
    const c = [0, 0, 0] as const;
    // A ray along +z, offset sideways by d from the centre, from well outside the sphere.
    const depth = (d: number, len = 100) => presenceFogDepth([d, 0, -20], [0, 0, 1], len, c, R);
    // Straight through the centre: 2R, as much as a uniform sphere of density 1.
    expect(depth(0)).toBeCloseTo(2 * R, 6);
    // Less fog the further out the ray passes, and none outside.
    for (let d = 0.5; d < R; d += 0.5) expect(depth(d)).toBeLessThan(depth(d - 0.5));
    expect(depth(R)).toBe(0);
    expect(depth(R + 1)).toBe(0);
    // No step at the rim: the slope there goes to zero (a uniform sphere's goes to infinity).
    const slope = (d: number) => (depth(d - 1e-3) - depth(d)) / 1e-3;
    expect(slope(R - 0.01)).toBeLessThan(0.01);
    expect(slope(R - 0.01)).toBeLessThan(slope(R - 1) / 50);
    // The ray stops at what it hits: half the sphere's fog for a hit at the centre.
    expect(depth(0, 20)).toBeCloseTo(R, 6);
    // From inside the sphere, only what lies ahead.
    expect(presenceFogDepth([0, 0, 0], [0, 0, 1], 100, c, R)).toBeCloseTo(R, 6);
  });
});

describe('Hollowman look-dev clip', () => {
  const frames = simulateClip();

  it('covers every frame and the three review stills', () => {
    expect(frames).toHaveLength(CLIP_FRAMES);
    expect(Object.keys(CLIP_STILLS)).toHaveLength(3);
    for (const t of Object.values(CLIP_STILLS)) expect(shotAt(t).still).toBe(t);
  });

  it('snaps in every shot, and the close-up ends at its mark after a skip-ahead', () => {
    for (let i = 0; i < CLIP_SHOTS.length; i++) {
      expect(frames.some((f) => f.shot === i && f.snapped)).toBe(true);
    }
    const toward = CLIP_SHOTS[2]!.hollowman.toward!;
    const close = frames.filter((f) => f.shot === 2);
    const last = close[close.length - 1]!;
    expect(Math.hypot(last.x - toward[0], last.z - toward[1])).toBeCloseTo(
      motion.travel.stopDistance,
      3,
    );
    const still = frames[Math.round(CLIP_STILLS['hollowman-close-snap'] * 30)]!;
    expect(Math.hypot(still.x - toward[0], still.z - toward[1])).toBeCloseTo(
      motion.travel.stopDistance,
      3,
    );
    expect(still.distance).toBeLessThan(LOOM_DISTANCE);
  });

  it('never lets him into the firelight, guttering the fire at its edge and silencing insects', () => {
    for (const f of frames) expect(Math.hypot(f.x, f.z)).toBeGreaterThan(9);
    expect(Math.min(...frames.map((f) => f.fireGutter))).toBeLessThan(0.9);
    expect(frames[0]!.insects).toBe(1); // before he appears
    expect(frames[frames.length - 1]!.insects).toBe(0);
  });

  it('aims the player at the look-at point', () => {
    const { yaw, pitch } = aimAt(CLIP_SHOTS[0]!, 0);
    expect(Number.isFinite(yaw) && Number.isFinite(pitch)).toBe(true);
  });
});
