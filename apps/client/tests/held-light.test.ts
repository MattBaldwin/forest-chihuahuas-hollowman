import { ShaderChunk, ShaderLib, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { patchShader } from '../src/characters/surfaces';
import {
  HELD_LIGHT,
  HELD_LIGHT_MAX,
  heldLightUniforms,
  updateHeldLights,
} from '../src/engine/lighting/held-light';

const torch = (on: boolean, x: number) => ({
  on,
  origin: new Vector3(x, 1, 0),
  direction: new Vector3(0, 0, -1),
});

describe('held flashlight spill (#211)', () => {
  it('spills from the lit flashlights nearest the viewer, just ahead of each lens', () => {
    const sources = [
      torch(true, 9),
      torch(false, 0.5),
      torch(true, 1),
      ...[2, 3, 4, 5].map((x) => torch(true, x)),
    ];
    updateHeldLights(sources, new Vector3(0, 1, 0));
    expect(heldLightUniforms.uFchHeldCount.value).toBe(HELD_LIGHT_MAX);
    const first = heldLightUniforms.uFchHeld.value[0]!;
    // The switched-off torch is skipped; the nearest lit one comes first.
    expect([first.x, first.y, first.z, first.w]).toEqual([1, 1, -HELD_LIGHT.ahead, 1]);
    expect(heldLightUniforms.uFchHeld.value.map((v) => v.x)).not.toContain(9);
  });

  it('has nothing to spill when every flashlight is off', () => {
    updateHeldLights([torch(false, 1)], new Vector3());
    expect(heldLightUniforms.uFchHeldCount.value).toBe(0);
  });

  it('reaches only the holder: under a metre, in the flashlight colour (not neutral fill)', () => {
    expect(HELD_LIGHT.radius).toBeLessThan(1);
    const [r, g, b] = HELD_LIGHT.color;
    expect(r).toBeGreaterThan(b);
    expect(g).toBeGreaterThan(b);
  });

  it('every character surface kind reads the spill in its fill', () => {
    for (const kind of ['skin', 'cloth', 'hair', 'hairShell', 'stubble', 'brow', 'eye'] as const) {
      const shader = {
        vertexShader: ShaderLib.standard.vertexShader,
        fragmentShader: ShaderLib.standard.fragmentShader,
      };
      patchShader(shader, kind, ShaderChunk.lights_physical_pars_fragment);
      expect(shader.fragmentShader, kind).toContain('fchHeldSpill( - vViewPosition');
      expect(shader.fragmentShader, kind).toContain(`uniform vec4 uFchHeld[ ${HELD_LIGHT_MAX} ]`);
    }
  });
});
