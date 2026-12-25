/** Contact shadows (#198): one pooled blob per character, sized from its feet, fading as it rises. */
import { Matrix4, OneFactor, OneMinusSrcAlphaFactor, ShaderLib, Vector3, ZeroFactor } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import {
  CONTACT_SHADOW,
  contactBlobMaterial,
  ContactShadows,
  contactShadowStrength,
  type Footprint,
} from '../src/engine/contact-shadows';
import { loadRealRig } from './fixtures/real-rig';

const foot = (over: Partial<Footprint> = {}): Footprint => ({
  x: 0,
  z: 0,
  ground: 0,
  radius: 0.25,
  height: 0,
  ...over,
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
    expect(shader.fragmentShader).toContain('diffuseColor = vec4( vec3( 0.0 ), diffuseColor.r );');
    // The scene target's alpha is its coverage: left alone.
    expect([m.blendSrcAlpha, m.blendDstAlpha]).toEqual([ZeroFactor, OneFactor]);
    m.map?.dispose();
    m.dispose();
  });
});
