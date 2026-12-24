/**
 * The link between the ping UI (React, no 3D) and the game scene (Three.js) for #87. The scene
 * registers how to aim (it owns the camera and the terrain); the UI asks it for a point and
 * sends the `PING` intent. The authority checks type, position and range, and decides.
 */
import { PingTypeType, type PingTypeDef } from '@fch/content';
import { gameContent } from '../content';
import { crosshairNdcY } from '../camera/crosshair';
import { dispatchIntent } from '../state/game-store';
import { commsStore, trackCommsRequest } from './comms-store';
import type { Vec3 } from './ping-aim';

export interface PingAimer {
  /**
   * The ground point under screen position (`ndcX`, `ndcY` in −1…1; the crosshair is at 0, `crosshairNdcY()`, which is above the
   * middle on an upright screen, #273),
   * within `range` metres of the local player, or null when the scene cannot aim (not loaded).
   */
  aim(ndcX: number, ndcY: number, range: number): Vec3 | null;
}

let aimer: PingAimer | null = null;

/** The game scene: register (or, with null, remove) the aimer. */
export function setPingAimer(next: PingAimer | null): void {
  aimer = next;
}

let ordered: PingTypeDef[] | null = null;

/** The game's ping types, in picker order. */
export function pingTypes(): readonly PingTypeDef[] {
  ordered ??= [...gameContent().all(PingTypeType)].sort((a, b) => a.order - b.order);
  return ordered;
}

export function pingTypeById(id: string): PingTypeDef | undefined {
  return pingTypes().find((t) => t.id === id);
}

/**
 * Place a ping of `pingType` at the ground under a screen point (the crosshair by default).
 * Returns whether a request went out; the authority's answer arrives as events or a refusal.
 */
export function placePing(pingType: string, ndcX = 0, ndcY = crosshairNdcY()): boolean {
  const type = pingTypeById(pingType);
  const point = type ? aimer?.aim(ndcX, ndcY, type.maxRangeMeters) : null;
  if (!type || !point) {
    commsStore.setState({ notice: { reason: 'CANNOT_AIM', at: performance.now() } });
    return false;
  }
  const id = dispatchIntent({
    type: 'PING',
    pingType: type.id,
    x: point.x,
    y: point.y,
    z: point.z,
  });
  trackCommsRequest(id);
  return id !== null;
}
