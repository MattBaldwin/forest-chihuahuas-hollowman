/**
 * How bright a lamp may light a surface (#259). A flashlight throws hundreds of times more light on
 * something at arm's length than the night's exposure can show: leaves, bark, ground and props each
 * burnt out to white in turn, with a bloom haze over the picture. An eye or a camera would adapt;
 * here the lamp's light levels off instead, all channels alike, so colours keep their hue.
 *
 * It works on every spot and point light of every lit material that `HeightFog` patches, which is
 * all of the game world, so new content gets it without asking. The sun and the moon are directional
 * lights and are never touched. The limits are a uniform: no material needs a shader of its own.
 */
import { type Material, type Object3D, ShaderChunk, Vector2, type WebGLRenderer } from 'three';

export interface LampCeiling {
  /** Light up to here is left alone (the fire from a few steps away). */
  readonly knee: number;
  /** However strong the lamp, the light never passes this. */
  readonly max: number;
}

/** For any material that does not set its own. */
export const DEFAULT_LAMP_CEILING: LampCeiling = { knee: 3, max: 8 };

/** Whether a material belongs to a character (or an enemy drawn with the same materials). */
export function isCharacter(m: Material): boolean {
  return (m as { isDetailMaterial?: boolean }).isDetailMaterial === true;
}

/** Lit materials the ceiling leaves out, and why. Anything else without one is a fault. */
export const LAMP_CEILING_EXEMPT: readonly {
  readonly what: string;
  readonly why: string;
  readonly match: (material: Material) => boolean;
}[] = [
  {
    what: 'characters, and the enemies drawn with their materials',
    why: 'they level lamps themselves (CHARACTER_LIGHT in characters/surfaces.ts, #281); enemies are #285',
    match: isCharacter,
  },
];

const KEY = 'lampCeiling';
/** Shader code only the ceiling adds: how a compiled shader is recognised. */
const MARK = 'fchLampLevelled(';
/** Whether a material's finished shader has the ceiling; null until it compiles. */
const compiled = new WeakMap<Material, boolean | null>();

/** Give a material its own ceiling instead of the default. */
export function setLampCeiling<M extends Material>(material: M, ceiling: LampCeiling): M {
  material.userData[KEY] = ceiling;
  return material;
}

const exempt = (material: Material) => LAMP_CEILING_EXEMPT.some((e) => e.match(material));

/** The ceiling a material gets, or null if it is exempt. */
export function lampCeilingOf(material: Material): LampCeiling | null {
  if (exempt(material)) return null;
  return (material.userData[KEY] as LampCeiling | undefined) ?? DEFAULT_LAMP_CEILING;
}

/** What the shader makes of a lamp's light of strength `x`, for tests. */
export function lampLevelled(x: number, { knee, max }: LampCeiling): number {
  if (x <= knee) return x;
  const span = max - knee;
  return knee + (span * (x - knee)) / (x - knee + span);
}

/** Goes where the fog's uniforms are declared. `fchLamp` is (knee, max); a max of 0 means exempt. */
export const LAMP_PARS_FRAGMENT = /* glsl */ `
#ifdef USE_FOG
  uniform vec2 fchLamp;
  vec3 ${MARK} vec3 light ) {
    float x = max( light.r, max( light.g, light.b ) );
    if ( fchLamp.y <= 0.0 || x <= fchLamp.x ) return light;
    float span = fchLamp.y - fchLamp.x;
    return light * ( fchLamp.x + span * ( x - fchLamp.x ) / ( x - fchLamp.x + span ) ) / x;
  }
#endif`;

/**
 * Three leaves a spot light's pattern out where its lookup falls outside the pattern's square. The
 * lookup is pushed off the surface by the shadow's normal bias, so on a surface facing the lamp that
 * happened just inside the cone's edge, where the pattern is black: thin bright lines beside the
 * beam. The flashlight's pattern is black all along its border, so applying it always is right.
 */
const PATTERN_ONLY_INSIDE =
  'inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color';

/**
 * Level every point and spot light in three's `lights_fragment_begin` chunk: last thing before the
 * surface is shaded, once the flashlight's beam pattern and its shadow are in. Any earlier and the
 * pattern would dim light that had already been levelled.
 */
export function levelLamps(chunk: string = ShaderChunk.lights_fragment_begin): string {
  if (!chunk.includes(PATTERN_ONLY_INSIDE)) throw new Error('lamp ceiling: beam pattern not found');
  let out = chunk.replace(PATTERN_ONLY_INSIDE, 'directLight.color * spotColor.rgb');
  for (const info of ['getPointLightInfo( pointLight,', 'getSpotLightInfo( spotLight,']) {
    const from = out.indexOf(info);
    const at = from < 0 ? -1 : out.indexOf('RE_Direct( directLight,', from);
    if (at < 0) throw new Error(`lamp ceiling: light hook not found: ${info}`);
    out = `${out.slice(0, at)}
		#ifdef USE_FOG
			directLight.color = ${MARK} directLight.color );
		#endif
		${out.slice(at)}`;
  }
  return out;
}

/** Note that a material has been patched, and should have the ceiling once it compiles. */
export function expectLampCeiling(material: Material): void {
  compiled.set(material, null);
}

/** The uniform for one material, and a note of whether its finished shader has the ceiling. */
export function applyLampCeiling(
  material: Material,
  shader: { uniforms: Record<string, unknown>; fragmentShader: string },
): void {
  const ceiling = lampCeilingOf(material);
  shader.uniforms.fchLamp = {
    value: ceiling ? new Vector2(ceiling.knee, ceiling.max) : new Vector2(0, 0),
  };
  // Declared once, used by both kinds of lamp.
  compiled.set(material, shader.fragmentShader.split(MARK).length - 1 >= 3);
}

const isLit = (m: Material) => {
  const t = m as Material & Record<string, unknown>;
  return Boolean(
    t.isMeshStandardMaterial ||
    t.isMeshLambertMaterial ||
    t.isMeshPhongMaterial ||
    t.isMeshToonMaterial ||
    t.lights === true,
  );
};

/**
 * A surface of its own that levels lamps itself (the new look, `look-trial/material.ts`, #393): its
 * direct light goes through `LtDirect`, which bends a lamp's light past a knee towards a cap, as
 * `lampLevelled` does. Recognised by that bend in the finished shader, never by a material's name:
 * one of its materials without it is still a fault.
 */
export const OWN_LEVELLING =
  /#define RE_Direct LtDirect\b[\s\S]*min\( most, \d+(?:\.\d+)? \) \+ over \* \d+(?:\.\d+)? \/ \( \d+(?:\.\d+)? \+ over \)/;

/** Whether a finished fragment shader levels lamps itself (`OWN_LEVELLING`). */
export function levelsLampsItself(fragmentShader: string): boolean {
  return OWN_LEVELLING.test(fragmentShader);
}

/**
 * The lit materials under `root` that a lamp could burn out: neither levelled nor exempt. Empty when
 * all is well. A shader can only be judged once it has compiled, so call it on a scene that has been
 * drawn; `uncompiled` names patched materials that were not. `finished` gives a material's finished
 * fragment shader (null before it compiles): with it, a material that levels lamps itself
 * (`levelsLampsItself`) is no gap.
 */
export function lampCeilingGaps(
  root: Object3D,
  finished?: (material: Material) => string | null,
): { gaps: string[]; uncompiled: string[] } {
  const gaps = new Set<string>();
  const uncompiled = new Set<string>();
  root.traverse((o) => {
    const own = (o as { material?: Material | Material[] }).material;
    if (!own) return;
    for (const m of Array.isArray(own) ? own : [own]) {
      if (!isLit(m) || exempt(m)) continue;
      let done = compiled.get(m);
      // Not patched here: it may level lamps in its own shader (the new look, #393), which only
      // the finished shader shows.
      if (done === undefined && finished) {
        const source = finished(m);
        done = source === null ? null : levelsLampsItself(source) ? true : undefined;
      }
      if (done) continue;
      const path = [];
      for (let p: Object3D | null = o; p && path.length < 4; p = p.parent) {
        path.unshift(p.name || p.type);
      }
      const label = `${m.type} "${m.name}" on ${path.join('/')}`;
      if (done === null) uncompiled.add(label);
      else gaps.add(label);
    }
  });
  return { gaps: [...gaps], uncompiled: [...uncompiled] };
}

/**
 * A material's finished fragment shader as the renderer compiled it, or null before it has (for
 * `lampCeilingGaps`; the end-to-end tests only).
 */
export function finishedFragment(renderer: WebGLRenderer, material: Material): string | null {
  const program = (
    renderer.properties.get(material) as { currentProgram?: { fragmentShader?: WebGLShader } }
  ).currentProgram;
  const shader = program?.fragmentShader;
  return shader ? renderer.getContext().getShaderSource(shader) : null;
}
