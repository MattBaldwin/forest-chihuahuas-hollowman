/**
 * The speed test's grass row (#412 test 5): with `&grass=opaque` (#419) the page draws the solid
 * plants without a cut; the part puts the leaf cards' material back on them while off ("grass:
 * before"), and the cover rows treat the solid plants as cover too.
 */
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  type Material,
  type MeshLambertMaterial,
  ShaderChunk,
  Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { trialMaterial } from '../src/scenes/look-trial/material';
import { isLeafCard, sceneParts, solidLeaves } from '../src/scenes/scene-parts';

const forest = () => {
  const atlas = new Texture();
  const leaves = trialMaterial({ leaves: atlas, through: 0.7, wind: true });
  const solid = trialMaterial({ leaves: atlas, solid: true, through: 0.7, wind: true });
  const stone = trialMaterial({});
  const grass = new InstancedMesh(new BoxGeometry(1, 0.4, 1), solid, 10);
  const fern = new InstancedMesh(new BoxGeometry(1, 0.6, 1), leaves, 10);
  const rock = new InstancedMesh(new BoxGeometry(1, 0.3, 1), stone, 10);
  const crown = new InstancedMesh(new BoxGeometry(1, 12, 1), leaves, 10);
  const plants = new Group().add(grass, fern, rock, crown);
  const parts = sceneParts({
    three: { shadowMap: {} } as never,
    scene: new Group().add(plants),
    plants: () => [plants],
    people: () => [],
    scale: () => 1,
    setScale: () => undefined,
    setPost: () => undefined,
    setSimulation: () => undefined,
    setMessages: () => undefined,
  });
  return { leaves, solid, stone, grass, fern, rock, crown, parts };
};

const compile = (m: Material) => {
  const shader = {
    vertexShader: ShaderChunk.meshlambert_vert,
    fragmentShader: ShaderChunk.meshlambert_frag,
    uniforms: {},
  } as unknown as WebGLProgramParametersWithUniforms;
  m.onBeforeCompile(shader, null as never);
  return shader;
};

describe('grass: before, against opaque as now (#412, #419)', () => {
  it("tells the solid material by the leaf cards' atlas, not stones or the cards themselves", () => {
    const { leaves, solid, stone } = forest();
    expect(isLeafCard(solid)).toBe(false);
    expect([...solidLeaves([leaves, solid, stone])]).toEqual([[solid, leaves]]);
    // Without the leaf cards on the page there is nothing to swap back to.
    expect(solidLeaves([solid, stone]).size).toBe(0);
  });

  it('puts the leaf cards back on the solid plants while off, and gives them back after', () => {
    const { leaves, solid, stone, grass, fern, rock, crown, parts } = forest();
    parts.set('grassOpaque', false);
    expect(grass.material).toBe(leaves);
    expect([fern.material, rock.material, crown.material]).toEqual([leaves, stone, leaves]);
    parts.set('grassOpaque', true);
    expect(grass.material).toBe(solid);
    expect([fern.material, rock.material, crown.material]).toEqual([leaves, stone, leaves]);
  });

  it('says so, and changes nothing, on a page without solid plants', () => {
    const { solid, leaves, grass, parts } = forest();
    grass.material = leaves;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    parts.set('grassOpaque', false);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('&grass=opaque'));
    expect(grass.material).toBe(leaves);
    parts.set('grassOpaque', true);
    error.mockRestore();
    expect(solid.alphaTest).toBe(0);
  });

  it.each(['coverShaded', 'coverFarShade'] as const)(
    '%s twins the solid plants too, keeping them uncut',
    (part) => {
      const { leaves, solid, stone, grass, fern, rock, crown, parts } = forest();
      parts.set(part, false);
      const twin = grass.material as MeshLambertMaterial;
      expect(twin).not.toBe(solid);
      expect([twin.map, twin.alphaTest, twin.alphaToCoverage]).toEqual([
        (solid as MeshLambertMaterial).map,
        0,
        false,
      ]);
      // The same change to its shaders as the leaf cards get, on a program of its own.
      const own = compile(solid);
      const changed = compile(twin);
      if (part === 'coverShaded') {
        expect(changed.fragmentShader).toBe(`#undef USE_SHADOWMAP\n${own.fragmentShader}`);
        expect(twin.customProgramCacheKey()).toBe(`${solid.customProgramCacheKey()}|unshaded`);
      } else {
        expect(changed.fragmentShader).toContain('if ( length( vViewPosition ) > 15.0 )');
        expect(twin.customProgramCacheKey()).toBe(`${solid.customProgramCacheKey()}|far-shade`);
      }
      expect(fern.material).not.toBe(leaves);
      expect([rock.material, crown.material]).toEqual([stone, leaves]);
      parts.set(part, true);
      expect([grass.material, fern.material]).toEqual([solid, leaves]);
    },
  );
});
