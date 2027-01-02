import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type Material,
  type Mesh,
  ShaderChunk,
  ShaderLib,
  type ShaderMaterial,
  Texture,
} from 'three';
import { expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { readBody } from '../src/scenes/look-trial/body';

/** What the textures show is no matter here, and painting them takes most of the time. */
vi.mock('../src/scenes/look-trial/textures', async (original) => {
  const { Texture } = await import('three');
  const real = Object.entries(await original<object>());
  const none = Object.fromEntries(
    real.map(([name, v]) => [name, typeof v === 'function' ? () => new Texture() : (v as unknown)]),
  );
  const all = new Proxy({}, { get: () => new Texture() });
  return { ...none, painting: () => ({ next: () => ({ done: true, value: all }) }) };
});

const TYPE =
  /^(?:(?:const|uniform|varying|attribute|in|out|flat|highp|mediump|lowp)\s+)*(?:float|int|uint|bool|[biu]?vec[234]|mat[234]|[iu]?sampler\w+)\s+(\w+)\s*(?=[=;,[]|$)/;

/** The names a declaration gives, or none if the statement is no declaration. */
function names(statement: string): string[] {
  const first = TYPE.exec(statement.trim());
  if (!first) return [];
  const all = [first[1]!];
  let depth = 0;
  const rest = statement.trim().slice(first[0].length);
  for (let i = 0; i < rest.length; i++) {
    if ('([{'.includes(rest[i]!)) depth++;
    else if (')]}'.includes(rest[i]!)) depth--;
    else if (rest[i] === ',' && !depth) all.push(/^\s*(\w+)/.exec(rest.slice(i + 1))?.[1] ?? '');
  }
  return all;
}

/**
 * Names declared twice in one block. A graphics card refuses such a shader and nothing is drawn with
 * it, but no other unit test compiles one: two branches that each add a value merge without a
 * conflict. Two declarations count only if both can be there at once, so not `#if` and its `#else`.
 */
function twice(shader: string): string[] {
  const found: string[] = [];
  const blocks: Map<string, string[][]>[] = [new Map()];
  const branch: string[] = [];
  let [parens, conditions, statement] = [0, 0, ''];
  const end = () => {
    for (const name of names(statement)) {
      const before = blocks.at(-1)!.get(name) ?? [];
      const within = (a: string[], b: string[]) => a.every((x, i) => x === b[i]);
      if (before.some((b) => within(b, branch) || within(branch, b))) found.push(name);
      blocks.at(-1)!.set(name, [...before, [...branch]]);
    }
    statement = '';
  };
  const text = shader.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*/g, '');
  for (const line of text.split('\n')) {
    const word = /^\s*#\s*(\w+)/.exec(line)?.[1];
    if (word) {
      if (word.startsWith('if')) branch.push(`${conditions++}`);
      else if (word === 'else' || word === 'elif') branch.push(`${branch.pop()}'`);
      else if (word === 'endif') branch.pop();
      continue;
    }
    for (const c of `${line}\n`) {
      if (c === '(') parens++;
      if (c === ')') parens--;
      if (c === ';' && !parens) end();
      else if (c === '{') {
        blocks.push(new Map());
        statement = '';
      } else if (c === '}') {
        blocks.pop();
        statement = '';
      } else statement += c;
    }
  }
  return found;
}

const LIB = {
  MeshLambertMaterial: ShaderLib.lambert,
  MeshStandardMaterial: ShaderLib.standard,
  MeshBasicMaterial: ShaderLib.basic,
  MeshDepthMaterial: ShaderLib.depth,
} as const;

/** Both shaders as three hands them on, their chunks filled in. */
function handedOn(m: Material): string[] {
  const { vertexShader, fragmentShader } =
    (m as ShaderMaterial).isShaderMaterial === true
      ? (m as ShaderMaterial)
      : LIB[m.type as keyof typeof LIB];
  const shader = { vertexShader, fragmentShader, uniforms: {} };
  m.onBeforeCompile(shader as never, null as never);
  const fill = (text: string): string =>
    text.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_, name: string) =>
      fill(ShaderChunk[name as keyof typeof ShaderChunk]),
    );
  return [fill(shader.vertexShader), fill(shader.fragmentShader)];
}

it('sees a name declared twice, and only where both would be there', () => {
  expect(twice('void main() {\n  vec2 a = vec2( 1.0, 2.0 );\n  float a = 1.0;\n}')).toEqual(['a']);
  expect(twice('uniform float a, b;\nvarying vec3 b;')).toEqual(['b']);
  expect(twice('#ifdef X\nfloat a;\n#else\nvec2 a;\n#endif\n{ float a; }')).toEqual([]);
  expect(twice('float a;\n#ifdef X\nvec2 a;\n#endif')).toEqual(['a']);
});

it('declares no name twice in any shader of the forest', async () => {
  const { LookTrial } = await import('../src/scenes/look-trial/look-trial');
  const still = (name: string) => ({
    shape: readBody(
      new Uint8Array(readFileSync(resolve(__dirname, `../src/scenes/look-trial/${name}.bin`)))
        .buffer,
    ).geometry,
    paint: { color: new Texture(), relief: new Texture() },
  });
  const checked = new Set<string>();
  const codes = new Map<string, string>();
  for (const level of ['MEDIUM', 'LOW'] as const) {
    const trial = new LookTrial(QUALITY_PRESETS[level], { dispose: () => undefined } as never, {
      standing: still('hollowed-standing'),
      sitting: still('hollowed-sitting'),
      guardian: still('guardian'),
    });
    trial.root.traverse((o) => {
      const { material, customDepthMaterial } = o as Mesh;
      for (const m of [material, customDepthMaterial].flat()) {
        if (!m || checked.has(m.uuid)) continue;
        checked.add(m.uuid);
        for (const text of handedOn(m)) expect(twice(text), m.name || m.type).toEqual([]);
        // Three links one program per key: a number left in the code would show on the wrong surface.
        const key = m.customProgramCacheKey();
        if (!key.startsWith('look-trial|')) continue;
        const code = handedOn(m).join();
        expect(code === (codes.get(key) ?? code), key).toBe(true);
        codes.set(key, code);
      }
    });
    trial.dispose();
  }
  expect(checked.size).toBeGreaterThan(20);
}, 120_000);

it('links one program for surfaces that differ only by numbers, and another for another kind', async () => {
  const { trialMaterial } = await import('../src/scenes/look-trial/material');
  const bark = { detail: new Texture(), lay: 'uv', moss: '#56712f', opens: true } as const;
  const a = trialMaterial({ ...bark, scale: 0.6, tone: 0.7, bump: 1.5, mossAmount: 0.3 });
  const b = trialMaterial({ ...bark, scale: 2, tone: 1, bump: 0.8, mossAmount: 0.9, edge: 1 });
  expect(b.customProgramCacheKey()).toBe(a.customProgramCacheKey());
  expect(handedOn(b)).toEqual(handedOn(a));
  const cloth = trialMaterial({ ...bark, cloth: true });
  expect(cloth.customProgramCacheKey()).not.toBe(a.customProgramCacheKey());
});
