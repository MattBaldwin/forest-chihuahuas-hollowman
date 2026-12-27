import { CONTAINER_FORMS, ContainerType } from '@fch/content';
import { containerSites, type ContainerSite } from '@fch/sim/loot-sites';
import type { SimEvent } from '@fch/protocol';
import { Color, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { MeshBuilder } from '../src/scenes/flora/mesh-builder';
import {
  buildContainerGeometry,
  containerSurface,
  roundedBox,
} from '../src/scenes/gathering/container-geometry';
import { createContainerView } from '../src/scenes/gathering/container-view';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';
import type { FloraMaterials } from '../src/scenes/flora/materials';
import { publishEvents, publishGameState, resetGameState } from '../src/state/game-store';
import { foundText, interactionStore, resetInteractionState } from '../src/state/interaction-store';

const content = gameContent();
const ME = 7;

/** Signed volume of the solid group: positive when its faces point outwards. */
function volume(g: BufferGeometry): number {
  const pos = g.getAttribute('position');
  const index = g.index!;
  const solid = g.groups[0]!;
  let v = 0;
  const p = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = solid.start; i < solid.start + solid.count; i += 3) {
    for (let k = 0; k < 3; k++) p[k]!.fromBufferAttribute(pos, index.getX(i + k));
    v += p[0]!.dot(new Vector3().crossVectors(p[1]!, p[2]!)) / 6;
  }
  return v;
}

describe('container models', () => {
  it('builds rounded boxes that are closed and face outwards', () => {
    for (const rotation of [undefined, new Vector3(0.4, -1.1, 0.2)]) {
      const b = new MeshBuilder();
      roundedBox(b, {
        centre: new Vector3(0.3, 0.5, -0.2),
        size: new Vector3(0.6, 0.4, 0.5),
        radius: 0.05,
        ...(rotation ? { rotation } : {}),
        paint: () => new Color('#808080'),
        uvScale: 1,
      });
      const g = b.build();
      // A 0.6 × 0.4 × 0.5 box less what rounding its edges takes away.
      expect(volume(g)).toBeGreaterThan(0.11);
      expect(volume(g)).toBeLessThan(0.12);
      g.dispose();
    }
  });

  it('builds every form, closed and searched, small, on the ground and the right way out', () => {
    for (const form of CONTAINER_FORMS) {
      expect(['WOOD', 'PAINTED', 'CANVAS']).toContain(containerSurface(form));
      for (const searched of [false, true]) {
        const g = buildContainerGeometry(form, searched);
        const tris = (g.index?.count ?? 0) / 3;
        expect(tris, form).toBeGreaterThan(100);
        expect(tris, form).toBeLessThan(6000);
        const box = g.boundingBox!;
        expect(box.min.y, form).toBeGreaterThan(-0.02);
        expect(box.max.y, form).toBeLessThan(0.85); // an open cooler lid stands up
        expect(Math.max(box.max.x - box.min.x, box.max.z - box.min.z), form).toBeLessThan(1.3);
        expect(volume(g), `${form} ${searched}`).toBeGreaterThan(0);
        g.dispose();
      }
    }
  });

  it('builds the same model every time (seeded)', () => {
    const a = buildContainerGeometry('CRATE', false).getAttribute('color').array;
    const b = buildContainerGeometry('CRATE', false).getAttribute('color').array;
    expect(Array.from(b)).toEqual(Array.from(a));
  });
});

describe('searching containers', () => {
  const site = (id: number, x: number, z: number): ContainerSite => ({
    id,
    container: 'container.supply-crate',
    poi: 1,
    part: id,
    x,
    y: 0,
    z,
    yaw: 0,
    ring: 1,
    rolls: 1,
  });
  const look = (patch = {}) => ({
    x: 0,
    z: 0,
    yaw: 0,
    depleted: new Set<number>(),
    mainHand: undefined,
    items: [],
    item: () => undefined,
    ...patch,
  });

  afterEach(() => {
    resetGameState();
    resetInteractionState();
  });

  it('offers a container in view to search, and never one already searched', () => {
    const targets = new InteractionTargets({
      nodes: [],
      content,
      nodeDefs: [],
      containers: [site(0, 0, -1.2), site(1, 5, 5)],
      containerDefs: content.all(ContainerType),
    });
    expect(targets.pick(look({ containerCount: 2 }))).toEqual({
      target: { kind: 'CONTAINER', id: 0 },
      verb: 'Search',
      name: 'Supply crate',
    });
    // Its bounds keep the prompt above it, never over it (#296).
    // Without a drawn outline (no view here), the cylinder.
    expect(targets.bounds()).toMatchObject({ x: 0, y: 0, z: -1.2, radius: 0.35, height: 0.6 });
    expect(targets.pick(look({ containerCount: 2, searched: new Set([0]) }))).toBeNull();
    // A game without containers (the default until the authority says how many, #37).
    expect(targets.pick(look())).toBeNull();
    expect(targets.pick(look({ containerCount: 0 }))).toBeNull();
  });

  it("draws only the game's containers: none until the authority says how many (#37)", () => {
    const materials = {
      bark: new MeshStandardMaterial(),
      stone: new MeshStandardMaterial(),
    } as unknown as FloraMaterials;
    const view = createContainerView({
      sites: [site(0, 0, -1.2), site(1, 2, 2), site(2, -2, 2)],
      defs: content.all(ContainerType),
      materials,
    });
    const at = { x: 0, z: 0 };
    view.update(at, new Set(), 0);
    expect(view.drawn).toBe(0);
    view.update(at, new Set(), 2);
    expect(view.drawn).toBe(2);
    view.update(at, new Set(), 3);
    expect(view.drawn).toBe(3);
    view.dispose();
  });

  it('derives the same containers the sim does from the world', () => {
    const parts = content.all(ContainerType).flatMap((d) => d.parts);
    const sites = containerSites(
      [
        {
          id: 3,
          poi: 'poi.hollowed-campsite',
          ring: 2,
          x: 0,
          y: 0,
          z: 0,
          yaw: 0,
          radius: 5,
          variant: '',
          parts: parts.map((part, i) => ({
            part,
            slot: 'LOOT',
            x: i,
            y: 0,
            z: 0,
            yaw: 0,
            loot: 0,
          })),
          hooks: [],
        },
      ],
      content,
    );
    expect(sites).toHaveLength(parts.length);
  });

  it('tracks searched containers and says what a search found', () => {
    publishGameState({ localEntityId: ME });
    const ev = (e: Record<string, unknown>) => ({ tick: 1, ...e }) as unknown as SimEvent;
    publishEvents([ev({ type: 'CONTAINERS_CHANGED', searched: [2, 5] })]);
    publishEvents([ev({ type: 'CONTAINERS_CHANGED', searched: [7] })]);
    expect([...interactionStore.getState().searched].sort()).toEqual([2, 5, 7]);
    expect(interactionStore.getState().containerCount).toBe(0); // no full sync yet
    publishEvents([ev({ type: 'CONTAINERS_CHANGED', searched: [1], full: true, count: 12 })]);
    expect([...interactionStore.getState().searched]).toEqual([1]);
    expect(interactionStore.getState().containerCount).toBe(12);
    // A game with containers off says so in its sync.
    publishEvents([ev({ type: 'CONTAINERS_CHANGED', searched: [], full: true, count: 0 })]);
    expect(interactionStore.getState().containerCount).toBe(0);
    publishEvents([ev({ type: 'CONTAINERS_CHANGED', searched: [1], full: true, count: 12 })]);

    expect(
      foundText([
        { itemId: 'item.marshmallow', count: 3 },
        { itemId: 'item.hiking-boots', count: 1 },
      ]),
    ).toBe('3 Marshmallow, Hiking Boots');
    publishEvents([
      ev({
        type: 'CONTAINER_SEARCHED',
        entityId: ME,
        containerId: 1,
        items: [{ itemId: 'item.cloth', count: 2 }],
      }),
    ]);
    expect(interactionStore.getState().notice).toMatchObject({
      text: 'Found 2 Cloth',
      tone: 'GAIN',
    });
    publishEvents([ev({ type: 'CONTAINER_SEARCHED', entityId: ME, containerId: 2, items: [] })]);
    expect(interactionStore.getState().notice).toMatchObject({ text: 'Empty' });
  });
});
