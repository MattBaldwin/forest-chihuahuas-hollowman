/**
 * The real player models and clips, loaded in Node for pose checks (#198): the GLBs parse with
 * three's GLTFLoader (Meshopt-decoded; they carry no textures) and the clips are retargeted the
 * way the client does it.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { BodyFrame } from '@fch/protocol';
import { rigClips } from '../../src/characters/rig-loader';
import { PLAYER_RIGS } from '../../src/characters/rigs';
import type { LoadedRig } from '../../src/characters/rig-loader';

const MODELS = fileURLToPath(new URL('../../public/assets/core/models/', import.meta.url));

/** A shipped model, parsed as the client does. */
export async function parse(name: string): Promise<GLTF> {
  const buf = readFileSync(`${MODELS}${name}.glb`);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader.parseAsync(ab, '');
}

let animations: Promise<GLTF> | null = null;
const cache = new Map<BodyFrame, Promise<LoadedRig>>();

/** A body frame's model and resolved clips (loaded once per test file). */
export function loadRealRig(frame: BodyFrame): Promise<LoadedRig> {
  let p = cache.get(frame);
  if (!p) {
    p = (async () => {
      animations ??= parse('player-animations');
      const rig = PLAYER_RIGS[frame];
      const model = await parse(rig.asset.replace('models/', ''));
      return { source: model.scene, ...rigClips(rig, model, await animations) };
    })();
    cache.set(frame, p);
  }
  return p;
}
