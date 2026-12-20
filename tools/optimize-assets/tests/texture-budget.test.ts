import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkAssetTextures, glbImages, ktx2Size, textureBudget } from '../src/texture-budget';

/** A KTX2 header only (enough for the size check). */
function ktx2(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(80);
  bytes.set([0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer);
  view.setUint32(20, width, true);
  view.setUint32(24, height, true);
  return bytes;
}

/** A GLB with the given images (as KTX2 headers) and extensions. */
function glb(
  sizes: [number, number][],
  extensionsUsed: string[] = ['KHR_texture_basisu'],
): Uint8Array {
  const images = sizes.map(([w, h]) => ktx2(w, h));
  let offset = 0;
  const bufferViews = images.map((img) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: img.length };
    offset += img.length;
    return view;
  });
  const json = {
    asset: { version: '2.0' },
    extensionsUsed,
    buffers: [{ byteLength: offset }],
    bufferViews,
    images: images.map((_, i) => ({ mimeType: 'image/ktx2', bufferView: i })),
  };
  let text = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (text.length % 4)) % 4;
  text = Uint8Array.from([...text, ...new Array<number>(pad).fill(0x20)]);
  const bin = new Uint8Array(offset);
  images.reduce((o, img) => (bin.set(img, o), o + img.length), 0);
  const out = new Uint8Array(12 + 8 + text.length + 8 + bin.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, text.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.set(text, 20);
  view.setUint32(20 + text.length, bin.length, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  out.set(bin, 28 + text.length);
  return out;
}

describe('texture budgets', () => {
  it('gives props 512² and characters 1024²', () => {
    expect(textureBudget('core/models/lantern.glb').maxEdge).toBe(512);
    expect(textureBudget('core/models/player-male.glb').maxEdge).toBe(1024);
    expect(textureBudget('core/textures/moon.ktx2').maxEdge).toBe(1024);
    expect(textureBudget('core/textures/props/bark-diff.jpg').maxEdge).toBe(512);
    expect(textureBudget('core/textures/props/bark-diff.ktx2').maxTexels).toBe(512 * 512);
  });

  it('reads KTX2 sizes and GLB images', () => {
    expect(ktx2Size(ktx2(256, 128))).toEqual({ width: 256, height: 128 });
    expect(() => ktx2Size(new Uint8Array(40))).toThrow('not a KTX2 file');
    const parsed = glbImages(glb([[512, 512]], ['EXT_meshopt_compression']));
    expect(parsed.extensionsUsed).toEqual(['EXT_meshopt_compression']);
    expect(ktx2Size(parsed.images[0]!.bytes)).toEqual({ width: 512, height: 512 });
  });

  it('passes a prop within budget and fails one over it', () => {
    expect(
      checkAssetTextures(
        'core/models/prop.glb',
        glb([
          [512, 512],
          [512, 256],
        ]),
      ),
    ).toEqual([]);
    // One 1024² map: over the edge, though exactly at the total.
    expect(checkAssetTextures('core/models/prop.glb', glb([[1024, 1024]]))).toEqual([
      'core/models/prop.glb: 1024×1024 texture is over the prop budget of 512²',
    ]);
    const five = glb(new Array<[number, number]>(5).fill([512, 512]));
    expect(checkAssetTextures('core/models/prop.glb', five)).toEqual([
      'core/models/prop.glb: 1,310,720 texels of textures, over the prop budget of 1,048,576',
    ]);
  });

  it('rejects Draco (the client ships no decoder)', () => {
    expect(
      checkAssetTextures('core/models/prop.glb', glb([], ['KHR_draco_mesh_compression'])),
    ).toEqual([
      'core/models/prop.glb: uses Draco; the client ships no Draco decoder (use Meshopt)',
    ]);
  });

  it('holds for the shipped lantern', () => {
    const lantern = fileURLToPath(
      new URL('../../../apps/client/public/assets/core/models/lantern.glb', import.meta.url),
    );
    const bytes = new Uint8Array(readFileSync(lantern));
    expect(checkAssetTextures('core/models/lantern.glb', bytes)).toEqual([]);
    const sizes = glbImages(bytes).images.map((i) => ktx2Size(i.bytes));
    expect(sizes.every((s) => s.width <= 512 && s.height <= 512)).toBe(true);
  });
});
