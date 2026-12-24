import type { Object3D } from 'three';
import type { StashView } from '../../state/game-store';

/**
 * The shared camp stash in the world (#38): a wooden crate standing where the authority says
 * the stash is (`STASH_CHANGED`), turned so its front faces the fire at the camp's centre. It
 * stays hidden until the first sync. It only shows the stash; opening it goes through the
 * interaction prompt.
 */
export class CampStashView {
  readonly root: Object3D;
  private readonly heightAt: (x: number, z: number) => number;
  private placed: { x: number; z: number } | null = null;

  constructor(root: Object3D, heightAt: (x: number, z: number) => number) {
    this.root = root;
    this.heightAt = heightAt;
    root.name = 'camp-stash';
    root.visible = false;
  }

  /** Per frame: follow the authority's stash (cheap when it has not moved). */
  update(stash: StashView | null): void {
    if (!stash) return;
    const { x, z } = stash.position;
    if (this.placed && this.placed.x === x && this.placed.z === z) return;
    this.placed = { x, z };
    this.root.position.set(x, this.heightAt(x, z), z);
    // The crate's front is its local +z: point it at the fire (the origin).
    this.root.rotation.set(0, Math.atan2(-x, -z), 0);
    this.root.visible = true;
    this.root.updateMatrixWorld(true);
  }
}
