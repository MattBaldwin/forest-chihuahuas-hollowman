import {
  BackSide,
  Color,
  type Material,
  type Mesh,
  type SkinnedMesh,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import {
  HULL_DEPTH,
  HULL_ORDER,
  HULL_VERTEX,
  hullMaterial,
  outlineHullUniforms,
  setOutlineWidth,
} from '../src/characters/outline-hull';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/**
 * #296 round 12 final review: a downed teammate's pink edge is a thin line round the body (about
 * 2 px at 1x), with no wash over the body inside it. An inverted hull, one shared program.
 */
describe('the downed outline hull', () => {
  const compile = (m: Material) => {
    const shader = {
      uniforms: {},
      vertexShader: '#include <common>\nvoid main() {\n#include <project_vertex>\n}',
      fragmentShader: '',
    } as unknown as WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, undefined as never);
    return shader;
  };

  it('pushes back faces out by a fixed number of pixels, after projection', () => {
    const m = hullMaterial(new Color(1, 0.4, 0.6));
    expect(m.side).toBe(BackSide);
    expect(m.depthWrite).toBe(false);
    const s = compile(m);
    expect(s.vertexShader).toContain('uFchHullPx');
    expect(s.vertexShader.indexOf('#include <project_vertex>')).toBeLessThan(
      s.vertexShader.indexOf('gl_Position.xy +='),
    );
    // A back-side material's normal is flipped by three: the push undoes that, so it goes out.
    expect(HULL_VERTEX).toContain('FLIP_SIDED');
    // Set back from the camera, so the inside of a hem or cuff shows no specks over the body.
    expect(HULL_VERTEX).toContain('normalize( mvPosition.xyz ) * uFchHullDepth');
    expect(outlineHullUniforms.uFchHullDepth.value).toBe(HULL_DEPTH);
    // Scaled by w: the same width in pixels near and far.
    expect(HULL_VERTEX).toContain('* gl_Position.w');
    expect((s.uniforms as Record<string, unknown>).uFchHullPx).toBe(outlineHullUniforms.uFchHullPx);
    // Every hull shares one program, whatever its colour.
    expect(m.customProgramCacheKey()).toBe(
      hullMaterial(new Color(0, 1, 0)).customProgramCacheKey(),
    );
  });

  it('is 2 CSS px in the drawn target, never under 1 target pixel', () => {
    setOutlineWidth(2, 3, 1170, 2532);
    expect(outlineHullUniforms.uFchHullPx.value).toBe(6);
    expect(outlineHullUniforms.uFchViewport.value.toArray()).toEqual([1170, 2532]);
    setOutlineWidth(2, 0.25, 100, 200);
    expect(outlineHullUniforms.uFchHullPx.value).toBe(1);
    setOutlineWidth(2, 1, 390, 844);
  });

  it("covers the body's solid parts (not its cut-out cards), draws after it, and goes away", async () => {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(
      PLAYER_RIGS.FEMININE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    view.setOpacity(0.88);
    const own = (o: { userData: Record<string, unknown> }) => o.userData.fchDepthTwin !== true;
    const hulls = () => {
      const found: SkinnedMesh[] = [];
      view.body.traverse((o) => {
        if (o.name.endsWith('_outline')) found.push(o as SkinnedMesh);
      });
      return found;
    };
    expect(hulls()).toEqual([]);
    view.setOutline(new Color(1, 0.4, 0.6));
    const made = hulls();
    expect(made.length).toBeGreaterThan(0);
    for (const h of made) {
      expect(h.visible).toBe(true);
      expect(h.renderOrder).toBe(HULL_ORDER);
      expect(h.isSkinnedMesh).toBe(true);
    }
    // No hull for a see-through or cut-out part (hair cards would draw as pink slabs).
    const sourceNames = new Set(made.map((h) => h.name.replace(/_outline$/, '')));
    view.body.traverse((o) => {
      if (!own(o) || !sourceNames.has(o.name)) return;
      const list = (o as Mesh).material as Material | Material[];
      for (const m of Array.isArray(list) ? list : [list]) {
        const seeThrough = (m.userData.fchTransparent as boolean | undefined) ?? m.transparent;
        const cut = (m.userData.fchAlphaTest as number | undefined) ?? m.alphaTest;
        expect(seeThrough || cut > 0, o.name).toBe(false);
      }
    });
    // The body's own materials are untouched: nothing is washed over them.
    view.body.traverse((o) => {
      if (!own(o) || !(o as Mesh).isMesh) return;
      const list = (o as Mesh).material as Material | Material[];
      for (const m of Array.isArray(list) ? list : [list]) {
        expect(m.customProgramCacheKey?.() ?? '').not.toContain('outline');
      }
    });
    view.setOutline(null);
    expect(hulls().every((h) => !h.visible)).toBe(true);
    // Lit again, the same hulls come back (none made twice).
    view.setOutline(new Color(1, 0, 0));
    expect(hulls()).toHaveLength(made.length);
    // Disposing the body keeps the hull material (and so its shared program) alive: the warm-up's
    // stand-ins are disposed right after compiling it.
    let disposed = 0;
    (made[0]!.material as Material).addEventListener('dispose', () => disposed++);
    view.dispose();
    expect(disposed).toBe(0);
  });
});
