/** Contact shadows (#198): one pooled blob per character, sized from its feet, fading as it rises. */
import {
  type Material,
  Matrix4,
  type Mesh,
  type MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderLib,
  Vector3,
  ZeroFactor,
} from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import {
  CONTACT_FLOOR,
  CONTACT_SHADOW,
  contactBlobMaterial,
  CONTACT_SHADOW_ORDER,
  GROUND_ORDER,
  ContactShadows,
  contactShadowStrength,
  type Footprint,
} from '../src/engine/contact-shadows';
import {
  contactFloor,
  contactShade,
  dropContactShade,
} from '../src/scenes/look-trial/contact-shade';
import { loadRealRig } from './fixtures/real-rig';

const foot = (over: Partial<Footprint> = {}): Footprint => ({
  x: 0,
  z: 0,
  ground: 0,
  radius: 0.25,
  height: 0,
  ...over,
});

/** The tone a blob's material darkens toward, as its shader gets it. */
function floorOf(material: MeshBasicMaterial): { value: { r: number; g: number; b: number } } {
  const { vertexShader, fragmentShader } = ShaderLib.basic;
  const shader = { uniforms: {} as Record<string, never>, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, null as never);
  expect(shader.fragmentShader).toContain('vec4( blobFloor, diffuseColor.r )');
  return shader.uniforms.blobFloor!;
}

describe('the floor of the shade (#326)', () => {
  it('stops at a tone by day under the characters, is black by night, and never touches the trees', () => {
    const pool = new ContactShadows(1);
    const [body, boots, tree] = [
      pool.mesh.material as MeshBasicMaterial,
      contactShade(),
      contactBlobMaterial(),
    ].map(floorOf);
    expect(body).toBe(CONTACT_FLOOR);
    expect(boots).toBe(CONTACT_FLOOR);
    contactFloor(1);
    expect(body!.value.r).toBeGreaterThan(0.01);
    // (Still a shade: earth in the sun is ten times as light.)
    expect(body!.value.r).toBeLessThan(0.04);
    expect(tree!.value.r).toBe(0);
    contactFloor(0);
    expect(body!.value.r).toBe(0);
    contactFloor(1);
    dropContactShade();
    expect(CONTACT_FLOOR.value.r, 'the next game may have no such look').toBe(0);
    // One program for all of them.
    expect(boots).toBe(body);
    expect(contactBlobMaterial().customProgramCacheKey()).toBe(
      (pool.mesh.material as MeshBasicMaterial).customProgramCacheKey(),
    );
    pool.dispose();
  });
});

describe('contact shadow strength', () => {
  it('is full on the ground, fades with height and is gone by the fade height', () => {
    expect(contactShadowStrength(0, 5)).toBeCloseTo(CONTACT_SHADOW.strength);
    expect(contactShadowStrength(-0.02, 5)).toBeCloseTo(CONTACT_SHADOW.strength);
    const mid = contactShadowStrength(0.4, 5);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(CONTACT_SHADOW.strength);
    expect(contactShadowStrength(CONTACT_SHADOW.fadeHeight, 5)).toBe(0);
  });

  it('fades out with camera distance, where the fog hides feet anyway', () => {
    expect(contactShadowStrength(0, CONTACT_SHADOW.fadeFrom)).toBeCloseTo(CONTACT_SHADOW.strength);
    expect(contactShadowStrength(0, CONTACT_SHADOW.fadeTo)).toBe(0);
  });
});

describe('ContactShadows pool', () => {
  it('lies on sloping ground when told the slope, and level otherwise', () => {
    const slope = (x: number, z: number) => 0.3 * x - 0.2 * z;
    const m = new Matrix4();
    const off = (slopeOf: ContactShadows['slopeOf']) => {
      const pool = new ContactShadows(1);
      pool.slopeOf = slopeOf;
      pool.begin(new Vector3());
      pool.add(foot({ x: 1, z: 2, ground: slope(1, 2) }));
      pool.end();
      pool.mesh.getMatrixAt(0, m);
      return [-0.5, 0.5].flatMap((x) =>
        [-0.5, 0.5].map((y) => {
          const v = new Vector3(x, y, 0).applyMatrix4(m);
          return v.y - slope(v.x, v.z);
        }),
      );
    };
    // Every corner sits just above the slope; a level blob goes through it.
    for (const h of off(slope)) expect(h).toBeCloseTo(CONTACT_SHADOW.lift, 5);
    expect(Math.min(...off(null))).toBeLessThan(0);
  });

  it('draws one instance per caster in one mesh, and skips bad or vanished ones', () => {
    const pool = new ContactShadows(3);
    pool.begin(new Vector3());
    pool.add(foot());
    pool.add(foot({ x: 2, height: 0.3 }));
    pool.add(foot({ ground: Number.NaN }));
    pool.add(foot({ height: 5 }));
    pool.end();
    expect(pool.drawn).toBe(2);
    expect(pool.mesh.count).toBe(2);
    // Higher casters get a wider, fainter blob.
    const [a, b] = [0, 1].map((i) => {
      const m = new (pool.mesh.instanceMatrix.array.constructor as Float32ArrayConstructor)(16);
      m.set(pool.mesh.instanceMatrix.array.subarray(i * 16, i * 16 + 16));
      return { width: Math.hypot(m[0]!, m[1]!, m[2]!), dark: pool.mesh.instanceColor!.getX(i) };
    });
    expect(b!.width).toBeGreaterThan(a!.width);
    expect(b!.dark).toBeLessThan(a!.dark);
    pool.dispose();
  });

  it('gives way where the feet stand wide apart, as in a lunge (#326)', () => {
    const pool = new ContactShadows(3);
    pool.begin(new Vector3());
    for (const apart of [0, 0.7, 1.1]) pool.add(foot({ apart }));
    pool.end();
    const dark = (i: number) =>
      pool.mesh.geometry.getAttribute('instanceColor')?.getX(i) ?? pool.mesh.instanceColor!.getX(i);
    expect(dark(1)).toBeCloseTo(dark(0), 5); // a stride keeps all of it
    expect(dark(2)).toBeLessThan(dark(0) * 0.4);
    expect(dark(2)).toBeGreaterThan(0);
    pool.dispose();
  });

  it('lies on a slope, close enough to the ground to stay under a shoe sole (#262)', () => {
    const pool = new ContactShadows(1);
    pool.begin(new Vector3());
    pool.add(foot({ ground: 1, slopeX: 0.3, slopeZ: -0.2 }));
    pool.end();
    const m = new Matrix4();
    pool.mesh.getMatrixAt(0, m);
    for (const [x, y] of [
      [0.5, 0.5],
      [-0.5, 0.5],
      [0.5, -0.5],
      [-0.5, -0.5],
    ] as const) {
      const p = new Vector3(x, y, 0).applyMatrix4(m);
      const above = p.y - (1 + 0.3 * p.x - 0.2 * p.z);
      expect(above).toBeGreaterThan(0);
      expect(above).toBeLessThan(0.008);
    }
    pool.dispose();
  });

  it('is drawn after the ground and before the characters, so shoes cover it (#262)', () => {
    const pool = new ContactShadows(1);
    const material = pool.mesh.material as MeshBasicMaterial;
    // three.js draws solid things in render order, before anything transparent.
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(false);
    expect(pool.mesh.renderOrder).toBe(CONTACT_SHADOW_ORDER);
    expect(GROUND_ORDER).toBeLessThan(CONTACT_SHADOW_ORDER);
    pool.dispose();
  });

  it('leaves a character in the see-through order while it fades (#262)', async () => {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
    const orders = (transparent: boolean) => {
      const seen = new Set<number>();
      view.root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh || m.userData.fchDepthTwin === true) return;
        if ((m.material as Material).transparent === transparent) seen.add(m.renderOrder);
      });
      return [...seen];
    };
    expect(orders(false).length).toBe(1);
    expect(orders(false)[0]).toBeGreaterThan(CONTACT_SHADOW_ORDER);
    view.setOpacity(0.5);
    expect(orders(true)).toEqual([0]);
    view.setOpacity(1);
    expect(orders(false)[0]).toBeGreaterThan(CONTACT_SHADOW_ORDER);
    view.dispose();
  });

  it('never draws more than its capacity', () => {
    const pool = new ContactShadows(2);
    pool.begin(new Vector3());
    for (let i = 0; i < 5; i++) pool.add(foot({ x: i }));
    pool.end();
    expect(pool.mesh.count).toBe(2);
    pool.dispose();
  });
});

describe('character footprint', () => {
  it('goes faint with a body that is drawn faint, as it stands in the way of the view (#372)', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
    view.groundAt = () => 0;
    view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / 30);
    const pool = new ContactShadows(2);
    const dark = () => {
      pool.begin(new Vector3());
      pool.add(view.footprint(foot()));
      pool.end();
      return pool.drawn ? pool.mesh.instanceColor!.getX(0) : 0;
    };
    const solid = dark();
    view.setInTheWay(0.3);
    expect(dark()).toBeCloseTo(0.3 * solid);
    view.setInTheWay(1);
    expect(dark()).toBeCloseTo(solid);
    pool.dispose();
    view.dispose();
  });

  it('is under the feet, body-wide, on the ground standing and off it in a jump', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
    view.groundAt = () => 0;
    view.root.position.set(3, 0, -2);
    for (let i = 0; i < 10; i++) view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / 30);
    const f = view.footprint(foot());
    expect(Math.hypot(f.x - 3, f.z + 2)).toBeLessThan(0.2);
    expect(f.radius).toBeGreaterThanOrEqual(0.2);
    expect(f.radius).toBeLessThan(0.5);
    expect(Math.abs(f.height)).toBeLessThan(0.02);
    view.root.position.y = 0.6;
    for (let i = 0; i < 3; i++) view.update({ mode: 'AIRBORNE', speed: 0, vy: 2 }, 1 / 30);
    expect(view.footprint(foot()).height).toBeGreaterThan(0.4);
  });

  it('keeps its size and strength through every stride, and is as big as its caster (#310)', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
    view.groundAt = () => 0;
    const seen: Footprint[] = [];
    for (const speed of [3.6, 6.4]) {
      for (let i = 0; i < 90; i++) {
        view.update({ mode: speed > 5 ? 'SPRINT' : 'WALK', speed, vy: 0 }, 1 / 30);
        if (i >= 30) seen.push({ ...view.footprint(foot()) });
      }
    }
    const of = (f: (at: Footprint) => number) => seen.map(f);
    const wide = of((f) => f.radius);
    expect(Math.max(...wide) / Math.min(...wide)).toBeLessThan(1.02);
    const dark = of((f) => contactShadowStrength(f.height, 5));
    expect(Math.max(...dark) / Math.min(...dark)).toBeLessThan(1.05);
    view.root.scale.setScalar(0.4);
    expect(view.footprint(foot()).radius).toBeCloseTo(wide[0]! * 0.4);
    view.dispose();
  });
});

describe('the blob in fog (#259)', () => {
  it('darkens the ground, not the fog in front of it', () => {
    const m = contactBlobMaterial();
    // The fog must reach it, or the shade under a far tree is a black dash in the mist.
    expect(m.fog).toBe(true);
    // dst × (1 − k) + k × fog: three premultiplies the fogged black by k after the fog.
    expect(m.premultipliedAlpha).toBe(true);
    expect([m.blendSrc, m.blendDst]).toEqual([OneFactor, OneMinusSrcAlphaFactor]);
    const { fragmentShader } = ShaderLib.basic;
    expect(fragmentShader.indexOf('<fog_fragment>')).toBeLessThan(
      fragmentShader.indexOf('<premultiplied_alpha_fragment>'),
    );
    const shader = { fragmentShader, vertexShader: '', uniforms: {} };
    m.onBeforeCompile(shader as never, null as never);
    expect(shader.fragmentShader).toContain('diffuseColor = vec4( blobFloor, diffuseColor.r );');
    // The scene target's alpha is its coverage: left alone.
    expect([m.blendSrcAlpha, m.blendDstAlpha]).toEqual([ZeroFactor, OneFactor]);
    m.map?.dispose();
    m.dispose();
  });
});
