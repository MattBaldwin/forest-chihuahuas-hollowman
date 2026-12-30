import { ShaderLib, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import { trialMaterial } from '../src/scenes/look-trial/material';
import { moment } from '../src/scenes/look-trial/moment';
import { plain } from '../src/scenes/look-trial/twilight';
import { setMoment, setScript, T } from '../src/scenes/look-trial/uniforms';

/**
 * The painted figures (#327) and the dusk (#411) are built apart and meet in two places that no
 * merge conflict shows: a line of the shared surface, and the light by the share of day alone. These
 * hold with either of them in first.
 */
const compiled = (m: ReturnType<typeof trialMaterial>): string => {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  m.onBeforeCompile(shader as never, null as never);
  return shader.fragmentShader;
};
const painted = import.meta.glob<{
  paintedMaterial(paint: { color: Texture; relief: Texture }): ReturnType<typeof trialMaterial>;
}>('../src/scenes/look-trial/painted.ts');

describe("where the look trial's figures and its dusk meet", () => {
  it('keeps the line at which a painted figure adds the light at its edge', () => {
    expect(compiled(trialMaterial({})).split('* vec3( 1.0, 0.5, 0.17 ) * ltLit;')).toHaveLength(2);
  });

  it('builds the painted surface, once there is one', async () => {
    for (const load of Object.values(painted)) {
      const { paintedMaterial } = await load();
      const text = compiled(paintedMaterial({ color: new Texture(), relief: new Texture() }));
      expect(text).toContain('ltFire *= vec3( 1.0, 1.08, 1.41 );');
    }
  });

  it('sets the light by the share of day alone', () => {
    for (const day of [1, 0.4, 0]) {
      setMoment(plain(day, moment({ at: 0, day: 1 })));
      const want = JSON.stringify(T);
      setScript(1 - day);
      setScript(day);
      expect(JSON.stringify(T)).toBe(want);
    }
  });
});
