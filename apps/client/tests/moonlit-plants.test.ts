import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { runInThisContext } from 'node:vm';
import { GroundCoverType } from '@fch/content';
import { Color, type Material, ShaderLib, type Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import {
  createForestMaterials,
  FLOOR_LIGHT,
  MOON_GREY,
  MOONLIT,
  MOSS_TINT,
} from '../src/scenes/forest/forest-materials';
import { isUndergrowth } from '../src/scenes/forest/undergrowth-models';

interface Ktx2File {
  startTranscoding(): number;
  getImageTranscodedSizeInBytes(level: number, layer: number, face: number, format: number): number;
  transcodeImage(
    out: Uint8Array,
    level: number,
    layer: number,
    face: number,
    format: number,
    ...flags: number[]
  ): number;
  close(): void;
}
interface Basis {
  initializeBasis(): void;
  KTX2File: new (bytes: Uint8Array) => Ktx2File;
}
const RGBA32 = 13;

/** Mean linear colour of a shipped texture, as the GPU averages it. */
async function meanOf(path: string): Promise<Color> {
  // The transcoder is a CommonJS script inside an ES module package: run it as one.
  const js = createRequire(import.meta.url).resolve(
    'three/examples/jsm/libs/basis/basis_transcoder.js',
  );
  const module = { exports: null as null | ((o: object) => Promise<Basis>) };
  runInThisContext(`(function (module, exports, require, __filename, __dirname) {
${readFileSync(js, 'utf8')}
})`)(module, {}, createRequire(js), js, dirname(js));
  const basis = await module.exports!({ wasmBinary: readFileSync(js.replace('.js', '.wasm')) });
  basis.initializeBasis();
  const file = new basis.KTX2File(new Uint8Array(readFileSync(new URL(path, import.meta.url))));
  file.startTranscoding();
  const level = 3;
  const out = new Uint8Array(file.getImageTranscodedSizeInBytes(level, 0, 0, RGBA32));
  expect(file.transcodeImage(out, level, 0, 0, RGBA32, 0, -1, -1)).toBeTruthy();
  file.close();
  const sum = new Color(0, 0, 0);
  const texel = new Color();
  for (let i = 0; i < out.length; i += 4)
    sum.add(texel.setRGB(out[i]! / 255, out[i + 1]! / 255, out[i + 2]! / 255, 'srgb'));
  return sum.multiplyScalar(4 / out.length);
}

const luma = (c: Color) => 0.3 * c.r + 0.6 * c.g + 0.1 * c.b;
/** The leaf shader's night colour (`fchMoonlit`). */
function moonlit(c: Color, { colour, light }: { colour: number; light: number }): Color {
  const grey = new Color(...MOON_GREY).multiplyScalar(luma(c));
  return grey.lerp(c, colour).multiplyScalar(light);
}
const saturation = (c: Color) => 1 - Math.min(c.r, c.g, c.b) / Math.max(c.r, c.g, c.b);
const hue = (c: Color) => c.getHSL({ h: 0, s: 0, l: 0 }).h * 360;

describe('plants at night, out of any lamp (#259)', () => {
  // The baked art averages out at the content colour (`foliageTint`), shaded towards the root.
  const plants = gameContent()
    .all(GroundCoverType)
    .filter((c) => c.alive && isUndergrowth(c.form));

  it('match the ground they stand on in hue, saturation and brightness', async () => {
    const moss = await meanOf('../public/assets/core/textures/forest-floor-moss.ktx2');
    const ground = moss.multiply(new Color(...MOSS_TINT)).multiplyScalar(FLOOR_LIGHT);
    expect(plants.length).toBeGreaterThan(3);
    const near = (leaf: Color, rule: { colour: number; light: number }) => {
      const night = moonlit(leaf, rule);
      const ratio = luma(night) / luma(ground);
      return {
        hue: Math.abs(hue(night) - hue(ground)) < 30,
        saturation: Math.abs(saturation(night) - saturation(ground)) < 0.2,
        brightness: ratio > 0.6 && ratio < 1.5,
      };
    };
    for (const p of plants) {
      const leaf = new Color(p.color).lerp(new Color(p.colorAlt ?? p.color), 0.5);
      leaf.multiplyScalar(0.67);
      expect({ id: p.id, ...near(leaf, MOONLIT.plant) }).toEqual({
        id: p.id,
        hue: true,
        saturation: true,
        brightness: true,
      });
      // The rule crowns use against the sky: on the ground it made plants look dead.
      expect(near(leaf, MOONLIT.crown).saturation).toBe(false);
    }
  });

  it('get that colour from the shader, and crowns keep theirs', () => {
    const { leaves } = createForestMaterials(null);
    const card = (m: Material) => {
      const { vertexShader, fragmentShader } = ShaderLib.lambert;
      const shader = {
        vertexShader,
        fragmentShader,
        uniforms: {} as Record<string, { value: Vector4 }>,
      };
      m.onBeforeCompile(shader as never, null as never);
      expect(shader.fragmentShader).toContain('mix( fchCard.z, 1.0, fchDay )');
      expect(shader.fragmentShader).toContain('* mix( fchCard.w, 1.0, fchDay )');
      return shader.uniforms.fchCard!.value;
    };
    const { plant, crown } = MOONLIT;
    expect(card(leaves.undergrowth).toArray().slice(2)).toEqual([plant.colour, plant.light]);
    expect(card(leaves.canopy).toArray().slice(2)).toEqual([crown.colour, crown.light]);
    // One program between them.
    expect(leaves.undergrowth.customProgramCacheKey()).toBe(leaves.canopy.customProgramCacheKey());
  });
});
