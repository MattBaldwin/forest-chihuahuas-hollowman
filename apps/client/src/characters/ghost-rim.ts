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
import { Color, type Material, Vector3, Vector4 } from 'three';

/** The rim's colour, and its (strength, power, opacity lift). Shared by every faded body. */
export const ghostRimUniforms = {
  uFchGhostColor: { value: new Color(0, 0, 0) },
  uFchGhost: { value: new Vector3(0, 2, 0) },
  /** The outline's width in the drawn target's pixels (`setOutlineWidth`). */
  uFchEdgePx: { value: 2 },
};

/**
 * The edge colour's width: `cssPx` CSS pixels, drawn into a target `scale` device pixels per CSS
 * pixel (#296 round 12 final review: a thin line, about 2 px at 1x, not a wash).
 */
export function setOutlineWidth(cssPx: number, scale: number): void {
  ghostRimUniforms.uFchEdgePx.value = Math.max(1, cssPx * scale);
}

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
  ghostRimUniforms.uFchGhost.value.set(rim.strength, rim.power, rim.opacity);
}

/**
 * The rim, added to the lit colour just before it is written. It grows in with the fade (a body
 * just starting to fade does not light up all at once): `opacity` is the material's own uniform.
 * #296 round 12 review: none above 70% (a downed body that can still be revived stops there and
 * reads solid enough without a pale outline); full by 22%, the dead body's floor.
 */
export const GHOST_FRAGMENT = /* glsl */ `
{
  float fchFacing = clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 );
  float fchRim = pow( 1.0 - fchFacing, uFchGhost.y ) * clamp( ( 0.7 - opacity ) * 2.1, 0.0, 1.0 );
  outgoingLight += uFchGhostColor * ( fchRim * uFchGhost.x );
  diffuseColor.a = mix( diffuseColor.a, 1.0, fchRim * uFchGhost.z );
  // A thin line at the silhouette: facing falls to 0 there by about fwidth per pixel, so the last
  // uFchEdgePx pixels before the edge (and none of the body inside) take the colour.
  float fchStep = max( fwidth( fchFacing ), 1e-5 );
  float fchEdge = ( 1.0 - smoothstep( fchStep * ( uFchEdgePx - 0.5 ), fchStep * ( uFchEdgePx + 0.5 ), fchFacing ) ) * uFchOutline.w;
  outgoingLight = mix( outgoingLight, uFchOutline.rgb, clamp( fchEdge, 0.0, 1.0 ) );
  diffuseColor.a = mix( diffuseColor.a, 1.0, clamp( fchEdge, 0.0, 1.0 ) );
}
#include <opaque_fragment>`;

const PARS = /* glsl */ `#include <common>
uniform vec3 uFchGhostColor;
uniform vec3 uFchGhost;
uniform vec4 uFchOutline;
uniform float uFchEdgePx;`;

/**
 * Each faded material's own outline (#296 round 12 review): a downed teammate whose ground ring
 * would be mostly hidden has their body's edge lit in the downed pink instead. Its colour and
 * strength (w; 0: none). Per material, as a character's materials are its own.
 */
const outlines = new WeakMap<Material, { value: Vector4 }>();

function outlineOf(m: Material): { value: Vector4 } {
  let u = outlines.get(m);
  if (!u) {
    u = { value: new Vector4(0, 0, 0, 0) };
    outlines.set(m, u);
  }
  return u;
}

/** Light a faded material's edge in `color` (scene colour), or take it away with null. */
export function setOutline(m: Material, color: Color | null, strength = 1): void {
  if (!rimmable(m)) return;
  const u = outlineOf(m);
  if (color) u.value.set(color.r, color.g, color.b, strength);
  else u.value.w = 0;
}

/** Whether a material can take the rim (it is lit, so it has a view-space normal). */
function rimmable(m: Material): boolean {
  const s = m as { isMeshStandardMaterial?: boolean };
  return s.isMeshStandardMaterial === true;
}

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
 */
export function setGhost(m: Material, on: boolean): void {
  if (!rimmable(m)) return;
  const was = saved.get(m);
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
    Object.assign(shader.uniforms, ghostRimUniforms);
    shader.uniforms.uFchOutline = outlineOf(m);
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
