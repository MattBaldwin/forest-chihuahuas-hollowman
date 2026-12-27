import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BoxGeometry,
  Color,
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
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { rigAssets, rigTextures } from '../src/characters/rig-loader';
import { PLAYER_RIGS } from '../src/characters/rigs';
import {
  applySurfaces,
  DetailMaterial,
  EYE,
  isHairKind,
  meshUnitScale,
  patchShader,
  prepareDetailMap,
  HAIR_GGX_KEEP,
  CLOTH_LIGHT,
  CHARACTER_LIGHT,
  characterLight,
  DIRECT_LIGHT_PARAMETER,
  CHARACTER_FILL,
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
      SHADER_HOOKS.fill,
    ]) {
      expect(fragmentShader).toContain(hook);
    }
    expect(fragmentShader).toContain('#include <lights_physical_pars_fragment>');
    expect(ShaderChunk.lights_physical_pars_fragment).toContain(SHADER_HOOKS.skinDiffuse);
    // Hair takes three's GGX lobe back out after it is added (#211): it must come first.
    const chunk = ShaderChunk.lights_physical_pars_fragment;
    expect(chunk.indexOf(SHADER_HOOKS.ggxSpecular)).toBeGreaterThan(-1);
    expect(chunk.indexOf(SHADER_HOOKS.ggxSpecular)).toBeLessThan(
      chunk.indexOf(SHADER_HOOKS.skinDiffuse),
    );
  });

  it('keeps only a trace of the plastic GGX hotspot on hair (#211)', () => {
    const shader = standard();
    patchShader(shader, 'hair', ShaderChunk.lights_physical_pars_fragment, true);
    expect(shader.fragmentShader).toContain('#define HAIR_GGX_KEEP');
    expect(shader.fragmentShader).toContain('( 1.0 - HAIR_GGX_KEEP )');
    expect(HAIR_GGX_KEEP).toBeLessThanOrEqual(0.2);
    const skin = standard();
    patchShader(skin, 'skin', ShaderChunk.lights_physical_pars_fragment, true);
    expect(skin.fragmentShader).not.toContain('#define HAIR_GGX_KEEP');
  });

  it('lifts every character surface just out of black with a faint fill (#211)', () => {
    for (const kind of ['skin', 'cloth', 'hair', 'eye'] as SurfaceKind[]) {
      const shader = standard();
      patchShader(shader, kind, ShaderChunk.lights_physical_pars_fragment, true);
      const f = shader.fragmentShader;
      expect(f).toContain('#define CHAR_FILL vec3(');
      // Added to the indirect light before ambient occlusion, so creases stay dark.
      expect(f.indexOf('CHAR_FILL * fchFacing')).toBeLessThan(f.indexOf(SHADER_HOOKS.fill));
    }
    // Faint and cool: a fill, not a second key light.
    const [r, g, b] = CHARACTER_FILL.color;
    expect(Math.max(r, g, b)).toBeLessThan(0.08);
    expect(b).toBeGreaterThan(r);
  });

  it('wraps cloth lighting and adds a fabric sheen in the garment hue (#211)', () => {
    const cloth = standard();
    patchShader(cloth, 'cloth', ShaderChunk.lights_physical_pars_fragment, true);
    expect(cloth.fragmentShader).toContain('#define FCH_CLOTH');
    expect(cloth.fragmentShader).toContain('#define CLOTH_SHEEN ');
    // The wrapped diffuse replaces three's plain N·L for cloth.
    expect(cloth.fragmentShader).toContain('defined( FCH_CLOTH )');
    expect(CLOTH_LIGHT.wrap).toBeGreaterThan(0);
    expect(CLOTH_LIGHT.wrap).toBeLessThan(1);
    expect(CLOTH_LIGHT.hue).toBeGreaterThan(0.5);
    // Dark cloth: capped by its own reflection, or its edges and folds turn white (#262).
    expect(cloth.fragmentShader).toContain('min( CLOTH_SHEEN, fchTone * RECIPROCAL_PI )');
    expect(cloth.fragmentShader).toContain('fchEdge * fchSheen *');
    const skin = standard();
    patchShader(skin, 'skin', ShaderChunk.lights_physical_pars_fragment, true);
    expect(skin.fragmentShader).not.toContain('#define FCH_CLOTH');
  });

  it('lets a near-black surface reflect less than a plain one (#262)', () => {
    const { ShoeTrim, Shoes } = PLAYER_RIGS.MASCULINE.appearance.surfaces!;
    expect(new DetailMaterial(ShoeTrim!).metalness).toBeGreaterThan(0.5);
    expect(new DetailMaterial(Shoes!).metalness).toBe(0);
  });

  it('levels off a light too strong for the exposure, before shading with it (#260)', () => {
    expect(ShaderChunk.lights_physical_pars_fragment).toContain(DIRECT_LIGHT_PARAMETER);
    for (const kind of ['skin', 'cloth', 'hair'] as SurfaceKind[]) {
      const shader = standard();
      patchShader(shader, kind, ShaderChunk.lights_physical_pars_fragment, true);
      const f = shader.fragmentShader;
      const start = f.indexOf('void RE_Direct_Physical( const in IncidentLight fchLight,');
      const levelled = f.indexOf('directLight = fchLevelled( fchLight )');
      expect(start, kind).toBeGreaterThan(-1);
      expect(levelled, kind).toBeGreaterThan(start);
      expect(f.indexOf('irradiance = dotNL * directLight.color'), kind).toBeGreaterThan(levelled);
    }
    // Moonlight and firelight are untouched; the curve only ever rises, up to the ceiling.
    expect(characterLight(1)).toBe(1);
    expect(characterLight(CHARACTER_LIGHT.knee)).toBe(CHARACTER_LIGHT.knee);
    let last = 0;
    for (let x = 0.1; x < 5000; x *= 1.3) {
      expect(characterLight(x)).toBeGreaterThanOrEqual(last);
      last = characterLight(x);
    }
    expect(last).toBeLessThanOrEqual(CHARACTER_LIGHT.max);
  });

  it.each([0.6, 2, 8])('shows a body %s m from a flashlight lit, not white (#260)', (metres) => {
    // A companion's flashlight: 2000 cd, decay 1.6, square on.
    const raw = 2000 / metres ** 1.6;
    const lit = (hex: string, light = characterLight(raw)) => {
      const c = new Color(hex);
      return ((0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * light) / Math.PI;
    };
    const { bloomThreshold } = DEFAULT_LOOK.post;
    const DENIM = '#4a5260';
    const SHIRT = '#8a4b3c';
    const PALE_SKIN = '#f1d3c0';
    const WHITE = '#e8e8e8';
    // Without the ceiling even dark denim is past the bloom threshold: the artifact.
    expect(lit(DENIM, raw)).toBeGreaterThan(bloomThreshold);
    expect(lit(DENIM)).toBeLessThan(0.15);
    expect(lit(PALE_SKIN)).toBeLessThan(bloomThreshold);
    // Dark cloth stays darker than light cloth, by its real ratio.
    expect(lit(DENIM)).toBeLessThan(lit(WHITE) / 5);
    // Still clearly lit, as far as 8 m: that is how players spot each other.
    expect(lit(SHIRT)).toBeGreaterThan(lit(SHIRT, 1) * 2.5);
    // The sheen at the very edge of a garment does not outshine white cloth.
    expect(CLOTH_LIGHT.sheen * characterLight(raw)).toBeLessThan(lit(WHITE));
  });

  it.each<SurfaceKind>(['skin', 'cloth', 'hair', 'hairShell', 'stubble', 'brow'])(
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
      expect(shader.fragmentShader.includes('#define FCH_HAIRLINE')).toBe(kind === 'hair');
      const hair = isHairKind(kind);
      expect(shader.fragmentShader.includes('#define FCH_HAIR\n')).toBe(hair);
      // Skin, cloth and hair expand the lights chunk: skin swaps in its wrapped, red-shifted
      // diffuse, cloth its wrapped diffuse and fabric sheen (#211), hair adds its strand
      // highlights (each under its own define).
      expect(shader.fragmentShader.includes('#define FCH_SKIN')).toBe(kind === 'skin');
      const lit = kind === 'skin' || kind === 'cloth' || hair;
      expect(shader.fragmentShader.includes('#include <lights_physical_pars_fragment>')).toBe(!lit);
      expect(shader.fragmentShader.includes('uFchWrap )')).toBe(lit);
      expect(
        shader.fragmentShader.includes('fchStrandDir + geometryNormal * ( uFchHairShift.x'),
      ).toBe(lit);
      // Skin shades a soft hairline from the scalp hair's border (its points are uniforms).
      expect(shader.fragmentShader.includes('#define SCALP_POINTS')).toBe(kind === 'skin');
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
    // Scalp hair: opaque, its mass cut back at open edges to a clean antialiased line (alpha
    // test sharpened by alpha-to-coverage), single-sided.
    const hair = new DetailMaterial({ ...SKIN, kind: 'hair' });
    expect(hair.alphaTest).toBe(0.5);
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

  it('takes its sheen and hairline as uniforms: one hair program, one skin program', () => {
    const compile = (m: DetailMaterial) => {
      const shader = { ...standard(), uniforms: {} } as never as {
        fragmentShader: string;
        uniforms: Record<string, { value: unknown }>;
      };
      m.onBeforeCompile(shader as never);
      return shader;
    };
    const sheen = {
      shift: [0.1, -0.1],
      exponent: [20, 8],
      strength: [0.02, 0.05],
      rim: 0.04,
      wander: 0.1,
    } as const;
    const scalp = new DetailMaterial({ ...SKIN, kind: 'hair', scalp: true, sheen });
    const beard = new DetailMaterial({ ...SKIN, kind: 'hair' });
    // Same program, different uniforms.
    expect(scalp.customProgramCacheKey()).toBe(beard.customProgramCacheKey());
    const a = compile(scalp);
    const b = compile(beard);
    expect(a.fragmentShader).toBe(b.fragmentShader);
    expect((a.uniforms.uFchHairExponent!.value as { x: number }).x).toBe(20);
    expect((b.uniforms.uFchHairExponent!.value as { x: number }).x).toBe(90);
    expect(a.uniforms.uFchHairWander!.value).toBe(0.1);
    // The skin's hairline uniforms are the material's own objects, so a new hairstyle updates
    // them without a recompile, and a clone (one per character) gets its own copy.
    const skin = new DetailMaterial(SKIN);
    skin.scalp.count.value = 5;
    skin.scalp.points.value[0] = 3;
    const u = compile(skin).uniforms;
    expect(u.uFchScalpCount).toBe(skin.scalp.count);
    expect(u.uFchScalp).toBe(skin.scalp.points);
    const c = skin.clone();
    expect(c.scalp.count.value).toBe(5);
    expect(c.scalp.points.value[0]).toBe(3);
    expect(c.scalp.points).not.toBe(skin.scalp.points);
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
