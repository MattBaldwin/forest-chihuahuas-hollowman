import {
  BackSide,
  DoubleSide,
  FrontSide,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SkinnedMesh,
  type Camera,
  type Material,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it } from 'vitest';
import { ProgramCensusRecorder } from '../src/engine/perf/program-census';

interface FakeProgram {
  id: number;
  name: string;
}

/**
 * The parts of WebGLRenderer the census reads: `compile` and `renderBufferDirect` (wrapped),
 * `properties` (the program chosen per material), `info` (draw calls and live programs). A program
 * is keyed like three.js keys it: material, side, and whether a skinned mesh draws it.
 */
function fakeRenderer() {
  let nextId = 0;
  const all = new Map<string, FakeProgram>();
  const props = new Map<
    Material,
    { currentProgram?: FakeProgram; programs?: Map<string, FakeProgram> }
  >();
  const info = { render: { calls: 0 }, programs: [] as FakeProgram[] };
  const program = (material: Material, object: Object3D | null) => {
    const skinned = (object as { isSkinnedMesh?: boolean } | null)?.isSkinnedMesh === true;
    const key = `${material.uuid}|${material.side}|${skinned}`;
    let p = all.get(key);
    if (!p) {
      p = { id: nextId++, name: material.name || material.type };
      all.set(key, p);
      info.programs.push(p);
    }
    const entry = props.get(material) ?? {};
    (entry.programs ??= new Map()).set(key, p);
    entry.currentProgram = p;
    props.set(material, entry);
    return p;
  };
  const twoPass = (m: Material) => m.transparent && m.side === DoubleSide && !m.forceSinglePass;
  const renderer = {
    info,
    properties: { get: (m: Material) => props.get(m) ?? {} },
    compile(scene: Object3D) {
      const materials = new Set<Material>();
      scene.traverse((o) => {
        const m = (o as Mesh).material as Material | undefined;
        if (!m) return;
        materials.add(m);
        if (twoPass(m)) {
          m.side = BackSide;
          program(m, o);
          m.side = FrontSide;
          program(m, o);
          m.side = DoubleSide;
        } else program(m, o);
      });
      return materials;
    },
    renderBufferDirect(
      _camera: unknown,
      _scene: unknown,
      _geometry: unknown,
      material: Material,
      object: Object3D,
    ) {
      program(material, object);
      if ((object as { userData: { empty?: boolean } }).userData.empty !== true) {
        info.render.calls++;
      }
    },
  };
  /** Draw an object as three.js's `renderObject` does (two passes for see-through two-sided). */
  const draw = (
    object: Mesh,
    camera: Camera = new PerspectiveCamera(),
    scene: Scene | null = null,
  ) => {
    const m = object.material as Material;
    // `null` is how the shadow map draws (no scene); three.js's types leave it out.
    const r = renderer as unknown as {
      renderBufferDirect(...args: unknown[]): void;
    };
    if (twoPass(m)) {
      m.side = BackSide;
      r.renderBufferDirect(camera, scene, object.geometry, m, object, null);
      m.side = FrontSide;
      r.renderBufferDirect(camera, scene, object.geometry, m, object, null);
      m.side = DoubleSide;
    } else r.renderBufferDirect(camera, scene, object.geometry, m, object, null);
  };
  const release = (id: number) => {
    info.programs = info.programs.filter((p) => p.id !== id);
  };
  return { renderer: renderer as unknown as WebGLRenderer, draw, release };
}

describe('program census (#339)', () => {
  it('sorts programs into drawn in play, drawn only while loading, and never drawn', () => {
    const { renderer, draw } = fakeRenderer();
    const census = new ProgramCensusRecorder(renderer);
    const scene = new Scene();
    const ground = new Mesh(undefined, new MeshStandardMaterial({ name: 'ground' }));
    ground.name = 'terrain';
    const faded = new Mesh(undefined, new MeshStandardMaterial({ name: 'faded' }));
    const spare = new Mesh(undefined, new MeshStandardMaterial({ name: 'spare' }));
    scene.add(ground, faded, spare);
    // The warm-up: compile everything, then one frame draws some of it.
    renderer.compile(scene, new PerspectiveCamera());
    draw(ground, undefined, scene);
    draw(faded, undefined, scene);
    census.play();
    draw(ground, undefined, scene);

    const c = census.read();
    expect(c).toMatchObject({ alive: 3, drawnInPlay: 1, drawnAtLoadOnly: 1, neverDrawn: 1 });
    const byName = Object.fromEntries(c.entries.map((e) => [e.name, e]));
    expect(byName.ground).toMatchObject({ use: 'play', pass: 'scene', alive: true });
    expect(byName.ground!.askedBy).toEqual(['MeshStandardMaterial "ground" on "terrain"']);
    expect(byName.faded!.use).toBe('load');
    expect(byName.spare!.use).toBe('never');
  });

  it('names the back and front passes of a see-through double-sided material', () => {
    const { renderer, draw } = fakeRenderer();
    const census = new ProgramCensusRecorder(renderer);
    const scene = new Scene();
    const hair = new Mesh(
      undefined,
      new MeshStandardMaterial({ name: 'Stubble', transparent: true, side: DoubleSide }),
    );
    scene.add(hair);
    renderer.compile(scene, new PerspectiveCamera());
    census.play();
    draw(hair, undefined, scene);

    const [back, front] = census.read().entries;
    expect(back).toMatchObject({ side: 'back', use: 'play' });
    expect(front).toMatchObject({ side: 'front', use: 'play', variantOf: back!.id });
    expect(back!.askedBy[0]).toContain('(see-through, double-sided)');
    // The material is left as it was.
    expect(hair.material.side).toBe(DoubleSide);
  });

  it('tells shadow and post passes from scene draws, and skinned variants of one material', () => {
    const { renderer, draw } = fakeRenderer();
    const census = new ProgramCensusRecorder(renderer);
    census.play();
    const skin = new MeshStandardMaterial({ name: 'Skin' });
    const body = new SkinnedMesh(undefined, skin);
    body.name = 'body';
    const piece = new Mesh(undefined, skin);
    piece.name = 'severed';
    draw(body, undefined, new Scene());
    draw(piece, undefined, new Scene());
    draw(new Mesh(undefined, new MeshDepthMaterial()), undefined, null);
    draw(
      new Mesh(undefined, new ShaderMaterial({ name: 'Bloom' })),
      new OrthographicCamera(),
      new Scene(),
    );

    const [skinned, unskinned, depth, post] = census.read().entries;
    expect(skinned!.askedBy[0]).toBe('MeshStandardMaterial "Skin" on "body" (skinned)');
    expect(unskinned).toMatchObject({ variantOf: skinned!.id, pass: 'scene' });
    expect(depth!.pass).toBe('shadow');
    expect(post!.pass).toBe('post');
  });

  it('names the objects seen drawing a program before those a compile guessed', () => {
    const { renderer, draw } = fakeRenderer();
    const census = new ProgramCensusRecorder(renderer);
    const skin = new MeshStandardMaterial({ name: 'Skin' });
    const body = new SkinnedMesh(undefined, skin);
    body.name = 'body';
    const piece = new Mesh(undefined, skin);
    piece.name = 'severed';
    const scene = new Scene();
    scene.add(piece, body);
    renderer.compile(scene, new PerspectiveCamera());
    // The compile names one owner for both of the material's programs.
    expect(census.read().entries.map((e) => e.askedBy[0])).toEqual([
      'MeshStandardMaterial "Skin" on "severed"',
      'MeshStandardMaterial "Skin" on "severed"',
    ]);
    draw(body, undefined, scene);

    const skinned = census.read().entries.find((e) => e.use === 'load')!;
    expect(skinned.askedBy).toEqual([
      'MeshStandardMaterial "Skin" on "body" (skinned)',
      'MeshStandardMaterial "Skin" on "severed"',
    ]);
  });

  it("names a material's own program key, without a shader hook's source", () => {
    const { renderer, draw } = fakeRenderer();
    const census = new ProgramCensusRecorder(renderer);
    const hair = new MeshStandardMaterial({ name: 'Hair' });
    hair.customProgramCacheKey = () => `(e,n)=>{${'x'.repeat(80)}}|fch-detail-hair|hfog|ghost`;
    draw(new Mesh(undefined, hair), undefined, new Scene());

    expect(census.read().entries[0]!.askedBy[0]).toBe(
      'MeshStandardMaterial "Hair" on "Mesh" (key fch-detail-hair|hfog|ghost)',
    );
  });

  it('does not count a draw that drew nothing, nor a program that was released', () => {
    const { renderer, draw, release } = fakeRenderer();
    const census = new ProgramCensusRecorder(renderer);
    census.play();
    const empty = new Mesh(undefined, new MeshStandardMaterial({ name: 'empty' }));
    empty.userData.empty = true;
    draw(empty, undefined, new Scene());
    const gone = new Mesh(undefined, new MeshStandardMaterial({ name: 'gone' }));
    draw(gone, undefined, new Scene());
    release(1);

    const c = census.read();
    expect(c).toMatchObject({ alive: 1, drawnInPlay: 0, neverDrawn: 1 });
    expect(c.entries.find((e) => e.name === 'gone')!.alive).toBe(false);
  });
});
