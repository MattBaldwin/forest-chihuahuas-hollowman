/**
 * The rim on a faded (downed) body (#251). At the fade's floor (22% opacity) a body against a dark
 * forest floor nearly vanishes on a phone. A fresnel term brightens and firms up the surfaces that
 * face away from the camera, so the silhouette survives however faint the fill is.
 *
 * Only a faded character's lit materials get it, and only while they are faded: the patch adds a
 * suffix to the program cache key while faded, so a standing body's programs are exactly what they
 * were, and the faded variant is the one the game's shader warm-up already compiles (it fades its
 * stand-ins). One set of uniforms, shared by every ghost, set from content (`combat-feedback`).
 */
import { Color, type Material, Vector4 } from 'three';
import { Opening } from './opening';

/**
 * The rim's colour, and its (strength, power, opacity lift, light kept). Shared by every faded body.
 */
export const ghostRimUniforms = {
  uFchGhostColor: { value: new Color(0, 0, 0) },
  uFchGhost: { value: new Vector4(0, 2, 0, 1) },
};

/**
 * Someone faded only because they stand in the way of the view (#310) is the opposite of a downed
 * body: no rim, and less light than they stand in, so nothing bright lies over the player. Enough of
 * it that jacket, trousers and hands keep their colours: with next to none they were a shadow, and
 * with a line round them a figure of glass (#372). The same program, with these numbers.
 */
export const IN_THE_WAY: Vector4 = new Vector4(0, 2, 0, 0.45);

export interface GhostRimSettings {
  /** sRGB hex. */
  readonly color: string;
  readonly strength: number;
  readonly power: number;
  readonly opacity: number;
}

/** Set the rim every faded body shows (from the `combat-feedback` content). */
export function setGhostRim(rim: GhostRimSettings): void {
  ghostRimUniforms.uFchGhostColor.value.set(rim.color);
  ghostRimUniforms.uFchGhost.value.set(rim.strength, rim.power, rim.opacity, 1);
}

/**
 * The rim, added to the lit colour just before it is written. It grows in with the fade (a body
 * just starting to fade does not light up all at once): `opacity` is the material's own uniform.
 * #296 round 12 review: none above 70% (a downed body that can still be revived stops there and
 * reads solid enough without a pale outline); full by 22%, the dead body's floor.
 */
export const GHOST_FRAGMENT = /* glsl */ `
{
  #if defined( FCH_HAIRLINE ) || defined( FCH_SHELL )
    // Hair's alpha is its strands alone (\`surfaces.ts\`): without this it stayed solid on a body
    // that had all but gone.
    diffuseColor.a *= opacity;
  #endif
  float fchFacing = clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
  float fchFade = clamp( ( 1.0 - opacity ) * 1.6, 0.0, 1.0 );
  float fchRim = pow( 1.0 - fchFacing, uFchGhost.y ) * clamp( ( 0.7 - opacity ) * 2.1, 0.0, 1.0 );
  // Where this body hides the player it opens (\`opening.ts\`).
  vec2 fchAt = - vViewPosition.xy / vViewPosition.z;
  float fchOver = 1.0 - smoothstep( 0.4, 1.0, fchLine( fchAt, uFchOpen[ 0 ] ) / uFchOpen[ 1 ].y );
  float fchTrunk = 1.0 - smoothstep( 0.35, 0.95, fchLine( fchAt, uFchOpen[ 2 ] ) / uFchOpen[ 3 ].x );
  float fchOpen = fchOver * fchTrunk * uFchOpen[ 1 ].z * step( vViewPosition.z, uFchOpen[ 1 ].x );
  diffuseColor.a *= mix( 1.0, uFchOpen[ 1 ].w, fchOpen );
  outgoingLight *= mix( 1.0, uFchGhost.w, fchFade );
  outgoingLight += uFchGhostColor * ( fchRim * uFchGhost.x );
  diffuseColor.a = mix( diffuseColor.a, 1.0, fchRim * uFchGhost.z );
}
#include <opaque_fragment>`;

const PARS = /* glsl */ `#include <common>
uniform vec3 uFchGhostColor;
uniform vec4 uFchGhost;
uniform vec4 uFchOpen[ 4 ];
float fchLine( vec2 at, vec4 ends ) {
  vec2 along = ends.zw - ends.xy;
  vec2 from = at - ends.xy;
  return length( from - along * clamp( dot( from, along ) / max( dot( along, along ), 1e-6 ), 0.0, 1.0 ) );
}`;

/** Whether a material can take the rim (it is lit, so it has a view-space normal). */
function rimmable(m: Material): boolean {
  const s = m as { isMeshStandardMaterial?: boolean };
  return s.isMeshStandardMaterial === true;
}

/**
 * Each material's own pick of the looks, the same object for good. Faded a second time, a
 * material gets the program it had, with the uniforms of the first time: a new object here would be
 * one nothing reads (the trousers alone took the rim of a coming blow, #310).
 */
const looks = new WeakMap<Material, { value: Vector4 }>();
const openings = new WeakMap<Material, { value: Vector4[] }>();
/** A body that has no opening. */
const SHUT = new Opening();

interface Saved {
  readonly onBeforeCompile: Material['onBeforeCompile'] | undefined;
  readonly customProgramCacheKey: Material['customProgramCacheKey'] | undefined;
}

/** A ghost material's own hooks (own properties only), put back when it stands again. */
const saved = new WeakMap<Material, Saved>();

/**
 * Show or hide the rim on one of a character's materials. Call when the character crosses into
 * or out of its fade (the caller sets `needsUpdate`).
 *
 * While faded the material's compile hook and program key are wrapped; standing again, the very
 * same hooks are put back. A default program key is the hook's source text, so leaving a wrapper
 * in place would key a standing body to a new program (one that compiles mid-play).
 *
 * `look`: the numbers this body's materials read from now on, live (none: a downed body's).
 * `opening`: where it lets the player show through (none: nowhere).
 */
export function setGhost(m: Material, on: boolean, look?: Vector4, opening: Opening = SHUT): void {
  if (!rimmable(m)) return;
  const was = saved.get(m);
  let ghost = looks.get(m);
  if (!ghost) looks.set(m, (ghost = { value: ghostRimUniforms.uFchGhost.value }));
  let open = openings.get(m);
  if (!open) openings.set(m, (open = { value: SHUT.value }));
  if (on) ghost.value = look ?? ghostRimUniforms.uFchGhost.value;
  if (on) open.value = opening.value;
  if (on === (was !== undefined)) return;
  if (!on) {
    restore(m, 'onBeforeCompile', was!.onBeforeCompile);
    restore(m, 'customProgramCacheKey', was!.customProgramCacheKey);
    saved.delete(m);
    return;
  }
  saved.set(m, {
    onBeforeCompile: Object.hasOwn(m, 'onBeforeCompile') ? m.onBeforeCompile : undefined,
    customProgramCacheKey: Object.hasOwn(m, 'customProgramCacheKey')
      ? m.customProgramCacheKey
      : undefined,
  });
  const previous = m.onBeforeCompile;
  const previousKey = m.customProgramCacheKey;
  m.onBeforeCompile = (shader, renderer) => {
    previous.call(m, shader, renderer);
    Object.assign(shader.uniforms, ghostRimUniforms, {
      uFchGhost: ghost,
      uFchOpen: open,
    });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', PARS)
      .replace('#include <opaque_fragment>', GHOST_FRAGMENT);
  };
  m.customProgramCacheKey = () => `${previousKey.call(m)}|ghost`;
}

function restore<K extends 'onBeforeCompile' | 'customProgramCacheKey'>(
  m: Material,
  key: K,
  own: Material[K] | undefined,
): void {
  if (own) m[key] = own;
  else delete (m as Partial<Material>)[key];
}
