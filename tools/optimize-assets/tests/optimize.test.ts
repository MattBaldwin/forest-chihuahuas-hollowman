import { Document, NodeIO } from '@gltf-transform/core';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import {
  classify,
  createIO,
  decodeRaw,
  fitImage,
  halveImage,
  optimizeAll,
  optimizeModel,
  textureEncoding,
} from '../src/optimize';

describe('classify', () => {
  it('maps source extensions to outputs', () => {
    expect(classify('a/b.GLB')).toEqual({ kind: 'model', outExt: '.glb' });
    expect(classify('a/b.gltf')).toEqual({ kind: 'model', outExt: '.glb' });
    expect(classify('a/b.png')).toEqual({ kind: 'texture', outExt: '.ktx2' });
    expect(classify('a/b.ogg')).toEqual({ kind: 'copy', outExt: '.ogg' });
  });
});

describe('textureEncoding', () => {
  it('keeps data maps linear and normal maps UASTC', () => {
    expect(textureEncoding('core/textures/bark-diff.jpg')).toEqual({ uastc: false, srgb: true });
    expect(textureEncoding('core/textures/bark_nor_gl.jpg')).toEqual({ uastc: true, srgb: false });
    expect(textureEncoding('core/textures/bark-normal.png')).toEqual({ uastc: true, srgb: false });
    expect(textureEncoding('core/textures/bark-rough.jpg')).toEqual({ uastc: false, srgb: false });
    expect(textureEncoding('core/textures/rock_arm.jpg')).toEqual({ uastc: false, srgb: false });
    // Only the file name counts, and only a whole word in it.
    expect(textureEncoding('core/nor/northern-sky.jpg')).toEqual({ uastc: false, srgb: true });
  });
});

describe('images', () => {
  it('decodes PNG and halves with a box filter', async () => {
    const png = new PNG({ width: 4, height: 2 });
    png.data.fill(200);
    const img = await decodeRaw(new Uint8Array(PNG.sync.write(png)));
    expect([img.width, img.height]).toEqual([4, 2]);
    const half = halveImage(img);
    expect([half.width, half.height]).toEqual([2, 1]);
    expect(half.data[0]).toBe(200);
    expect(fitImage(img, 1)).toMatchObject({ width: 1, height: 1 });
    await expect(decodeRaw(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow(/Unsupported/);
  });
});

describe('optimizeModel', () => {
  it('writes a Meshopt-compressed GLB', async () => {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const positions = new Float32Array(3 * 300).map((_, i) => (i * 37) % 11);
    const accessor = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
    const prim = doc.createPrimitive().setAttribute('POSITION', accessor);
    const mesh = doc.createMesh().addPrimitive(prim);
    doc.createScene().addChild(doc.createNode().setMesh(mesh));
    const input = await new NodeIO().writeBinary(doc);
    const io = await createIO();
    const output = await optimizeModel(io, input, { skipTextures: true });
    const out = await io.readBinary(output);
    expect(
      out
        .getRoot()
        .listExtensionsUsed()
        .map((e) => e.extensionName),
    ).toContain('EXT_meshopt_compression');
  });
});

describe('optimizeAll', () => {
  it('skips source metadata files and copies other files', async () => {
    const { mkdtemp, mkdir: mk, writeFile, readdir: rd } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join: j } = await import('node:path');
    const src = await mkdtemp(j(tmpdir(), 'fch-src-'));
    const out = await mkdtemp(j(tmpdir(), 'fch-out-'));
    await writeFile(j(src, 'README.md'), '# sources');
    await writeFile(j(src, 'sources.json'), '[]');
    await mk(j(src, 'core', 'data'), { recursive: true });
    await writeFile(j(src, 'core', 'data', 'notes.txt'), 'hi');
    const results = await optimizeAll(src, out);
    expect(results.map((r) => r.source)).toEqual([j('core', 'data', 'notes.txt')]);
    expect((await rd(out)).sort()).toEqual(['core']);
  });
});
