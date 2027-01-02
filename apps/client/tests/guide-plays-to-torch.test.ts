import {
  GuideStepType,
  RecipeType,
  ResourceNodeType,
  loadGameContent,
  worldContent,
  type GuideStepDef,
} from '@fch/content';
import { createSim, initSim } from '@fch/sim';
import { generateWorld } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  NO_PROGRESS,
  currentStep,
  withEvents,
  withPack,
  withPhase,
  withPosition,
  withRecipeCounts,
  type GuideProgress,
} from '../src/ui/guide/guide-model';

/**
 * #397, the owner on playable 6: "I couldn't find fiber." A fresh start played by the guide
 * alone ends with a torch: a player who does only what the line says, at the thing its marker
 * points at (the nearest one with something left), and nothing else. The real world, content and
 * sim; the player is moved to each thing rather than walked there.
 */
const content = loadGameContent();
const HZ = 20;

const steps = (): GuideStepDef[] =>
  withRecipeCounts(
    [...content.all(GuideStepType)].sort((a, b) => a.order - b.order),
    (recipe, item) =>
      content.get(RecipeType, recipe as never)?.inputs.find((i) => i.item === item)?.count ?? 0,
  );

/** The recipe the guide leads to: the one its material steps name. */
const ledTo = (all: readonly GuideStepDef[]): string => {
  const ids = new Set(
    all.flatMap((s) => (s.done?.kind === 'HAS' && s.done.recipe ? [String(s.done.recipe)] : [])),
  );
  expect(ids.size).toBe(1);
  return [...ids][0]!;
};

function play(seed: string) {
  const world = generateWorld({ seed, ...worldContent(content), vegetation: false });
  const sim = createSim({ seed, mode: 'SINGLE_PLAYER', world, craftingOn: true });
  const me = sim.addPlayer('p', { displayName: 'Ana' });
  const all = steps();
  const recipe = ledTo(all);
  const output = String(content.get(RecipeType, recipe as never)!.outputs[0]!.item);
  let p: GuideProgress = { ...NO_PROGRESS, containers: sim.containersOn ? null : 0 };
  const ticks = (n: number) => {
    for (let i = 0; i < n; i++) sim.tickOnce();
  };
  const read = () => {
    p = withEvents(p, sim.events.drain(), me);
    const clock = sim.phaseClock;
    p = withPhase(p, clock.phase, clock.day);
    p = withPack(p, sim.getInventory('p')!.slots, Boolean(sim.getEquipment('p')?.MAIN_HAND));
    const m = sim.getPlayerMotion('p')!;
    p = withPosition(p, { x: m.x, z: m.z });
  };
  const moveTo = (x: number, y: number, z: number) => {
    const m = sim.getPlayerMotion('p')!;
    // Looking down −Z (yaw 0) at the thing just in front.
    sim.setPlayerMotion('p', { ...m, x, y: y + 0.05, z: z + 1.1, yaw: 0, vx: 0, vy: 0, vz: 0 });
    ticks(10);
  };
  const shown: string[] = [];
  read();
  for (let turn = 0; turn < 60; turn++) {
    const has = p.has?.[output] ?? 0;
    if (has > 0) return { made: true, shown, turns: turn };
    const step = currentStep(all, p);
    if (!step) break;
    shown.push(String(step.id));
    const done = step.done;
    const m = sim.getPlayerMotion('p')!;
    if (done?.kind === 'WALKED') {
      sim.setPlayerMotion('p', { ...m, x: m.x + done.meters + 1, vx: 0, vy: 0, vz: 0 });
      ticks(5);
    } else if (step.point?.kind === 'NODE') {
      const item = String(step.point.item);
      const sites = world.resourceNodes.filter((s) => {
        const def = content.get(ResourceNodeType, s.node as never)!;
        const left = sim.getResourceNode(s.id)?.remaining ?? 0;
        return left > 0 && !def.tool?.required && def.yields.some((y) => y.item === item);
      });
      expect(sites.length, `${seed}: something yields ${item}`).toBeGreaterThan(0);
      const site = sites.sort(
        (a, b) => Math.hypot(a.x - m.x, a.z - m.z) - Math.hypot(b.x - m.x, b.z - m.z),
      )[0]!;
      moveTo(site.x, site.y, site.z);
      const r = sim.handleIntent('p', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'RESOURCE_NODE', id: site.id },
      });
      expect(r, `${seed}: gather ${site.node}`).toEqual({ ok: true });
      for (let t = 0; t < HZ * 20 && sim.getInteraction('p'); t++) sim.tickOnce();
    } else if (done?.kind === 'HOLDING') {
      // "Pack, tap the stick, Equip": the material the step before it gathered.
      const before = all[all.indexOf(step) - 1]!.done;
      const item = before?.kind === 'HAS' ? String(before.item) : '';
      const stack = sim.getInventory('p')!.slots.find((s) => s?.itemId === item);
      expect(stack, `${seed}: a stick to take up`).toBeTruthy();
      sim.handleIntent('p', {
        type: 'EQUIP',
        itemInstanceId: stack!.instanceId,
        slot: 'MAIN_HAND',
      });
      ticks(2);
    } else if (done?.kind === 'DEED' && done.deed === 'CRAFTED') {
      expect(
        sim.handleIntent('p', { type: 'CRAFT', recipeId: recipe, count: 1 }),
        `${seed}: craft`,
      ).toEqual({
        ok: true,
      });
      for (let t = 0; t < HZ * 20 && sim.getInteraction('p'); t++) sim.tickOnce();
      ticks(2);
    } else {
      break;
    }
    read();
  }
  return { made: (p.has?.[output] ?? 0) > 0, shown, turns: -1 };
}

describe('a fresh start played by the guide alone ends with a torch (#397)', () => {
  beforeAll(async () => {
    await initSim();
  });
  for (const seed of ['guide-a', 'guide-b', 'guide-c']) {
    it(seed, () => {
      const { made, shown } = play(seed);
      expect(made, shown.join(' → ')).toBe(true);
      // Its own fiber line came before the torch was made.
      expect(shown).toContain('guide-step.gather-fiber');
      expect(shown.indexOf('guide-step.equip')).toBeLessThan(
        shown.indexOf('guide-step.gather-fiber'),
      );
    });
  }
});
