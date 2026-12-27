/**
 * Which shader programs a run holds, and why (#339). The budget counts "linked shader programs
 * alive"; this says, for each one, what asked for it and whether a frame ever drew with it:
 *
 * - `play`: drawn after the game started (what the player's frames need);
 * - `load`: drawn only while loading (the warm-up's frame, the loading view);
 * - `never`: compiled and never drawn (the warm-up's `compile` of a material that no frame used).
 *
 * It wraps the renderer's `compile` (the warm-up's `compileAsync` calls it) and
 * `renderBufferDirect` (every draw: the scene, shadow maps and post passes go through it), and
 * reads the program three.js chose for the material from `renderer.properties`. Benchmark runs
 * only (`?bench=`): the wrappers cost a little on every draw.
 */
import {
  DoubleSide,
  BackSide,
  Material,
  type Camera,
  type Object3D,
  type WebGLRenderer,
} from 'three';

export type ProgramUse = 'play' | 'load' | 'never';

/** What a program was drawn or compiled for. */
export type ProgramPass = 'scene' | 'shadow' | 'post';

export interface CensusEntry {
  /** three.js's program id (in order of creation). */
  id: number;
  /** The shader's name: the material type, or a shader material's name. */
  name: string;
  /** Whether a frame drew with it, and when (see the module comment). */
  use: ProgramUse;
  /** Still linked at the end of the run (released programs are gone from `info.programs`). */
  alive: boolean;
  pass: ProgramPass;
  /**
   * The pass of a see-through double-sided material it serves: three.js draws those in two
   * passes, back faces then front, each with its own program. Absent for one-pass materials.
   */
  side?: 'back' | 'front';
  /** Materials and objects that asked for it, e.g. `MeshStandardMaterial "Hair" on "hair" (skinned)`. */
  askedBy: string[];
  /** Another program of the same material (a light, shadow, side or target variant of it). */
  variantOf?: number;
}

export interface ProgramCensus {
  /** Programs alive at the end of the run. */
  alive: number;
  /** Alive programs drawn after the game started. */
  drawnInPlay: number;
  /** Alive programs drawn only while loading. */
  drawnAtLoadOnly: number;
  /** Alive programs never drawn. */
  neverDrawn: number;
  entries: CensusEntry[];
}

/** The program three.js holds for a material (internal, read only). */
interface ProgramLike {
  id: number;
  name: string;
}
interface MaterialProperties {
  currentProgram?: ProgramLike;
  programs?: Map<string, ProgramLike>;
}
type Properties = { get(material: Material): MaterialProperties };

const MAX_ASKERS = 6;

function describe(material: Material, object: Object3D | null, twoPass: boolean): string {
  const flags: string[] = [];
  if (object) {
    if ((object as { isSkinnedMesh?: boolean }).isSkinnedMesh) flags.push('skinned');
    if ((object as { isInstancedMesh?: boolean }).isInstancedMesh) flags.push('instanced');
  }
  if (material.transparent) flags.push('see-through');
  if (material.side === DoubleSide || twoPass) flags.push('double-sided');
  // A material's own program key names its variant (e.g. `fch-detail-hair|hfog|ghost`).
  const own = material.customProgramCacheKey !== Material.prototype.customProgramCacheKey;
  // Some keys carry a whole shader hook's source: keep only the short, named parts.
  const key = own
    ? material
        .customProgramCacheKey()
        .split('|')
        .filter((part) => part.length <= 40)
        .join('|')
    : '';
  if (key) flags.push(`key ${key}`);
  const name = material.name ? ` "${material.name}"` : '';
  const on = object ? ` on "${object.name || object.type}"` : '';
  return `${material.type}${name}${on}${flags.length ? ` (${flags.join(', ')})` : ''}`;
}

/** three.js draws (and compiles) these in two passes: back faces, then front faces. */
function isTwoPass(material: Material): boolean {
  return material.transparent && material.side === DoubleSide && !material.forceSinglePass;
}

function passOf(material: Material, scene: unknown, camera: Camera): ProgramPass {
  const m = material as { isMeshDepthMaterial?: boolean; isMeshDistanceMaterial?: boolean };
  if (m.isMeshDepthMaterial || m.isMeshDistanceMaterial || scene === null) return 'shadow';
  const shader = material as { isShaderMaterial?: boolean };
  if (
    shader.isShaderMaterial &&
    (camera as { isOrthographicCamera?: boolean }).isOrthographicCamera
  )
    return 'post';
  return 'scene';
}

export class ProgramCensusRecorder {
  private readonly renderer: WebGLRenderer;
  private phase: 'load' | 'play' = 'load';
  private readonly byId = new Map<number, CensusEntry>();
  /**
   * Who a compile asked for each program: a guess (the compile reports a material's programs,
   * not which of its objects needed each one), so these come after the objects seen drawing it.
   */
  private readonly compiledFor = new Map<number, string[]>();
  /** See-through double-sided materials seen drawing their back pass (`side` is not DoubleSide then). */
  private readonly twoPass = new WeakSet<Material>();
  /** The first program seen for each material, to name the others its variants. */
  private readonly firstOf = new WeakMap<Material, number>();

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    const properties = (renderer as unknown as { properties: Properties }).properties;
    const compile = renderer.compile.bind(renderer);
    renderer.compile = (scene, camera, target = null) => {
      const materials = compile(scene, camera, target);
      // Which objects carry each material, to name who asked.
      const owners = new Map<Material, Object3D>();
      (target ?? scene).traverse((o) => {
        const m = (o as { material?: Material | Material[] }).material;
        if (!m) return;
        for (const one of Array.isArray(m) ? m : [m]) if (!owners.has(one)) owners.set(one, o);
      });
      for (const material of materials) {
        const programs = properties.get(material).programs;
        if (!programs) continue;
        // A see-through double-sided material compiles its back pass first, then its front.
        const list = [...programs.values()];
        const twoPass = isTwoPass(material) && list.length === 2;
        list.forEach((program, i) => {
          const side: CensusEntry['side'] = twoPass ? (i === 0 ? 'back' : 'front') : undefined;
          this.note(program, material, owners.get(material) ?? null, 'scene', side, 'compile');
        });
      }
      return materials;
    };
    const draw = renderer.renderBufferDirect.bind(renderer);
    renderer.renderBufferDirect = (camera, scene, geometry, material, object, group) => {
      const calls = renderer.info.render.calls;
      draw(camera, scene, geometry, material, object, group);
      const program = properties.get(material).currentProgram;
      if (!program) return;
      const drawn = renderer.info.render.calls > calls;
      // A two-pass draw sets `side` to Back, then Front, for each call. Only the back pass can be
      // told apart here (the front pass looks like a one-sided see-through material).
      const side = material.transparent && material.side === BackSide ? 'back' : undefined;
      // The back pass comes first: the front pass after it is of a double-sided material too.
      if (side) this.twoPass.add(material);
      const pass = passOf(material, scene, camera);
      this.note(program, material, object, pass, side, drawn ? 'drew' : 'bound');
    };
  }

  /** The game has started: later draws count as play. */
  play(): void {
    this.phase = 'play';
  }

  private note(
    program: ProgramLike,
    material: Material,
    object: Object3D | null,
    pass: ProgramPass,
    side: 'back' | 'front' | undefined,
    how: 'compile' | 'bound' | 'drew',
  ): void {
    const drawn = how === 'drew';
    let entry = this.byId.get(program.id);
    if (!entry) {
      entry = { id: program.id, name: program.name, use: 'never', alive: true, pass, askedBy: [] };
      const first = this.firstOf.get(material);
      if (first === undefined) this.firstOf.set(material, program.id);
      else if (first !== program.id) entry.variantOf = first;
      this.byId.set(program.id, entry);
    }
    // A draw tells the pass better than a compile does (the compile sees scene materials only).
    if (drawn || entry.use === 'never') entry.pass = pass;
    if (side) entry.side = side;
    const who = describe(material, object, this.twoPass.has(material));
    const list =
      how === 'compile'
        ? (this.compiledFor.get(program.id) ??
          this.compiledFor.set(program.id, []).get(program.id)!)
        : entry.askedBy;
    if (list.length < MAX_ASKERS && !list.includes(who)) list.push(who);
    if (drawn) {
      if (this.phase === 'play') entry.use = 'play';
      else if (entry.use === 'never') entry.use = 'load';
    }
  }

  read(): ProgramCensus {
    const alive = new Set(
      ((this.renderer.info.programs ?? []) as unknown as ProgramLike[]).map((p) => p.id),
    );
    const entries = [...this.byId.values()]
      .sort((a, b) => a.id - b.id)
      .map((e) => {
        const guessed = (this.compiledFor.get(e.id) ?? []).filter((w) => !e.askedBy.includes(w));
        const askedBy = [...e.askedBy, ...guessed].slice(0, MAX_ASKERS);
        return { ...e, alive: alive.has(e.id), askedBy };
      });
    // A program created outside both wrappers (none expected) still counts as alive.
    for (const id of alive) {
      if (!this.byId.has(id)) {
        entries.push({ id, name: '?', use: 'never', alive: true, pass: 'scene', askedBy: [] });
      }
    }
    const living = entries.filter((e) => e.alive);
    return {
      alive: living.length,
      drawnInPlay: living.filter((e) => e.use === 'play').length,
      drawnAtLoadOnly: living.filter((e) => e.use === 'load').length,
      neverDrawn: living.filter((e) => e.use === 'never').length,
      entries,
    };
  }
}
