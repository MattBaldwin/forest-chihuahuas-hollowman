import type { Object3D } from 'three';

/** What of a character says it is fighting (a `CharacterView`; `swinging` once #310 is in). */
interface Fighter {
  readonly combatLayer: {
    readonly weight: number;
    readonly clip?: string | null;
    readonly time?: number;
  };
  readonly swinging?: boolean;
  /** A light blow has its feet (#310): no clip tells of it. */
  readonly steps?: boolean;
  /** How far round to its left a blow has its chest (radians). */
  readonly twisted?: number;
  /** How it moves, by the rules (`CROUCH` for one). */
  readonly mode?: string | null;
}

const views = new WeakMap<Object3D, () => Fighter | null>();

/** Lets a new body know when its character fights. `root` is the `PlayerView`'s. */
export function followFights(root: Object3D, fighter: () => Fighter | null): void {
  views.set(root, fighter);
}

/** How far the model's pose is a blow's, a dodge's or a fall's now (0 to 1): then it is left alone. */
export function fights(model: Object3D): number {
  const root = model.parent?.parent;
  const own = root ? views.get(root)?.() : null;
  if (!own) return 0;
  return own.swinging || own.steps ? 1 : own.combatLayer.weight;
}

/** Whether a model's character strikes a blow of its own now. */
export function strikes(model: Object3D): boolean {
  const root = model.parent?.parent;
  return (root ? views.get(root)?.()?.swinging : false) === true;
}

/** How far round to its left a blow on a model's character has its chest now (radians). */
export function twisted(model: Object3D): number {
  const root = model.parent?.parent;
  return (root ? views.get(root)?.()?.twisted : undefined) ?? 0;
}

/** Whether a model's character is crouched, by the rules: at once, whatever its clips still show. */
export function ducks(model: Object3D): boolean {
  const root = model.parent?.parent;
  return (root ? views.get(root)?.()?.mode : null) === 'CROUCH';
}

/** Whether a model's character is down. */
export function felled(model: Object3D): boolean {
  const root = model.parent?.parent;
  const layer = root ? views.get(root)?.()?.combatLayer : undefined;
  return layer?.clip === 'defeated';
}

/** How long ago a model's character was struck down (seconds, by its own clock), or under 0. */
export function fallen(model: Object3D): number {
  const root = model.parent?.parent;
  const layer = root ? views.get(root)?.()?.combatLayer : undefined;
  return layer?.clip === 'defeated' ? (layer.time ?? 0) : -1;
}

/** Which way the last blow on a model's character went, in the world; none is known: null. */
export function blowOn(model: Object3D): { x: number; z: number } | null {
  return (model.parent?.parent?.userData.blow as { x: number; z: number } | undefined) ?? null;
}

/** Whether it rolls or lies: posed over level ground, with no foot to stand it on the real one. */
export function offItsFeet(model: Object3D): boolean {
  const root = model.parent?.parent;
  const layer = root ? views.get(root)?.()?.combatLayer : undefined;
  return !!layer && layer.weight > 0.5 && (layer.clip === 'defeated' || layer.clip === 'dodge');
}
