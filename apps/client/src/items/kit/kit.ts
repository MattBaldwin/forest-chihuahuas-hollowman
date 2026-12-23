import type { BufferGeometry } from 'three';
import {
  BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { AssetManager } from '../../assets/asset-manager';
import type { GLTF } from '../../assets/three-loaders';
import type { ItemModel, ItemModelKit, SurfaceOptions } from '../model';

/**
 * The kit a model builds with, over the game's asset manager. It refuses any ref the model does
 * not list in `uses`, so the list the icon atlas hashes (`scripts/item-icons/inputs.ts`) is
 * always complete.
 */
export function createItemModelKit(assets: AssetManager, model: ItemModel): ItemModelKit {
  const allowed = new Set(model.uses);
  const acquire = <T>(ref: string): Promise<T> => {
    if (!allowed.has(ref))
      throw new Error(`${model.asset} loads "${ref}" but does not list it in uses`);
    return assets.acquire<T>(ref);
  };
  const map = async (ref: string, repeat: readonly [number, number]): Promise<Texture> => {
    const shared = await acquire<Texture>(ref);
    const t = shared.clone();
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  return {
    async scan(ref, options = {}) {
      const gltf = await acquire<GLTF>(ref);
      const root = gltf.scene.clone(true);
      root.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        node.geometry = toFloat32(node.geometry);
        const own = (m: Material) => {
          const c = m.clone();
          if (c instanceof MeshStandardMaterial) {
            // The packed map's occlusion channel is smeared by block compression into dark
            // blotches; the studio's shadows give the contact darkening instead.
            c.aoMap = null;
            if (options.metal !== true) {
              c.metalnessMap = null;
              c.metalness = 0;
            }
          }
          return c;
        };
        node.material = Array.isArray(node.material)
          ? node.material.map(own)
          : own(node.material as Material);
      });
      return root;
    },
    async surface(name, options: SurfaceOptions = {}) {
      const repeat = options.repeat ?? [1, 1];
      const base = `textures/props/item-${name}`;
      const [diff, nor, rough] = await Promise.all([
        map(`${base}-diff`, repeat),
        map(`${base}-nor`, repeat),
        map(`${base}-rough`, repeat),
      ]);
      diff.colorSpace = SRGBColorSpace;
      const s = options.normalScale ?? 1;
      return new MeshStandardMaterial({
        map: diff,
        normalMap: nor,
        // KTX2 maps are not flipped on upload, so image "up" (an OpenGL normal map's +green) runs
        // toward -v: negate green, as three's GLTFLoader does for glTF normal maps.
        normalScale: new Vector2(s, -s),
        roughnessMap: rough,
        roughness: options.roughness ?? 1,
        metalness: options.metalness ?? 0,
        color: options.color ?? 0xffffff,
        vertexColors: options.vertexColors ?? false,
      });
    },
  };
}

/**
 * A copy of `geometry` with every attribute as plain float32. Optimized scans store positions,
 * normals and UVs quantized (normalized 16- and 8-bit integers); reshaping writes values those
 * cannot hold.
 */
function toFloat32(geometry: BufferGeometry): BufferGeometry {
  const out = geometry.clone();
  for (const [name, attr] of Object.entries(out.attributes)) {
    if (attr.array instanceof Float32Array && !attr.normalized) continue;
    const data = new Float32Array(attr.count * attr.itemSize);
    for (let i = 0; i < attr.count; i++)
      for (let c = 0; c < attr.itemSize; c++) data[i * attr.itemSize + c] = attr.getComponent(i, c);
    out.setAttribute(name, new BufferAttribute(data, attr.itemSize));
  }
  return out;
}

/** Every mesh under `root`. */
export function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((n) => {
    if (n instanceof Mesh) out.push(n);
  });
  return out;
}

/**
 * Applies every mesh's transform (relative to `root`) to its geometry and resets it, so code can
 * reshape the scan in the model's own metres.
 */
export function bakeTransforms(root: Object3D): Mesh[] {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const out = meshes(root);
  for (const mesh of out) {
    mesh.geometry.applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
    mesh.removeFromParent();
    mesh.position.set(0, 0, 0);
    mesh.quaternion.identity();
    mesh.scale.set(1, 1, 1);
    root.add(mesh);
  }
  for (const child of [...root.children])
    if (!out.includes(child as Mesh)) child.removeFromParent();
  root.updateMatrixWorld(true);
  return out;
}
