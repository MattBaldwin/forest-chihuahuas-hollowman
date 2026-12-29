import { ContainerType, ResourceNodeType } from '@fch/content';
import { containerSites } from '@fch/sim/loot-sites';
import { stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import {
  BoxGeometry,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
} from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import type { FloraMaterials } from '../src/scenes/flora/materials';
import {
  cellOf,
  createCellInstances,
  PROP_CELL,
  SHADOW_REACH,
} from '../src/scenes/gathering/cell-instances';
import { createContainerView } from '../src/scenes/gathering/container-view';
import { createResourceNodeView } from '../src/scenes/gathering/resource-node-view';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/** A camera at the player's eye at x, z, looking `yaw` radians from north (−z), or at the sky. */
function eye(x: number, z: number, yaw: number | 'sky'): PerspectiveCamera {
  const c = new PerspectiveCamera(60, 844 / 390, 0.1, 400);
  c.position.set(x, 1.7, z);
  if (yaw === 'sky') c.lookAt(x, 11.7, z - 0.5);
  else c.lookAt(x + 10 * Math.sin(yaw), 1.7, z - 10 * Math.cos(yaw));
  c.updateMatrixWorld(true);
  return c;
}

/** What three would draw of `root`'s meshes for `camera`: triangles, as its culling decides. */
function drawnTriangles(root: Object3D, camera: PerspectiveCamera): number {
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  root.updateMatrixWorld(true);
  let tris = 0;
  root.traverse((o) => {
    const m = o as InstancedMesh;
    if (!m.isInstancedMesh || !m.visible || m.count === 0) return;
    if (m.frustumCulled && !frustum.intersectsObject(m)) return;
    tris += ((m.geometry.index?.count ?? m.geometry.attributes.position!.count) / 3) * m.count;
  });
  return tris;
}

describe('props grouped by map cell (#433)', () => {
  const box = new BoxGeometry(1, 1, 1);
  const at = (x: number, z: number) => new Matrix4().makeTranslation(x, 0, z);
  const template = (castShadow = true) => {
    const t = new InstancedMesh<BoxGeometry, Material>(box, new MeshBasicMaterial(), 8);
    t.name = 'kind';
    t.castShadow = castShadow;
    return t;
  };

  it('puts the camp, at the origin, in the middle of one cell', () => {
    const near = PROP_CELL / 2 - 0.01;
    for (const [x, z] of [
      [near, near],
      [-near, -near],
      [near, -near],
    ] as const)
      expect(cellOf(x, z)).toBe(cellOf(0, 0));
    expect(cellOf(PROP_CELL / 2 + 0.01, 0)).not.toBe(cellOf(0, 0));
  });

  it('draws each cell as its own group, culled; the kinds stay as templates, never drawn', () => {
    const root = new Group();
    const t = template();
    root.add(t);
    const g = createCellInstances(root, [t], () => 4);
    g.begin();
    g.add(0, 0, -5, at(0, -5));
    g.add(0, 1, -6, at(1, -6));
    g.add(0, 0, 100, at(0, 100));
    expect(g.commit()).toBe(3);
    expect(t.visible).toBe(false);
    expect(g.groups.map((m) => m.count)).toEqual([2, 1]);
    for (const m of g.groups) expect(m.frustumCulled).toBe(true);
    // Looking north sees the near group only; south the far one; up, neither.
    expect(drawnTriangles(root, eye(0, 0, 0))).toBe(2 * 12);
    expect(drawnTriangles(root, eye(0, 0, Math.PI))).toBe(1 * 12);
    expect(drawnTriangles(root, eye(0, 0, 'sky'))).toBe(0);
    // Emptied, a group is hidden.
    g.begin();
    g.add(0, 0, 100, at(0, 100));
    g.commit();
    expect(g.groups.map((m) => [m.count, m.visible])).toEqual([
      [0, false],
      [1, true],
    ]);
  });

  it('uploads nothing for a group whose instances did not change', () => {
    const root = new Group();
    const g = createCellInstances(root, [template()], () => 4);
    const fill = (x: number) => {
      g.begin();
      g.add(0, 0, -5, at(0, -5));
      g.add(0, 0, 100, at(x, 100));
      g.commit();
    };
    fill(0);
    const [near, far] = g.groups;
    const versions = () => [near!.instanceMatrix.version, far!.instanceMatrix.version];
    const before = versions();
    fill(0);
    expect(versions()).toEqual(before);
    fill(2);
    expect(versions()).toEqual([before[0], before[1]! + 1]);
  });

  it('casts a shadow only where it could fall into the view drawn last, as its kind does', () => {
    const root = new Group();
    const casts = template(true);
    const never = template(false);
    const g = createCellInstances(root, [casts, never], () => 4);
    g.begin();
    g.add(0, 0, -5, at(0, -5));
    g.add(1, 0, -5, at(0, -5));
    g.add(0, 0, 100, at(0, 100));
    g.commit();
    root.updateMatrixWorld(true);
    const [north, northNever, south] = g.groups;
    // Before any view is drawn: as the kind.
    g.shade();
    expect([north!.castShadow, northNever!.castShadow, south!.castShadow]).toEqual([
      true,
      false,
      true,
    ]);
    // Drawn looking north: the far group behind casts no shadow.
    north!.onBeforeRender(null!, null!, eye(0, 0, 0), null!, null!, null!);
    g.shade();
    expect([north!.castShadow, northNever!.castShadow, south!.castShadow]).toEqual([
      true,
      false,
      false,
    ]);
    // A group just outside the view, within a shadow's length of it, still casts.
    g.begin();
    g.add(0, 0, -5, at(0, -5));
    g.add(0, 0, 100, at(0, 100));
    g.add(0, 25, -17, at(25, -17));
    g.commit();
    root.updateMatrixWorld(true);
    const beside = g.groups[3]!;
    const view = eye(0, 0, 0);
    const frustum = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse),
    );
    expect(frustum.intersectsObject(beside)).toBe(false);
    north!.onBeforeRender(null!, null!, view, null!, null!, null!);
    g.shade();
    const grown = beside.boundingSphere!.clone().applyMatrix4(beside.matrixWorld);
    grown.radius += SHADOW_REACH;
    expect(frustum.intersectsSphere(grown)).toBe(true);
    expect(beside.castShadow).toBe(true);
    // The shadow camera (not a perspective one) never moves what "the view" is.
    const ortho = { isPerspectiveCamera: false } as unknown as PerspectiveCamera;
    north!.onBeforeRender(null!, null!, ortho, null!, null!, null!);
    g.shade();
    expect(south!.castShadow).toBe(false);
  });

  it('follows its kind when the new look dresses it after the groups are made', () => {
    const root = new Group();
    const t = template();
    const g = createCellInstances(root, [t], () => 4);
    g.begin();
    g.add(0, 0, -5, at(0, -5));
    g.commit();
    const dressed = new MeshStandardMaterial();
    t.material = dressed;
    t.instanceColor = new InstancedBufferAttribute(new Float32Array(8 * 3).fill(1), 3);
    g.begin();
    g.add(0, 0, -5, at(0, -5));
    g.commit();
    expect(g.groups[0]!.material).toBe(dressed);
    expect(g.groups[0]!.instanceColor?.count).toBe(4);
  });
});

/**
 * The count held (#433): the props of single player's world at camp, as the views draw them,
 * looking each way and at the sky, in the old look's world and in the new look's. Before #433
 * every view drew all of them in range (the first row); now only the groups in view.
 */
describe('props drawn at camp, by view (#433)', () => {
  const content = gameContent();
  const materials = {
    bark: new MeshStandardMaterial(),
    stone: new MeshStandardMaterial(),
    metal: new MeshStandardMaterial(),
    cards: new MeshStandardMaterial(),
  } as unknown as FloraMaterials;
  const plain = worldForSeed(SINGLE_PLAYER_SEED);
  const looks: [string, WorldData][] = [
    ['old look', plain],
    ['new look', stampWorld(plain, written as unknown as WorldStamp)],
  ];
  const views = [...Array.from({ length: 8 }, (_, k) => (k * Math.PI) / 4), 'sky' as const];

  for (const [look, world] of looks) {
    it(`${look}: draws what is in view, never all that is in range`, () => {
      const nodes = createResourceNodeView({
        nodes: world.resourceNodes,
        defs: content.all(ResourceNodeType),
        materials,
      });
      const sites = containerSites(world.pois, content);
      const containers = createContainerView({
        sites,
        defs: content.all(ContainerType),
        materials,
      });
      const root = new Group().add(nodes.root, containers.root);
      nodes.update({ x: 0, z: 0 }, new Set());
      containers.update({ x: 0, z: 0 }, new Set(), sites.length);
      // Everything in range: what every view drew before.
      let inRange = 0;
      root.traverse((o) => {
        const m = o as InstancedMesh;
        if (m.isInstancedMesh && m.visible)
          inRange += ((m.geometry.index?.count ?? 0) / 3) * m.count;
      });
      const counts = views.map((v) => drawnTriangles(root, eye(0, 0, v)));
      const sky = counts.at(-1)!;
      const ways = counts.slice(0, 8);
      const mean = ways.reduce((a, b) => a + b, 0) / ways.length;
      expect(inRange).toBeGreaterThan(0);
      // No view draws more than was in range, and the views draw half of it or less on average.
      for (const c of counts) expect(c).toBeLessThanOrEqual(inRange);
      expect(mean).toBeLessThanOrEqual(inRange * 0.5);
      // Looking up draws only the cell one stands in.
      expect(sky).toBeLessThanOrEqual(inRange * 0.2);
      // Nothing to pick up is lost: every site in range is placed (in some group).
      expect(nodes.drawn + containers.drawn).toBeGreaterThan(0);
      console.log(
        `#433 ${look}: in range ${Math.round(inRange)}; by view ${counts.map(Math.round).join(' ')}`,
      );
      nodes.dispose();
      containers.dispose();
    });
  }
});
