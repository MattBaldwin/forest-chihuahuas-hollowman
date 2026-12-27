import { requestRedraw } from '../engine/still-frame';
import type { WebGLRenderer } from 'three';
import { Mesh, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { AssetManager } from './asset-manager';
import { resolveAssetUrl } from './asset-url';
import manifest from './manifest.generated.json';
import type { AssetManifest, ManifestEntry } from './manifest-types';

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

/**
 * An AssetManager wired to Three.js loaders: GLB with Meshopt + KTX2, standalone KTX2.
 *
 * No Draco: no model uses it (`pnpm assets:check` rejects one that does), so its decoder is not
 * shipped (#161). The Basis transcoder is the one three.js references by `import.meta.url`, which
 * Vite emits once as hashed files under the build's base path (no transcoder path is set).
 */
function redrawn<T>(value: T): T {
  requestRedraw();
  return value;
}

export function createThreeAssetManager(renderer: WebGLRenderer): AssetManager {
  const ktx2 = new KTX2Loader().detectSupport(renderer);
  const gltf = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);

  return new AssetManager(
    manifest as AssetManifest,
    {
      // A load that lands while single player is paused is drawn into the held picture (#354).
      gltf: (entry: ManifestEntry, onProgress) =>
        gltf.loadAsync(resolveAssetUrl(entry.url), progressHandler(onProgress)).then(redrawn),
      ktx2: (entry: ManifestEntry, onProgress) =>
        ktx2.loadAsync(resolveAssetUrl(entry.url), progressHandler(onProgress)).then(redrawn),
    },
    (value, entry) => {
      if (entry.kind === 'gltf') disposeObject((value as GLTF).scene);
      else if (entry.kind === 'ktx2') (value as Texture).dispose();
    },
  );
}

export type { GLTF };
