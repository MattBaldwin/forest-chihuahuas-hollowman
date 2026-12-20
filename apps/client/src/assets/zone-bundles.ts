import type { AssetManager } from './asset-manager';
import type { ZoneResource } from './zone-streamer';

/**
 * The asset bundle of a zone ring (#31). Bundles come from the folder layout
 * (`assets-src/zone-<ring>/...`, see `assets-src/README.md`), so a zone's models, textures and
 * ambience land in its bundle without any list to edit.
 */
export function zoneBundle(ring: number): string {
  return `zone-${ring}`;
}

interface Load {
  cancelled: boolean;
  /** Refs this ring holds a reference on. */
  held: string[];
}

/**
 * Streams zone bundles through the `AssetManager`: a resident ring holds one reference on each
 * asset in its bundle, and releasing the ring drops them, so the last ring to let go of a shared
 * asset frees it (the manager's reference counting). `whenAllowed(ring)` holds a download back:
 * the game lets the spawn ring through at once and the others after the first frame, so only
 * `core` and the spawn ring's bundle are fetched before the first playable moment.
 *
 * A failed download is reported (the streamer logs it) and tried again the next time the ring is
 * acquired. Nothing here is authoritative: a missing zone asset is a missing decoration.
 */
export function zoneBundleResource(
  assets: AssetManager,
  whenAllowed: (ring: number) => Promise<void> = () => Promise.resolve(),
): ZoneResource & { holding(ring: number): readonly string[] } {
  const loads = new Map<number, Load>();
  return {
    name: 'zone-bundles',
    async acquire(ring) {
      const refs = assets.bundleRefs(zoneBundle(ring));
      if (refs.length === 0) return;
      const load: Load = { cancelled: false, held: [] };
      loads.set(ring, load);
      await whenAllowed(ring);
      if (load.cancelled) return;
      await Promise.all(
        refs.map((ref) =>
          assets.acquire(ref).then(() => {
            if (load.cancelled) assets.release(ref);
            else load.held.push(ref);
          }),
        ),
      );
    },
    release(ring) {
      const load = loads.get(ring);
      if (!load) return;
      loads.delete(ring);
      load.cancelled = true;
      for (const ref of load.held) assets.release(ref);
      load.held.length = 0;
    },
    holding(ring) {
      return loads.get(ring)?.held ?? [];
    },
  };
}
