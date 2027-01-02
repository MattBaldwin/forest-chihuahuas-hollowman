import { Raycaster, Vector2, type Camera } from 'three';
import { gameStore } from '../state/game-store';
import { rayToGround, withinRange, type Vec3 } from './ping-aim';
import { setPingAimer } from './ping-bridge';
import { statusMarkers } from '../scenes/downed/status-markers';
import {
  PingMarkerLayer,
  type EdgeInsets,
  type GroundOval,
  type GroundRingSpec,
  type ScreenBox,
} from './ping-markers';
import { SpeechBubbleLayer } from './speech-bubbles';

/** What the game scene gives the pings (#87): where to draw, its camera and the ground. */
export interface ScenePingsOptions {
  /** The element over the canvas the markers go in (the canvas's parent). */
  host: HTMLElement;
  camera: Camera;
  heightAt: (x: number, z: number) => number;
}

/**
 * Pings in the game scene: the marker layer, and the aimer the ping UI places pings with (the
 * crosshair, or a tapped point on touch screens). The scene calls `update` once a frame after
 * the camera moves, with the local player's drawn position.
 */
export class ScenePings {
  private readonly layer: PingMarkerLayer;
  /** Downed teammates and packs (#42), placed the same way as pings. */
  private readonly status: PingMarkerLayer;
  /** Creatures' lines (#50). */
  private readonly speech: SpeechBubbleLayer;
  private readonly camera: Camera;
  private player: Vec3 | null = null;
  private readonly ray = new Raycaster();
  private readonly ndc = new Vector2();

  constructor({ host, camera, heightAt }: ScenePingsOptions) {
    this.camera = camera;
    const nameOf = (playerId: string) => {
      const lobby = gameStore.getState().lobby;
      return lobby?.players.find((p) => p.playerId === playerId)?.displayName;
    };
    this.layer = new PingMarkerLayer(host, nameOf);
    this.status = new PingMarkerLayer(host, nameOf, statusMarkers, 'status-markers');
    this.speech = new SpeechBubbleLayer(host, () => gameStore.getState());
    setPingAimer({
      aim: (x, y, range) => {
        const player = this.player;
        if (!player) return null;
        this.ndc.set(x, y);
        this.ray.setFromCamera(this.ndc, this.camera);
        const { origin, direction } = this.ray.ray;
        // Far enough to reach the edge of the range on the far side of the player.
        const reach =
          Math.hypot(origin.x - player.x, origin.y - player.y, origin.z - player.z) + range;
        const hit = rayToGround(origin, direction, heightAt, reach);
        return withinRange(player, hit, range, heightAt);
      },
    });
  }

  /**
   * The edge a marker off screen goes to: inside the safe area, and along it clear of the touch
   * controls (#296 round 10). For pings and status markers alike.
   */
  setEdge(insets: () => EdgeInsets, clear: () => readonly ScreenBox[]): void {
    for (const layer of [this.layer, this.status]) {
      layer.insets = insets;
      layer.edgeClear = clear;
    }
  }

  /** The ring and name card of the thing Use acts on: edge markers keep clear of them (#397). */
  setUseClear(boxes: () => readonly ScreenBox[]): void {
    for (const layer of [this.layer, this.status]) layer.useClear = boxes;
  }

  /** The HUD's cards: markers on screen keep out from under them (#393). */
  setCards(cards: () => readonly ScreenBox[]): void {
    for (const layer of [this.layer, this.status]) layer.cardClear = cards;
  }

  /** Where a downed teammate's ground ring is centred (under their drawn chest). */
  setAnchor(anchor: (entityId: number) => Vec3 | null): void {
    this.status.anchor = anchor;
  }

  /** The oval a downed teammate's ground ring takes round their drawn body (#397 rule 2). */
  setOval(oval: (entityId: number) => GroundOval | null): void {
    this.status.oval = oval;
  }

  /** Whether a downed teammate's body is drawn plainly (not faded for the camera, #397). */
  setSeen(seen: (entityId: number) => boolean): void {
    this.status.seen = seen;
  }

  /** The other characters standing (not the local player, not the downed): see `standing`. */
  setStanding(standing: () => readonly Vec3[]): void {
    this.status.standing = standing;
  }

  /**
   * What the downed teammates' markers are placed from (debug handles only: end-to-end probes
   * measure a marker against the drawn body and the characters standing round it).
   */
  debugStatus(): {
    camera: Camera;
    player: Vec3 | null;
    anchor: (entityId: number) => Vec3 | null;
    standing: () => readonly Vec3[];
  } {
    return {
      camera: this.camera,
      player: this.player,
      anchor: this.status.anchor,
      standing: this.status.standing,
    };
  }

  /** This frame's downed teammates close by: ground rings to draw, and outlines to light. */
  get downed(): { grounds: readonly GroundRingSpec[]; outlines: readonly number[] } {
    return { grounds: this.status.grounds, outlines: this.status.outlines };
  }

  /** This frame's marked things in view, guide's and packs' first (#397 rule 7). */
  get marked(): readonly { pingId: number; x: number; y: number; z: number; radius: number }[] {
    return this.layer.inView.length === 0
      ? this.status.inView
      : [...this.status.inView, ...this.layer.inView];
  }

  update(player: Vec3 | null): void {
    this.player = player ? { x: player.x, y: player.y, z: player.z } : null;
    // Project with this frame's camera, not the one the last render left (no lag when turning).
    this.camera.updateMatrixWorld();
    // One list of what is placed for both layers, so no two markers lie over each other
    // (#397 blind review). Teammates, packs and the guide first: they keep their places.
    const placed: ScreenBox[] = [];
    this.status.update(this.camera, this.player, undefined, undefined, undefined, placed);
    this.layer.update(this.camera, this.player, undefined, undefined, undefined, placed);
    this.speech.update(this.camera);
  }

  dispose(): void {
    setPingAimer(null);
    this.layer.dispose();
    this.status.dispose();
    this.speech.dispose();
  }
}
