import type { WebGLRenderer } from 'three';
import { Mesh, type Material, type Object3D, type Texture } from 'three';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { AssetManager } from './asset-manager';
import { resolveAssetUrl } from './asset-url';
import manifest from './manifest.generated.json';
import type { AssetManifest, ManifestEntry } from './manifest-types';

/** Where the Draco and Basis decoders are served from (copied by the Vite plugin). */
export const DECODER_PATH = `${import.meta.env.BASE_URL}decoders/`;

function progressHandler(onProgress: (f: number) => void) {
  return (event: ProgressEvent) => {
    if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total);
  };
}

function disposeObject(root: Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry.dispose();
    const materials: Material[] = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value && typeof value === 'object' && (value as Texture).isTexture)
          (value as Texture).dispose();
      }
      material.dispose();
    }
  });
}

/** An AssetManager wired to Three.js loaders: GLB with Meshopt + Draco + KTX2, standalone KTX2. */
export function createThreeAssetManager(renderer: WebGLRenderer): AssetManager {
  const draco = new DRACOLoader().setDecoderPath(`${DECODER_PATH}draco/`);
  const ktx2 = new KTX2Loader().setTranscoderPath(`${DECODER_PATH}basis/`).detectSupport(renderer);
  const gltf = new GLTFLoader()
    .setDRACOLoader(draco)
    .setKTX2Loader(ktx2)
    .setMeshoptDecoder(MeshoptDecoder);

  return new AssetManager(
    manifest as AssetManifest,
    {
      gltf: (entry: ManifestEntry, onProgress) =>
        gltf.loadAsync(resolveAssetUrl(entry.url), progressHandler(onProgress)),
      ktx2: (entry: ManifestEntry, onProgress) =>
        ktx2.loadAsync(resolveAssetUrl(entry.url), progressHandler(onProgress)),
    },
    (value, entry) => {
      if (entry.kind === 'gltf') disposeObject((value as GLTF).scene);
      else if (entry.kind === 'ktx2') (value as Texture).dispose();
    },
  );
}

export type { GLTF };
