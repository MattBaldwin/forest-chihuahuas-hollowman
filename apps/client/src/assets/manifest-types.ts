export type AssetKind = 'gltf' | 'ktx2' | 'audio' | 'json' | 'font' | 'image';

export interface ManifestEntry {
  /**
   * URL relative to the site root, e.g. `/assets/core/models/lantern.glb`. Resolve it with
   * `resolveAssetUrl` before fetching: the build may be served under a base path.
   */
  url: string;
  bundle: string;
  kind: AssetKind;
  bytes: number;
}

/** Maps `AssetRef`s (from content) to files, grouped into bundles (`core`, `zone-1`, ...). */
export interface AssetManifest {
  assets: Record<string, ManifestEntry>;
  bundles: Record<string, string[]>;
}
