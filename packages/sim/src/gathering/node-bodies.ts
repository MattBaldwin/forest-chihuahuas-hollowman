import { ResourceNodeType, type ContentRegistry, type ResourceNodeDef } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { PhysicsWorld } from '../physics/physics-world';
import type { StaticPrimitive } from '../physics/static-world';

/** How far a body reaches into the ground, m: on a slope its downhill side must not hang. */
const SUNK = 0.4;
/** The cross-section of half a body: how far out, and how high there, as shares of the whole. */
const PROFILE = [
  [1, 0.15],
  [0.85, 0.6],
  [0.5, 0.92],
  [0, 1],
] as const;
const AROUND = 12;

/**
 * What a node is to walk into and over (#483): low and rounded, by its content's `body`. A `MOUND`
 * falls off on every side, a `LOG` along its length only. Null for what feet pass through.
 */
export function nodeBody(
  def: Pick<ResourceNodeDef, 'body'>,
  site: Pick<ResourceNodeSite, 'x' | 'y' | 'z' | 'yaw' | 'size'>,
): StaticPrimitive | null {
  const { body } = def;
  if (!body) return null;
  const [a, b, h] = [
    (body.length * site.size) / 2,
    (body.width * site.size) / 2,
    body.height * site.size,
  ];
  const points: number[] = [];
  if (body.shape === 'LOG') {
    for (const x of [-a, a])
      for (const side of [-1, 1]) {
        points.push(x, -SUNK, side * b);
        for (const [out, up] of PROFILE) points.push(x, h * up, side * b * out);
      }
  } else {
    for (let i = 0; i < AROUND; i++) {
      const t = (i / AROUND) * 2 * Math.PI;
      const [x, z] = [a * Math.cos(t), b * Math.sin(t)];
      points.push(x, -SUNK, z);
      for (const [out, up] of PROFILE) points.push(x * out, h * up, z * out);
    }
  }
  return {
    shape: { type: 'HULL', points },
    position: { x: site.x, y: site.y, z: site.z },
    rotation: { x: 0, y: Math.sin(site.yaw / 2), z: 0, w: Math.cos(site.yaw / 2) },
  };
}

export interface NodeBodies {
  /** Node `id` was used up (`there` false), or has grown back. */
  set(id: number, there: boolean): void;
  /** Every node but the `spent` ones is there. */
  sync(spent: ReadonlySet<number>): void;
}

/**
 * The bodies of a world's resource nodes, in its physics for as long as each node is there. The
 * authority keeps one, and so does every client's prediction, fed by `RESOURCE_NODES_CHANGED`.
 */
export function createNodeBodies(
  physics: Pick<PhysicsWorld, 'addPrimitive' | 'removeStatic'>,
  sites: readonly ResourceNodeSite[],
  content: ContentRegistry,
): NodeBodies {
  const bodies = sites.map((s) => {
    const def = content.get(ResourceNodeType, s.node);
    return def ? nodeBody(def, s) : null;
  });
  const standing = new Map<number, ReturnType<PhysicsWorld['addPrimitive']>>();
  const set = (id: number, there: boolean): void => {
    const body = bodies[id];
    const now = standing.get(id);
    if (!body || there === (now !== undefined)) return;
    if (now) {
      physics.removeStatic(now);
      standing.delete(id);
    } else standing.set(id, physics.addPrimitive(body));
  };
  const sync = (spent: ReadonlySet<number>): void => {
    for (let id = 0; id < bodies.length; id++) set(id, !spent.has(id));
  };
  sync(new Set());
  return { set, sync };
}
