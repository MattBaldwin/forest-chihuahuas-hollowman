import {
  CylinderGeometry,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Raycaster,
  ShaderMaterial,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import type { CameraCollider } from '../src/camera/camera-collider';
import { DEFAULT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';
import {
  OCCLUDER_FADE,
  OCCLUDER_TARGET_HEIGHT,
  OccluderFade,
  occlusionCut,
  plant,
  roomScale,
  trunk,
} from '../src/engine/look/occluder-fade';

/**
 * #254, owner-view shots 04 and 05: the camera never enters the player, and scenery between the
 * camera and the player never hides them.
 */

/** Distance from `p` to the player's body axis (feet at the origin, up to `top`). */
function fromBody(p: { x: number; y: number; z: number }, top: number): number {
  const y = Math.min(top, Math.max(0, p.y));
  return Math.hypot(p.x, p.y - y, p.z);
}

/** Everything collides `at` metres along any sweep: a tree or wall hard against the player. */
const blockedAt = (at: number): CameraCollider => ({
  sweepSphere: () => at,
  castRay: () => null,
});

describe('the camera never enters the player (#254, owner-view 04)', () => {
  const aspects = [390 / 844, 844 / 390, 16 / 9];
  it('holds the camera outside the body for any look, shoulder, aim and pull-in', () => {
    let closest = Infinity;
    for (const aspect of aspects)
      for (const at of [0, 0.05, 0.2, 0.5, 1, null])
        for (const yaw of [0, 1.1, 2.5, -2])
          for (const pitch of [-1.4, -0.6, 0, 0.7, 1.4])
            for (const side of [1, -1] as const)
              for (const aiming of [false, true]) {
                const cam = new ThirdPersonCamera();
                cam.setAspect(aspect);
                if (at !== null) cam.setCollider(blockedAt(at));
                const input = { focus: { x: 0, y: 0, z: 0 }, yaw, pitch, aiming, side };
                for (let i = 0; i < 90; i++) {
                  const p = cam.update(input, 1 / 60);
                  closest = Math.min(closest, fromBody(p, cam.rig.bodyTop));
                }
              }
    expect(closest).toBeGreaterThanOrEqual(DEFAULT_CAMERA.bodyClearance - 1e-6);
  });

  it('turned side-on against a tree, the head is in front of the camera, not around it', () => {
    // Shot 04: the stick pushed sideways turns the body side-on; a trunk right behind the
    // shoulder point pulls the boom in as far as it goes.
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    cam.setCollider(blockedAt(0));
    const input = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: Math.PI / 2,
      pitch: 0,
      aiming: false,
      side: 1 as const,
    };
    let p = cam.update(input, 1 / 60);
    for (let i = 0; i < 120; i++) p = cam.update(input, 1 / 60);
    expect(fromBody(p, cam.rig.bodyTop)).toBeGreaterThanOrEqual(cam.rig.bodyClearance - 1e-6);
    // The head is ahead of the near plane and on screen.
    cam.camera.updateMatrixWorld();
    const head = new Vector3(0, 1.65, 0).applyMatrix4(cam.camera.matrixWorldInverse);
    expect(-head.z).toBeGreaterThan(0.3);
    const ndc = new Vector3(0, 1.65, 0).project(cam.camera);
    expect(Math.abs(ndc.x)).toBeLessThan(1);
    expect(Math.abs(ndc.y)).toBeLessThan(1);
  });
});

describe('scenery between the camera and the player is cut away (#254, owner-view 05)', () => {
  /** A conifer trunk and crown 1.5 m in front of the camera, square on the line to the player. */
  function scriptedOcclusion(aspect: number) {
    const cam = new ThirdPersonCamera();
    cam.setAspect(aspect);
    // Walking toward the camera: the view looks back at the player's front.
    const input = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      aiming: false,
      side: 1 as const,
    };
    let p = cam.update(input, 1 / 60);
    for (let i = 0; i < 300; i++) p = cam.update(input, 1 / 60);
    const eye = new Vector3(p.x, p.y, p.z);
    const chest = new Vector3(0, 1, 0);
    const toward = chest.clone().sub(eye).normalize();
    const at = eye.clone().addScaledVector(toward, 1.5);
    // A crown 1.6 m across, from the ground to well above the camera: it hides the whole player.
    const tree = new Mesh(new CylinderGeometry(0.8, 0.8, 8, 24), new MeshBasicMaterial());
    tree.position.set(at.x, 4, at.z);
    tree.updateMatrixWorld();
    cam.camera.updateMatrixWorld();
    return { cam, eye, tree };
  }

  for (const [name, aspect] of [
    ['portrait', 390 / 844],
    ['landscape', 844 / 390],
  ] as const) {
    it(`${name}: without the cut the tree hides the player; with it the body shows`, () => {
      const { eye, tree } = scriptedOcclusion(aspect);
      const ray = new Raycaster();
      const feet = { x: 0, y: 0, z: 0 };
      let blocked = 0;
      let seen = 0;
      let total = 0;
      // Points over the body: head, shoulders, chest, hips, knees (the feet may stay behind
      // ground cover, which is never cut).
      for (const y of [1.7, 1.5, 1.3, 1.1, 0.9, 0.7, 0.5])
        for (const x of [-0.2, 0, 0.2]) {
          total++;
          const target = new Vector3(x, y, 0);
          const dir = target.clone().sub(eye);
          const dist = dir.length();
          ray.set(eye, dir.normalize());
          ray.far = dist;
          const hits = ray.intersectObject(tree);
          if (hits.length === 0) {
            seen++;
            continue;
          }
          blocked++;
          // Every surface of the tree on the way is cut fully where it covers
          // the body.
          if (hits.every((h) => occlusionCut(h.point, eye, feet) >= 0.999)) seen++;
        }
      expect(blocked).toBe(total);
      expect(seen / total).toBeGreaterThanOrEqual(0.95);
    });
  }

  it('never cuts what is beside or behind the player, or near the ground', () => {
    const eye = { x: 0.3, y: 3.2, z: 4.6 };
    const feet = { x: 0, y: 0, z: 0 };
    // Behind the player, on the camera's line.
    expect(occlusionCut({ x: 0, y: 0.8, z: -1 }, eye, feet)).toBe(0);
    // Within the margin in front of them.
    expect(occlusionCut({ x: 0, y: 1.1, z: OCCLUDER_FADE.margin * 0.5 }, eye, feet)).toBe(0);
    // Off to the side.
    expect(occlusionCut({ x: 2.5, y: 2, z: 2 }, eye, feet)).toBe(0);
    // Ground cover under the line.
    expect(occlusionCut({ x: 0.2, y: OCCLUDER_FADE.floor * 0.8, z: 2 }, eye, feet)).toBe(0);
    // On the line, halfway: cut.
    expect(occlusionCut({ x: 0.15, y: 2.1, z: 2.3 }, eye, feet)).toBe(1);
  });
});

describe('the occluder fade with the camera close in (#277)', () => {
  // The #257 lane's pose: the boom held short, a trunk between the camera and the player. A fixed
  // 0.6 m uncut margin left a straight-edged slab of bark over the face and chest.
  for (const boom of [0.6, 0.9, 1.2, 1.5]) {
    it(`cuts a trunk between them over the face and chest at a ${boom} m boom`, () => {
      const feet = { x: 0, y: 0, z: 0 };
      const chest = new Vector3(0, OCCLUDER_TARGET_HEIGHT, 0);
      // Behind and a little above the chest, as the rig puts it.
      const eye = chest.clone().add(new Vector3(0.15, 0.35, 1).normalize().multiplyScalar(boom));
      // Its near side 55% of the way to the chest (a slim trunk or post when the boom is short),
      // where the old fixed margin left it uncut at every one of these lengths.
      const r = Math.min(0.29, 0.15 * boom);
      const trunk = new Mesh(new CylinderGeometry(r, r, 8, 24), new MeshBasicMaterial());
      const mid = eye.clone().lerp(chest, 0.55 + r / boom);
      trunk.position.set(mid.x, 4, mid.z);
      trunk.updateMatrixWorld();
      const ray = new Raycaster();
      let blocked = 0;
      let seen = 0;
      for (const y of [1.0, 1.15, 1.3, 1.45])
        for (const x of [-0.08, 0, 0.08]) {
          const target = new Vector3(x, y, 0);
          const dir = target.clone().sub(eye);
          ray.set(eye, dir.clone().normalize());
          ray.far = dir.length();
          const hits = ray.intersectObject(trunk);
          if (hits.length === 0) continue;
          blocked++;
          if (hits.every((h) => occlusionCut(h.point, eye, feet) >= 0.999)) seen++;
        }
      expect(blocked).toBeGreaterThan(0);
      expect(seen).toBe(blocked);
    });
  }

  it('keeps the 0.6 m margin at the default boom', () => {
    const feet = { x: 0, y: 0, z: 0 };
    const eye = { x: 0.3, y: 3.2, z: 4.6 };
    expect(occlusionCut({ x: 0, y: 1.1, z: OCCLUDER_FADE.margin * 0.9 }, eye, feet)).toBe(0);
  });
});

describe('the occluder fade is a hook any material opts into (#254, for #259)', () => {
  // What three.js hands onBeforeCompile: the shader source with its standard chunks still as
  // includes, and the uniforms object.
  const compile = (material: Material, vertex: string, fragment: string) => {
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: vertex,
      fragmentShader: fragment,
    };
    material.onBeforeCompile(shader as never, {} as never);
    return shader;
  };
  const VERTEX = 'void main() {\n#include <project_vertex>\n}';
  const FRAGMENT = 'void main() {\n#include <clipping_planes_fragment>\n}';

  it('patches a built-in material and chains what was there before', () => {
    const fade = new OccluderFade();
    const material = new MeshStandardMaterial();
    let earlier = 0;
    material.onBeforeCompile = () => void earlier++;
    fade.patch(material);
    fade.patch(material); // idempotent
    const shader = compile(material, VERTEX, FRAGMENT);
    expect(earlier).toBe(1);
    expect(shader.uniforms.ocCam).toBe(fade.uniforms.ocCam);
    expect(shader.fragmentShader).toContain('discard');
    expect(material.customProgramCacheKey()).toMatch(/\|occ$/);
    expect(fade.isFaded(material)).toBe(true);
  });

  it('patches a ShaderMaterial (a leaf card) that keeps the standard chunks', () => {
    const fade = new OccluderFade();
    const card = new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT });
    fade.applyTo(new Mesh(new CylinderGeometry(), card));
    compile(card, VERTEX, FRAGMENT);
    expect(fade.isFaded(card)).toBe(true);
  });

  it('leaves alone a shader without the chunks, and a material that opts out', () => {
    const fade = new OccluderFade();
    const bare = new ShaderMaterial();
    fade.patch(bare);
    const untouched = compile(bare, 'void main() {}', 'void main() {}');
    expect(untouched.uniforms.ocCam).toBeUndefined();
    expect(fade.isFaded(bare)).toBe(false);

    const solid = new MeshStandardMaterial();
    solid.userData.occluderFade = false;
    fade.applyTo(new Mesh(new CylinderGeometry(), solid));
    expect(compile(solid, VERTEX, FRAGMENT).uniforms.ocCam).toBeUndefined();
    expect(fade.isFaded(solid)).toBe(false);
  });
});

describe('plants and trunks give way whole, never in dots (#293)', () => {
  const eye = { x: 0, y: 2.1, z: 3.4 };
  const feet = { x: 0, y: 0, z: 0 };
  const ahead = { x: 0, y: -0.2, z: -0.98 };
  const at = (x: number, z: number, size: number, shape: ReturnType<typeof plant>) =>
    roomScale({ x, y: 0, z }, size, shape, eye, feet, ahead);
  const sapling = plant(0.92, 0.25, true);

  it('a sapling between the camera and the player is gone; one beside or behind them is whole', () => {
    expect(at(0, 1.7, 2.4, sapling)).toBe(0);
    expect(at(1.6, 1.7, 2.4, sapling)).toBe(1);
    expect(at(-1.8, 0.5, 2.4, sapling)).toBe(1);
    expect(at(0, -1, 2.4, sapling)).toBe(1);
  });

  it('neither may cover the player from anywhere in front, right up to them', () => {
    for (let z = 3; z >= 0.3; z -= 0.1)
      for (const x of [-0.15, 0, 0.15]) {
        expect(at(x, z, 2.4, sapling), `sapling ${z.toFixed(1)} m in front`).toBeLessThan(0.05);
        if (z >= 0.6) expect(at(x, z, 18, trunk()), `trunk ${z.toFixed(1)} m`).toBeLessThan(0.2);
      }
  });

  it('low ferns at the player’s legs stay', () => {
    expect(at(0.3, 0.6, 1, plant(0.55))).toBe(1);
  });

  it('a trunk in the way is gone, and one just behind the player is whole', () => {
    expect(at(0, 1.6, 18, trunk())).toBe(0);
    expect(at(0, -0.8, 18, trunk())).toBe(1);
    expect(at(2, 1.6, 18, trunk())).toBe(1);
  });

  it('nothing snaps: a 5 cm step never changes a size by more than a sixth', () => {
    for (const [size, shape] of [
      [2.4, sapling],
      [18, trunk()],
    ] as const)
      for (const side of [0, 0.4, 0.8, 1.2])
        for (let z = 6; z > -3; z -= 0.05)
          expect(Math.abs(at(side, z, size, shape) - at(side, z - 0.05, size, shape))).toBeLessThan(
            1 / 6,
          );
  });

  it('no surface is cut against a pattern, and all materials share one program', () => {
    const fade = new OccluderFade();
    const compiled = [undefined, plant(1), trunk()].map((shape) => {
      const m = new MeshStandardMaterial();
      if (shape) m.userData.occluderFade = shape;
      fade.patch(m, true);
      const shader = {
        uniforms: {} as Record<string, { value: unknown }>,
        vertexShader: 'void main() {\n#include <project_vertex>\n}',
        fragmentShader:
          'void main() {\n#include <clipping_planes_fragment>\n#include <alphamap_fragment>\n}',
      };
      m.onBeforeCompile(shader as never, null as never);
      return { shader, key: m.customProgramCacheKey() };
    });
    expect(compiled.map((c) => c.shader.uniforms.ocNearOn!.value)).toEqual([1, 2, 3]);
    for (const c of compiled) {
      expect(c.key).toBe(compiled[0]!.key);
      expect(c.shader.vertexShader).toBe(compiled[0]!.shader.vertexShader);
      expect(c.shader.fragmentShader).toBe(compiled[0]!.shader.fragmentShader);
      expect(c.shader.fragmentShader).not.toMatch(/gl_FragCoord|noise/i);
      for (const text of [c.shader.vertexShader, c.shader.fragmentShader])
        expect(text.split('{').length).toBe(text.split('}').length);
    }
  });
});
