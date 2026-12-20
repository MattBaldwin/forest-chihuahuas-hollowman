import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BoxGeometry,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  ShaderChunk,
  ShaderLib,
  SRGBColorSpace,
} from 'three';
import { describe, expect, it } from 'vitest';
import { rigAssets, rigTextures } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import {
  applySurfaces,
  DetailMaterial,
  EYE,
  HAIR_CARD_COVERAGE,
  isHairKind,
  meshUnitScale,
  patchShader,
  prepareDetailMap,
  SHADER_HOOKS,
  type SurfaceKind,
  type SurfaceSpec,
} from '../src/characters/surfaces';

const SKIN: SurfaceSpec = {
  kind: 'skin',
  detail: 'textures/skin-detail',
  tile: 0.08,
  normalScale: 0.35,
  roughness: 0.55,
  roughnessDetail: 0.5,
  albedoDetail: 0.4,
};

/** The standard material's shaders, with chunks unexpanded (as onBeforeCompile sees them). */
const standard = () => ({
  vertexShader: ShaderLib.standard.vertexShader,
  fragmentShader: ShaderLib.standard.fragmentShader,
});

describe('detail material shaders', () => {
  it("finds every hook in this three version's chunks", () => {
    const { vertexShader, fragmentShader } = standard();
    expect(vertexShader).toContain(SHADER_HOOKS.vertexPars);
    expect(vertexShader).toContain(SHADER_HOOKS.vertexMain);
    for (const hook of [
      SHADER_HOOKS.fragmentPars,
      SHADER_HOOKS.fragmentSample,
      SHADER_HOOKS.fragmentRoughness,
      SHADER_HOOKS.fragmentNormal,
    ]) {
      expect(fragmentShader).toContain(hook);
    }
    expect(fragmentShader).toContain('#include <lights_physical_pars_fragment>');
    expect(ShaderChunk.lights_physical_pars_fragment).toContain(SHADER_HOOKS.skinDiffuse);
  });

  it.each<SurfaceKind>(['skin', 'cloth', 'hair', 'hairShell', 'hairCard', 'stubble', 'brow'])(
    'patches a %s shader with its defines',
    (kind) => {
      const shader = standard();
      patchShader(shader, kind, ShaderChunk.lights_physical_pars_fragment, true);
      expect(shader.fragmentShader).toContain('uFchDetail');
      expect(shader.vertexShader).toContain('vFchPos');
      const triplanar = kind === 'skin' || kind === 'cloth';
      expect(shader.fragmentShader.includes('#define FCH_TRIPLANAR')).toBe(triplanar);
      expect(shader.fragmentShader.includes('#define FCH_MACRO')).toBe(triplanar);
      expect(shader.fragmentShader.includes('#define FCH_SHELL')).toBe(kind === 'hairShell');
      expect(shader.fragmentShader.includes('#define FCH_BROW')).toBe(kind === 'brow');
      expect(shader.fragmentShader.includes('#define FCH_CARD')).toBe(kind === 'hairCard');
      expect(shader.fragmentShader.includes('#define FCH_HAIRLINE')).toBe(kind === 'hair');
      const hair = isHairKind(kind);
      expect(shader.fragmentShader.includes('#define FCH_HAIR\n')).toBe(hair);
      // Skin and hair expand the lights chunk: skin swaps in its wrapped, red-shifted diffuse,
      // hair adds its strand highlights (each under its own define).
      expect(shader.fragmentShader.includes('#define FCH_SKIN')).toBe(kind === 'skin');
      const lit = kind === 'skin' || hair;
      expect(shader.fragmentShader.includes('#include <lights_physical_pars_fragment>')).toBe(!lit);
      expect(shader.fragmentShader.includes('uFchWrap )')).toBe(lit);
      expect(shader.fragmentShader.includes('fchStrandDir + geometryNormal * ( HAIR_SHIFT')).toBe(
        lit,
      );
    },
  );

  it('fails loudly when a hook is missing (a three upgrade moved it)', () => {
    expect(() => patchShader({ vertexShader: '', fragmentShader: '' }, 'cloth', '')).toThrow(
      /hook not found/,
    );
  });
});

describe('DetailMaterial', () => {
  it('sets each kind up for how it draws', () => {
    const shell = new DetailMaterial({ ...SKIN, kind: 'hairShell' });
    expect(shell.alphaTest).toBe(0.5);
    expect(shell.alphaToCoverage).toBe(true);
    expect(shell.side).toBe(DoubleSide);
    // Cards: coverage straight to multisample coverage (soft strand ends, no threshold cut),
    // seen from both sides.
    const card = new DetailMaterial({ ...SKIN, kind: 'hairCard' });
    expect(card.alphaTest).toBe(0);
    expect(card.alphaToCoverage).toBe(true);
    expect(card.side).toBe(DoubleSide);
    // The under-layer: its edges fade out as a soft gradient through coverage, single-sided.
    const hair = new DetailMaterial({ ...SKIN, kind: 'hair' });
    expect(hair.alphaTest).toBe(0);
    expect(hair.alphaToCoverage).toBe(true);
    expect(hair.side).not.toBe(DoubleSide);
    const stubble = new DetailMaterial({ ...SKIN, kind: 'stubble' });
    expect(stubble.transparent).toBe(true);
    expect(stubble.depthWrite).toBe(false);
    // Brows are soft hair over skin: blended, not alpha-tested.
    const brow = new DetailMaterial({ ...SKIN, kind: 'brow' });
    expect(brow.transparent).toBe(true);
    expect(brow.depthWrite).toBe(false);
    expect(brow.alphaTest).toBe(0);
    expect(new DetailMaterial(SKIN).customProgramCacheKey()).toBe('fch-detail-skin');
  });

  it('keeps its surface, maps and units through clone (characters clone their rig)', () => {
    const map = new DataTexture();
    const m = new DetailMaterial(SKIN, map);
    m.unitScale = 0.25;
    m.color.set('#a0704f');
    const c = m.clone();
    expect(c).toBeInstanceOf(DetailMaterial);
    expect(c.surface).toBe(SKIN);
    expect(c.detailMap).toBe(map);
    expect(c.unitScale).toBe(0.25);
    expect(c.color.getHexString()).toBe('a0704f');
  });

  it('draws eyes from their colour map with the eye shader (parallax iris, lids, catchlight)', () => {
    const map = new DataTexture();
    const eye = new DetailMaterial(
      { ...SKIN, kind: 'eye', detail: 'textures/eye', roughness: 0.08 },
      map,
    );
    expect(eye.map).toBe(map);
    expect(map.colorSpace).toBe(SRGBColorSpace);
    expect(eye.roughness).toBeLessThan(0.15);
    const shader = { ...standard(), uniforms: {} } as never as {
      fragmentShader: string;
      uniforms: Record<string, unknown>;
    };
    eye.onBeforeCompile(shader as never);
    expect(shader.fragmentShader).toContain('#define FCH_EYE');
    expect(shader.fragmentShader).toContain(`#define EYE_DEPTH ${EYE.depth.toFixed(4)}`);
    // The sclera takes the skin's wrapped diffuse, and every light adds a cornea glint.
    expect(shader.fragmentShader).toContain('#if defined( FCH_SKIN ) || defined( FCH_EYE )');
    expect(shader.fragmentShader).toContain('EYE_GLINT');
    expect(eye.customProgramCacheKey()).toBe('fch-detail-eye');
    expect(eye.clone().map).toBe(map);
  });

  it("scales hair-card coverage per mip level with the map's own coverage-preserving factors", () => {
    expect(HAIR_CARD_COVERAGE.scales[0]).toBe(1);
    expect(HAIR_CARD_COVERAGE.scales.length).toBe(10);
    for (const s of HAIR_CARD_COVERAGE.scales) expect(s).toBeGreaterThanOrEqual(1);
    const card = new DetailMaterial({ ...SKIN, kind: 'hairCard' });
    const shader = { ...standard(), uniforms: {} } as never as {
      fragmentShader: string;
      uniforms: Record<string, { value: unknown }>;
    };
    card.onBeforeCompile(shader as never);
    expect(shader.fragmentShader).toContain(
      `#define FCH_COVERAGE_LEVELS ${HAIR_CARD_COVERAGE.scales.length}`,
    );
    expect(shader.uniforms.uFchCoverage!.value).toBe(HAIR_CARD_COVERAGE.scales);
  });

  it('prepares detail maps to tile', () => {
    const t = prepareDetailMap(new DataTexture());
    expect([t.wrapS, t.wrapT]).toEqual([RepeatWrapping, RepeatWrapping]);
    expect(t.anisotropy).toBeGreaterThan(1);
  });
});

describe('applySurfaces', () => {
  it('measures metres per mesh unit through the node scale', () => {
    const mesh = new Mesh(new BoxGeometry(2, 1, 1));
    mesh.scale.setScalar(0.5);
    const root = new Group().add(mesh);
    root.updateMatrixWorld(true);
    expect(meshUnitScale(mesh)).toBeCloseTo(0.5, 5);
  });

  it('swaps named materials for detail materials, keeping colour, and leaves others alone', () => {
    const skin = new MeshStandardMaterial({ name: 'Skin', color: '#c08060' });
    const eyes = new MeshStandardMaterial({ name: 'Eyes' });
    const mesh = new Mesh(new BoxGeometry(), [skin, eyes]);
    mesh.scale.setScalar(2);
    const root = new Group().add(mesh);
    const map = new DataTexture();
    applySurfaces(root, { Skin: SKIN }, new Map([[SKIN.detail, map]]));
    const [a, b] = mesh.material as MeshStandardMaterial[];
    expect(a).toBeInstanceOf(DetailMaterial);
    const d = a as DetailMaterial;
    expect(d.name).toBe('Skin');
    expect(d.detailMap).toBe(map);
    expect(d.color.getHexString()).toBe('c08060');
    expect(d.unitScale).toBeCloseTo(2, 5);
    expect(b).toBe(eyes);
    expect(d.vertexColors).toBe(false);
    // A second pass is a no-op.
    applySurfaces(root, { Skin: SKIN }, new Map());
    expect((mesh.material as MeshStandardMaterial[])[0]).toBe(a);
  });

  it('keeps vertex colours (painted lips and flush) on the detail material', () => {
    const skin = new MeshStandardMaterial({ name: 'Skin', vertexColors: true });
    const mesh = new Mesh(new BoxGeometry(), skin);
    applySurfaces(new Group().add(mesh), { Skin: SKIN }, new Map());
    expect((mesh.material as DetailMaterial).vertexColors).toBe(true);
  });
});

describe('player rig surfaces', () => {
  const textures = fileURLToPath(new URL('../public/assets/core/', import.meta.url));

  it('every surface detail map ships, and loads with the rig', () => {
    for (const rig of Object.values(PLAYER_RIGS)) {
      const maps = rigTextures(rig);
      expect(maps.length).toBeGreaterThan(0);
      for (const ref of maps) {
        expect(existsSync(`${textures}${ref}.ktx2`), ref).toBe(true);
        expect(rigAssets(rig)).toContain(ref);
      }
      // Hair and frame stay orthogonal: both bodies share one surface map.
      expect(rig.appearance.surfaces).toBe(PLAYER_RIGS.MASCULINE.appearance.surfaces);
    }
  });
});
