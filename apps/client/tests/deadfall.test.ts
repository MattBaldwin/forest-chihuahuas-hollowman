import * as simModule from '@fch/sim';
import { logCollider, sampleTerrainMesh, type Log } from '@fch/worldgen';
import {
  type BufferAttribute,
  FrontSide,
  type InstancedMesh,
  type Material,
  Quaternion,
  ShaderLib,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  LOG_DRAW_DISTANCE,
  LOG_NEAR_DISTANCE,
  createDeadfallView,
  logInstance,
  logMatrix,
} from '../src/scenes/deadfall/deadfall-view';
import {
  LOG_ASPECTS,
  LOG_MODEL_RADIUS,
  LOG_SHAPES,
  aspectIndex,
  buildLogModel,
  modelLength,
} from '../src/scenes/deadfall/log-model';
import { createLogMaterial } from '../src/scenes/deadfall/log-material';
import { LOCAL_PLAYER_ID, LocalGameHost } from '../src/net/local-host';
import { wantsTestSpawn } from '../src/net/starter-kit';
import { worldForSeed } from '../src/world';

/** Distance from a point to a capsule's axis segment (the capsule along +Y in its frame). */
function axisDistance(p: Vector3, halfHeight: number): number {
  const y = Math.max(-halfHeight, Math.min(halfHeight, p.y));
  return Math.hypot(p.x, p.y - y, p.z);
}

describe('deadfall log models (#247)', () => {
  const models = LOG_ASPECTS.flatMap((_, a) =>
    Array.from({ length: LOG_SHAPES }, (_, s) => ({
      a,
      s,
      near: buildLogModel(a, s, 'NEAR'),
      far: buildLogModel(a, s, 'FAR'),
    })),
  );

  it('are round up close and light far away', () => {
    for (const { near, far } of models) {
      const tris = (g: typeof near) => g.index!.count / 3;
      expect(tris(near)).toBeGreaterThan(4 * tris(far));
      expect(tris(far)).toBeLessThan(600);
      expect(tris(near)).toBeLessThan(5000);
    }
  });

  it('stay inside the collider capsule, within one radius, and keep a straight underside', () => {
    for (const { a, near, far } of models) {
      const R = LOG_MODEL_RADIUS;
      const half = modelLength(a) / 2 - R;
      for (const g of [near, far]) {
        const pos = g.getAttribute('position') as BufferAttribute;
        const p = new Vector3();
        let lowest = -Infinity;
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i);
          expect(axisDistance(p, half)).toBeLessThanOrEqual(2 * R);
          // +X is down: nothing below the capsule's underside by more than the sag.
          lowest = Math.max(lowest, p.x);
        }
        expect(lowest).toBeGreaterThan(R * 0.95);
        expect(lowest).toBeLessThan(R * 1.35);
      }
    }
  });

  it('mark end grain and splinters as bare wood', () => {
    for (const { near } of models) {
      const wood = near.getAttribute('wood') as BufferAttribute;
      let n = 0;
      for (let i = 0; i < wood.count; i++) n += wood.getX(i);
      expect(n).toBeGreaterThan(20);
      expect(n).toBeLessThan(wood.count / 2);
    }
  });

  it('picks the nearest aspect on a log scale', () => {
    expect(aspectIndex(3, 0.3)).toBe(0);
    expect(aspectIndex(5, 0.3)).toBe(1);
    expect(aspectIndex(8, 0.21)).toBe(2);
  });
});

describe('deadfall view (#247)', () => {
  const world = worldForSeed('client-terrain');

  it('turns each model onto its collider axis, scaled to its length and radius', () => {
    for (const log of world.logs.slice(0, 50)) {
      const aspect = aspectIndex(log.length, log.radius);
      const col = logCollider(log);
      const q = col.rotation;
      const dir = new Vector3(0, 1, 0).applyQuaternion(new Quaternion(q.x, q.y, q.z, q.w));
      const c = new Vector3(col.position.x, col.position.y, col.position.z);
      for (const flip of [false, true]) {
        const m = logMatrix(log, aspect, flip, 0.2);
        // The model's ends land on the ends of the collider's axis (either way round) ...
        const end = new Vector3(0, modelLength(aspect) / 2, 0).applyMatrix4(m);
        const tip = c.clone().addScaledVector(dir, flip ? -log.length / 2 : log.length / 2);
        expect(end.distanceTo(tip)).toBeLessThan(1e-6);
        // ... and its rim is the log's radius out from the axis.
        const rim = new Vector3(LOG_MODEL_RADIUS, 0, 0).applyMatrix4(m);
        expect(rim.distanceTo(c)).toBeCloseTo(log.radius, 6);
      }
    }
  });

  it('draws logs near the eye in detail, further ones light, and none past the fog', () => {
    const view = createDeadfallView(world.logs);
    const log = world.logs[Math.floor(world.logs.length / 2)] as Log;
    view.update({ x: log.x, z: log.z });
    const d = (l: Log) => Math.hypot(l.x - log.x, l.z - log.z);
    const near = world.logs.filter((l) => d(l) <= LOG_NEAR_DISTANCE).length;
    const far = world.logs.filter(
      (l) => d(l) > LOG_NEAR_DISTANCE && d(l) <= LOG_DRAW_DISTANCE,
    ).length;
    expect(view.drawn).toEqual({ near, far });
    const total = view.meshes.reduce((n, m: InstancedMesh) => n + m.count, 0);
    expect(total).toBe(near + far);
    expect(near).toBeGreaterThan(0);
    view.dispose();
  });
});

describe('?spawn=deadfall (#247 review captures)', () => {
  it('is honoured only in test builds', () => {
    expect(wantsTestSpawn('?kit=1&spawn=deadfall', true)).toBe('deadfall');
    expect(wantsTestSpawn('?kit=1&spawn=deadfall', false)).toBeNull();
    expect(wantsTestSpawn('?kit=1&spawn=deadfall-x', true)).toBeNull();
    expect(wantsTestSpawn('?kit=1&spawn=enemy.practice-hollowed', true)).toBe(
      'enemy.practice-hollowed',
    );
    expect(wantsTestSpawn('?kit=1&spawn=enemy.', true)).toBeNull();
  });

  it('stands the player just +Z of a sloped log, which the opening camera (yaw 0) faces', async () => {
    const world = worldForSeed('client-terrain');
    let sim: simModule.Sim | null = null;
    const host = new LocalGameHost(
      { seed: 'client-terrain', displayName: 'Solo', world, spawnNear: 'deadfall' },
      () => {},
      () => 0,
    );
    await host.start(
      { initSim: simModule.initSim, createSim: (options) => (sim = simModule.createSim(options)) },
      false,
    );
    const m = (sim as simModule.Sim | null)!.getPlayerMotion(LOCAL_PLAYER_ID)!;
    const log = world.logs
      .map((l) => ({ l, d: Math.hypot(l.x - m.x, l.z - m.z) }))
      .sort((a, b) => a.d - b.d)[0]!.l;
    expect(Math.abs(log.pitch)).toBeGreaterThan(0.08);
    expect(m.x).toBeCloseTo(log.x, 6);
    expect(m.z - log.z).toBeCloseTo(log.radius + 2.2, 6);
    expect(m.yaw).toBe(0);
    // Forward (−sin yaw, −cos yaw) points at the log.
    const fx = -Math.sin(m.yaw);
    const fz = -Math.cos(m.yaw);
    expect(fx * (log.x - m.x) + fz * (log.z - m.z)).toBeGreaterThan(log.radius + 2.1);
    host.stop();
  });
});

describe('deadfall shadows (#247 review)', () => {
  // three draws a caster's back faces into the shadow map by default: for a round log that is
  // its underside, and the key light's normal bias then lifts the ground's lookup inside the
  // log, leaving a lit strip between the log and its shadow (the log looks like it floats).
  it('cast from their front faces, so the shadow meets the contact line', () => {
    const view = createDeadfallView(worldForSeed('test-scene').logs.slice(0, 40));
    for (const mesh of view.meshes) {
      expect(mesh.castShadow).toBe(true);
      expect((mesh.material as Material).shadowSide).toBe(FrontSide);
    }
    view.dispose();
  });
});

describe('deadfall underside rests on the ground (#247 review)', () => {
  it("turns the model's underside (+X) to face down, whatever the log's heading", () => {
    for (let i = 0; i < 16; i++) {
      const yaw = (i / 16) * Math.PI * 2;
      const log: Log = { x: 0, y: 0, z: 0, yaw, pitch: 0.08, length: 3, radius: 0.3, featureId: 0 };
      for (const flip of [false, true]) {
        const m = logMatrix(log, 0, flip, 0);
        const o = new Vector3().applyMatrix4(m);
        const down = new Vector3(LOG_MODEL_RADIUS, 0, 0).applyMatrix4(m).sub(o).normalize();
        // Straight down, give or take the log's pitch.
        expect(down.y).toBeLessThan(-0.99);
      }
    }
  });

  it('leaves no daylight under any drawn log: every stretch of its underside meets the ground', () => {
    // Measured, not assumed: the drawn model of every log in a world, against the drawn ground.
    // In each 0.45 m stretch along the log (end caps aside) its lowest point must be within 1 cm
    // of the ground or below it. Before the fix a third of the logs cleared it by up to 14 cm.
    const world = worldForSeed('test-scene');
    const models = [];
    for (let a = 0; a < LOG_ASPECTS.length; a++) {
      for (let s = 0; s < LOG_SHAPES; s++) models.push(buildLogModel(a, s, 'NEAR'));
    }
    const v = new Vector3();
    let worst = -Infinity;
    for (const log of world.logs) {
      const inst = logInstance(log);
      const pos = models[inst.variant]!.getAttribute('position') as BufferAttribute;
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        lo = Math.min(lo, pos.getY(i));
        hi = Math.max(hi, pos.getY(i));
      }
      const slices = Math.max(3, Math.floor((hi - lo) / 0.45));
      const low = new Array<number>(slices).fill(Infinity);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i);
        const b = Math.min(slices - 1, Math.floor(((v.y - lo) / (hi - lo)) * slices));
        v.applyMatrix4(inst.matrix);
        low[b] = Math.min(low[b]!, v.y - sampleTerrainMesh(world.heightmap, v.x, v.z));
      }
      for (let b = 1; b < slices - 1; b++) worst = Math.max(worst, low[b]!);
    }
    expect(world.logs.length).toBeGreaterThan(500);
    expect(worst).toBeLessThan(0.01);
  });
});

describe('the look of a fallen log (#259)', () => {
  const compile = (moss: Texture | null) => {
    const { material } = createLogMaterial(moss);
    const { vertexShader, fragmentShader } = ShaderLib.standard;
    const shader = { vertexShader, fragmentShader, uniforms: {} as Record<string, unknown> };
    material.onBeforeCompile(shader as never, null as never);
    return shader;
  };

  it('wears the forest floor’s moss scan when it has one, and compiles without', () => {
    const moss = new Texture();
    const with_ = compile(moss);
    expect((with_.uniforms.uMossMap as { value: Texture }).value).toBe(moss);
    expect(with_.fragmentShader).toContain('texture2D(uMossMap');
    const without = compile(null);
    expect(without.uniforms.uMossMap).toBeUndefined();
    expect(without.fragmentShader).not.toContain('uMossMap');
  });

  it('gets light from above in deep shade by day, so it is never a flat black shape', () => {
    const glsl = compile(null).fragmentShader;
    const at = glsl.indexOf('float logSky');
    expect(at).toBeGreaterThan(glsl.indexOf('#include <lights_fragment_end>'));
    const floor = glsl.slice(at, glsl.indexOf('#endif', at));
    expect(floor).toContain('indirectDiffuse += diffuseColor.rgb * hfDay');
    expect(floor).toContain('clamp(vHfShade, 0.0, 1.0)');
    // A cut end faces sideways and may be turned from all light: it gets as much as the top.
    expect(floor).toMatch(/logSky = mix\(logSky, max\(logSky, 0\.85\), vWood\)/);
    expect(floor).toMatch(/0\.6 \* vWood/);
  });
});
