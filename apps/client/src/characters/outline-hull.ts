/**
 * A thin coloured line round a body's silhouette (#296 round 12 final review: a downed teammate's
 * pink edge, about 2 px at 1x, with no wash inside the body, day and night).
 *
 * An inverted hull: back-facing copies of the body's solid skinned parts, each vertex pushed out
 * along its normal by a fixed number of the drawn target's pixels (in clip space, so the line is
 * the same width near and far). They draw after the body with the depth test on: inside the
 * silhouette the hull's back faces are behind the body's own surface (a faded body's depth twins
 * have written it), so only the ring outside the body, and the edge of a limb in front of the
 * torso, shows. Its colour is flat (unlit), so the line reads the same under any light.
 *
 * Every hull shares one program (`customProgramCacheKey`), compiled by the game's shader warm-up
 * on its faded stand-ins, so lighting an outline never compiles a shader mid-fight.
 */
import {
  BackSide,
  type Color,
  type Material,
  MeshBasicMaterial,
  SkinnedMesh,
  Vector2,
  type WebGLProgramParametersWithUniforms,
} from 'three';

/**
 * The hull's set-back, metres. 1.5 cm left specks at a hem and a shoulder; 3 cm hid them all, and
 * the line along a body lying on the ground stays whole (it is drawn at the body's sides, well
 * above the ground).
 */
export const HULL_DEPTH = 0.03;

/** The line's width in the drawn target's pixels, and that target's size. Shared by every hull. */
export const outlineHullUniforms = {
  uFchHullPx: { value: 2 },
  uFchViewport: { value: new Vector2(1, 1) },
  /** How far the hull is set back from the camera, metres (`HULL_DEPTH`). */
  uFchHullDepth: { value: HULL_DEPTH },
};

/**
 * Size the line: `cssPx` CSS pixels, drawn into a `width` by `height` target that holds `scale`
 * device pixels per CSS pixel.
 */
export function setOutlineWidth(cssPx: number, scale: number, width: number, height: number): void {
  outlineHullUniforms.uFchHullPx.value = Math.max(1, cssPx * scale);
  outlineHullUniforms.uFchViewport.value.set(Math.max(1, width), Math.max(1, height));
}

/** The push, after the vertex is projected (`transformedNormal` is view space; skinned). */
export const HULL_VERTEX = /* glsl */ `#include <project_vertex>
{
  // Set back from the camera along its view ray (#296 round 12 review: at a cloth layer's open
  // edge, a shirt's hem or a sleeve's end, the inside of the cloth shows, and its hull drew pink
  // specks over the body; set back, the layer just inside hides them).
  vec4 fchMv = mvPosition;
  fchMv.xyz += normalize( mvPosition.xyz ) * uFchHullDepth;
  gl_Position = projectionMatrix * fchMv;
  vec3 fchNormal = normalize( transformedNormal );
  #ifdef FLIP_SIDED
    fchNormal = - fchNormal;
  #endif
  vec4 fchClip = projectionMatrix * vec4( fchNormal, 0.0 );
  vec2 fchDir = fchClip.xy * uFchViewport;
  float fchLen = length( fchDir );
  if ( fchLen > 1e-6 ) {
    gl_Position.xy += ( fchDir / fchLen ) * ( 2.0 * uFchHullPx / uFchViewport ) * gl_Position.w;
  }
}`;

const PARS = /* glsl */ `#include <common>
uniform float uFchHullPx;
uniform vec2 uFchViewport;
uniform float uFchHullDepth;`;

/** Draw after the faded body's own surfaces (which draw at 0 among the see-through things). */
export const HULL_ORDER = 1;

/** A hull material in `color` (a scene colour). One per body, so each keeps its own colour. */
export function hullMaterial(color: Color): MeshBasicMaterial {
  const m = new MeshBasicMaterial({
    color,
    side: BackSide,
    transparent: true,
    depthWrite: false,
  });
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, outlineHullUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', PARS)
      .replace('#include <project_vertex>', HULL_VERTEX);
  };
  m.customProgramCacheKey = () => 'fch-outline-hull';
  return m;
}

/** Whether a part of the body gets a hull: solid skinned surfaces (no see-through or cut cards). */
export function hullSource(mesh: SkinnedMesh): boolean {
  if (!mesh.isSkinnedMesh || !mesh.visible) return false;
  const list = mesh.material as Material | Material[];
  // A faded body's materials all draw see-through: what counts is each one's own look, kept the
  // first time it faded (`CharacterView.setOpacity`).
  const own = (m: Material) => ({
    transparent: (m.userData.fchTransparent as boolean | undefined) ?? m.transparent,
    cut: (m.userData.fchAlphaTest as number | undefined) ?? m.alphaTest,
  });
  return !(Array.isArray(list) ? list : [list]).some((m) => own(m).transparent || own(m).cut > 0);
}

/** The hull of one skinned part, bound to its skeleton and drawn in `material`. */
export function makeHull(mesh: SkinnedMesh, material: MeshBasicMaterial): SkinnedMesh {
  const hull = new SkinnedMesh(mesh.geometry, material);
  hull.userData.fchDepthTwin = true;
  hull.name = `${mesh.name}_outline`;
  hull.bindMode = mesh.bindMode;
  hull.bind(mesh.skeleton, mesh.bindMatrix);
  hull.position.copy(mesh.position);
  hull.quaternion.copy(mesh.quaternion);
  hull.scale.copy(mesh.scale);
  hull.frustumCulled = mesh.frustumCulled;
  hull.castShadow = false;
  hull.receiveShadow = false;
  hull.renderOrder = HULL_ORDER;
  // The body's own hook before it is drawn (the sculpt's level of detail, `BodyMesh`): the hull
  // shares its shape, so it draws the same detail, even on a frame the body itself is not drawn.
  hull.onBeforeRender = mesh.onBeforeRender.bind(mesh);
  return hull;
}
