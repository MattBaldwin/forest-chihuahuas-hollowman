import { LightType, type LightDef } from '@fch/content';
import { INPUT_BUTTON, type Intent, type SimEvent } from '@fch/protocol';
import { addComponent, addEntity, createWorld } from 'bitecs';
import { describe, expect, it } from 'vitest';
import { createComponents } from '../src/components';
import { EventBus } from '../src/events';
import { DEFAULT_LIGHT } from '../src/light/config';
import { attachLight, drainLight, lightFrom, switchLight } from '../src/light/lights';
import { createSim, type SimOptions } from '../src/sim';
import { lightSystem } from '../src/systems/light';
import type { SimContext } from '../src/systems/types';
import { createRng } from '@fch/shared';

const ofType = <K extends SimEvent['type']>(events: readonly SimEvent[], type: K) =>
  events.filter((e): e is Extract<SimEvent, { type: K }> => e.type === type);

const DARK = { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 };
const { FLASHLIGHT, ATTACK_LIGHT } = INPUT_BUTTON;

/** A sim with player `p`, settled on the ground; `step` feeds one input and ticks. */
function setup(options: Partial<SimOptions> = {}) {
  const sim = createSim({ seed: 'light', mode: 'MULTIPLAYER', ...options });
  const eid = sim.addPlayer('p', { displayName: 'P' });
  let seq = 0;
  const step = (buttons = 0, yaw = 0, pitch = 0) => {
    sim.applyInput('p', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw,
      pitch,
      buttons,
    });
    sim.tickOnce();
  };
  for (let i = 0; i < 10; i++) step();
  sim.events.drain();
  const act = (intent: Intent) => sim.handleIntent('p', intent);
  return { sim, eid, step, act };
}

const dark = () => setup({ config: { light: { ambient: DARK } } });

describe('light sources', () => {
  it('starts it off in full daylight, and it switches on by hand (#397 blind review)', () => {
    const { sim, eid, act } = setup();
    expect(sim.getLight(eid)).toMatchObject({ sourceId: 'light.flashlight', on: false });
    expect(sim.getLight(eid)!.charge).toBe(100);
    expect(sim.snapshot().entities[eid]!.player!.light!.on).toBe(false);
    expect(act({ type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    expect(sim.getLight(eid)!.on).toBe(true);
    // A light with no such rule (a torch) is lit by day as ever.
    sim.attachLight(eid, 'light.torch');
    expect(sim.getLight(eid)).toMatchObject({ sourceId: 'light.torch', on: true });
  });

  it('gives every player a flashlight from content: on, full, a 38° beam (#375: on from the start, out of daylight)', () => {
    const { sim, eid } = dark();
    const light = sim.getLight(eid)!;
    expect(light).toMatchObject({
      sourceId: 'light.flashlight',
      on: true,
      radius: 18,
      intensity: 1,
      toggleable: true,
      chargeMax: 100,
      drainPerSecond: 0.09,
    });
    // On since it joined, half a second ago.
    expect(light.charge).toBeCloseTo(100 - 0.09 * 0.5, 9);
    expect(light.cone).toBeCloseTo((38 * Math.PI) / 180);
    expect(sim.snapshot().entities[eid]!.player!.light).toEqual({
      sourceId: 'light.flashlight',
      on: true,
      radius: 18,
      intensity: 1,
      cone: light.cone,
    });
    expect(sim.lightSync('p')).toMatchObject({
      type: 'LIGHT_CHANGED',
      audience: 'p',
      reason: 'SYNC',
      on: true,
      chargeMax: 100,
    });
    expect(sim.lightSync('nobody')).toBeUndefined();
  });

  it('switches the flashlight with the TOGGLE_FLASHLIGHT intent', () => {
    const { sim, eid, act, step } = dark();
    expect(act({ type: 'TOGGLE_FLASHLIGHT' })).toEqual({ ok: true });
    expect(sim.getLight(eid)!.on).toBe(false);
    expect(sim.snapshot().entities[eid]!.player!.light!.on).toBe(false);
    expect(ofType(sim.events.drain(), 'LIGHT_CHANGED')).toEqual([
      expect.objectContaining({ entityId: eid, audience: 'p', reason: 'TOGGLED', on: false }),
    ]);
    // Asking for the state it is already in succeeds and changes nothing.
    expect(act({ type: 'TOGGLE_FLASHLIGHT', on: false })).toEqual({ ok: true });
    expect(sim.events.drain()).toEqual([]);
    // A switch right after another is refused (0.3 s cooldown), then allowed.
    expect(act({ type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({
      ok: false,
      reason: 'TOO_SOON',
    });
    for (let i = 0; i < 6; i++) step();
    expect(act({ type: 'TOGGLE_FLASHLIGHT', on: true })).toEqual({ ok: true });
    expect(sim.getLight(eid)!.on).toBe(true);
    // Untrusted payloads are checked.
    const bad = { type: 'TOGGLE_FLASHLIGHT', on: 'yes' } as unknown as Intent;
    expect(act(bad)).toEqual({ ok: false, reason: 'INVALID_INTENT' });
  });

  it('refuses to switch a light that is not switchable, or that the player lacks', () => {
    const { sim, eid, act } = setup();
    sim.attachLight(eid, 'light.torch');
    expect(sim.getLight(eid)).toMatchObject({ sourceId: 'light.torch', on: true });
    expect(act({ type: 'TOGGLE_FLASHLIGHT' })).toEqual({ ok: false, reason: 'NOT_TOGGLEABLE' });
    expect(() => sim.attachLight(eid, 'light.nope')).toThrow(/Unknown light/);
    const none = setup({ config: { light: { playerLight: 'light.not-in-content' } } });
    expect(none.sim.getLight(none.eid)).toBeUndefined();
    expect(none.sim.snapshot().entities[none.eid]!.player!.light).toBeUndefined();
    expect(none.act({ type: 'TOGGLE_FLASHLIGHT' })).toEqual({ ok: false, reason: 'NO_LIGHT' });
  });

  it('toggles once per press of the FLASHLIGHT button, however long it is held', () => {
    const { sim, eid, step } = dark();
    step(FLASHLIGHT);
    step(FLASHLIGHT);
    step(FLASHLIGHT);
    expect(sim.getLight(eid)!.on).toBe(false);
    for (let i = 0; i < 6; i++) step();
    expect(sim.getLight(eid)!.on).toBe(false);
    step(FLASHLIGHT);
    expect(sim.getLight(eid)!.on).toBe(true);
    expect(ofType(sim.events.drain(), 'LIGHT_CHANGED').map((e) => e.on)).toEqual([false, true]);
  });

  it('drains the battery only while on', () => {
    const { sim, eid, act, step } = setup();
    act({ type: 'TOGGLE_FLASHLIGHT', on: false });
    const off = sim.getLight(eid)!.charge;
    for (let i = 0; i < 20; i++) step();
    expect(sim.getLight(eid)!.charge).toBe(off);
    act({ type: 'TOGGLE_FLASHLIGHT', on: true });
    for (let i = 0; i < 20; i++) step(); // one second
    expect(sim.getLight(eid)!.charge).toBeCloseTo(off - 0.09, 9);
  });

  it('refills from a battery, announcing the new charge', () => {
    const { sim, eid, act, step } = setup();
    act({ type: 'TOGGLE_FLASHLIGHT', on: true });
    for (let i = 0; i < 40; i++) step();
    sim.giveItem('p', 'item.flashlight-battery', 1);
    sim.events.drain();
    const battery = sim
      .getInventory('p')!
      .slots.find((s) => s?.itemId === 'item.flashlight-battery');
    expect(act({ type: 'USE_ITEM', itemInstanceId: battery!.instanceId })).toEqual({ ok: true });
    expect(sim.getLight(eid)!.charge).toBe(100); // clamped to the battery's capacity
    expect(ofType(sim.events.drain(), 'LIGHT_CHANGED')).toEqual([
      expect.objectContaining({ reason: 'REFILLED', charge: 100, on: true, audience: 'p' }),
    ]);
  });
});

describe('running out', () => {
  const TINY: LightDef = {
    id: LightType.schema.shape.id.parse('light.test'),
    name: 'Test',
    radius: 5,
    intensity: 1,
    coneDegrees: 30,
    height: 1,
    toggleable: true,
    startsOn: true,
    fuel: { capacity: 0.1, drainPerSecond: 1 },
  };

  it('switches an empty light off, says so once, and will not switch it back on', () => {
    const c = createComponents();
    const world = createWorld({ c });
    const eid = addEntity(world);
    attachLight(world, c, eid, TINY);
    const events = new EventBus();
    const run = lightSystem.setup({ rng: createRng('l'), world, physics: undefined as never });
    let tick = 0;
    const ctx = () => ({ world, c, events, dt: 0.05, tick: ++tick }) as unknown as SimContext;
    run(ctx());
    expect(c.LightSource.on[eid]).toBe(true);
    expect(c.LightSource.fuel[eid]).toBeCloseTo(0.05);
    run(ctx());
    run(ctx());
    expect(c.LightSource.on[eid]).toBe(false);
    expect(c.LightSource.fuel[eid]).toBe(0);
    expect(ofType(events.drain(), 'LIGHT_CHANGED')).toEqual([
      expect.objectContaining({ entityId: eid, reason: 'EMPTY', on: false, charge: 0, tick: 2 }),
    ]);
    expect(switchLight(c, eid, true, 3)).toEqual({ ok: false, reason: 'NO_CHARGE' });
    expect(switchLight(c, eid, undefined, 3)).toEqual({ ok: false, reason: 'NO_CHARGE' });
    expect(drainLight(c, eid, 1)).toBe(false);
    // Refilled, it stays off until switched on.
    c.LightSource.fuel[eid] = 0.1;
    expect(switchLight(c, eid, undefined, 4)).toEqual({ ok: true, changed: true });
    expect(c.LightSource.on[eid]).toBe(true);
  });

  it('never drains a light without fuel', () => {
    const c = createComponents();
    const world = createWorld({ c });
    const eid = addEntity(world);
    addComponent(world, eid, c.Transform);
    attachLight(world, c, eid, { ...TINY, fuel: undefined });
    expect(drainLight(c, eid, 1e6)).toBe(false);
    expect(c.LightSource.on[eid]).toBe(true);
    expect(c.LightSource.fuel[eid]).toBe(Infinity);
  });
});

describe('light queries', () => {
  it('is full daylight by day, whatever the lights', () => {
    const { sim, eid } = setup();
    expect(sim.phase).toBe('DAY');
    expect(sim.lightLevelAt({ x: 100, y: 0, z: 100 })).toBe(1);
    expect(sim.isInLight(eid)).toBe(true);
    expect(DEFAULT_LIGHT.ambient.NIGHT).toBe(0);
  });

  it('lights the beam ahead, fading with distance, and nothing outside the cone', () => {
    const { sim, eid, act } = dark();
    act({ type: 'TOGGLE_FLASHLIGHT', on: true });
    const p = sim.getPlayerMotion('p')!;
    const y = p.y + 1.3; // the beam's height
    // Yaw 0 looks along −z.
    const ahead = (d: number) => sim.lightLevelAt({ x: p.x, y, z: p.z - d });
    expect(ahead(9)).toBeCloseTo((1 - 81 / 324) ** 2, 9);
    expect(ahead(3)).toBeGreaterThan(ahead(9));
    expect(ahead(18.5)).toBe(0); // past the radius
    expect(sim.lightLevelAt({ x: p.x, y, z: p.z + 5 })).toBe(0); // behind
    const off = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return sim.lightLevelAt({ x: p.x - Math.sin(a) * 5, y, z: p.z - Math.cos(a) * 5 });
    };
    expect(off(10)).toBeCloseTo(ahead(5), 9); // inside the beam's full core
    expect(off(16.5)).toBeGreaterThan(0); // the soft edge
    expect(off(16.5)).toBeLessThan(ahead(5));
    expect(off(17)).toBeGreaterThan(0); // inside the upright phone's 38° beam (#44)
    expect(off(20)).toBe(0); // outside the widest beam the client draws
    expect(sim.getLight(eid)!.on).toBe(true);
  });

  it('follows the body round to where a standing player looks', () => {
    const { sim, act, step } = dark();
    act({ type: 'TOGGLE_FLASHLIGHT', on: true });
    for (let i = 0; i < 20; i++) step(0, Math.PI / 2); // look along −x
    const p = sim.getPlayerMotion('p')!;
    const y = p.y + 1.3;
    expect(sim.lightLevelAt({ x: p.x - 5, y, z: p.z })).toBeGreaterThan(0.3);
    expect(sim.lightLevelAt({ x: p.x, y, z: p.z - 5 })).toBe(0);
    step(0, Math.PI / 2, -0.6); // and down at the ground
    expect(sim.lightLevelAt({ x: p.x - 5, y, z: p.z })).toBe(0);
  });

  it('does not count a player’s own beam, but does count someone else’s and nearby fires', () => {
    const { sim, eid, act } = dark();
    act({ type: 'TOGGLE_FLASHLIGHT', on: true });
    expect(sim.isInLight(eid)).toBe(false);
    // Another player stands right behind P, so P stands in their beam (both look along −z).
    const q = sim.addPlayer('q', { displayName: 'Q' });
    const p = sim.getPlayerMotion('p')!;
    sim.setPlayerMotion('q', { ...sim.getPlayerMotion('q')!, x: p.x, y: p.y, z: p.z + 3 });
    expect(sim.isInLight(q)).toBe(false);
    // Q's flashlight is on from the start: P stands in its beam until Q switches it off.
    expect(sim.isInLight(eid)).toBe(true);
    expect(sim.handleIntent('q', { type: 'TOGGLE_FLASHLIGHT' })).toEqual({ ok: true });
    expect(sim.isInLight(eid)).toBe(false);
    for (let i = 0; i < 6; i++) sim.tickOnce();
    expect(sim.handleIntent('q', { type: 'TOGGLE_FLASHLIGHT' })).toEqual({ ok: true });
    expect(sim.isInLight(eid)).toBe(true);
    // A torch lights its own holder.
    sim.attachLight(q, 'light.torch');
    expect(sim.isInLight(q)).toBe(true);
    // A campfire lights everyone near it.
    sim.attachLight(eid, 'light.campfire');
    sim.setPlayerMotion('q', { ...sim.getPlayerMotion('q')!, x: p.x + 30 });
    sim.attachLight(q, 'light.flashlight');
    expect(sim.isInLight(q)).toBe(false);
    sim.setPlayerMotion('q', { ...sim.getPlayerMotion('q')!, x: p.x + 5 });
    expect(sim.isInLight(q)).toBe(true);
  });

  it('gives a beam no light at its own source', () => {
    const c = createComponents();
    const world = createWorld({ c });
    const eid = addEntity(world);
    addComponent(world, eid, c.Transform);
    c.Transform.x[eid] = 0;
    c.Transform.y[eid] = 0;
    c.Transform.z[eid] = 0;
    c.Transform.yaw[eid] = 0;
    attachLight(world, c, eid, {
      id: LightType.schema.shape.id.parse('light.test'),
      name: 'Test',
      radius: 5,
      intensity: 1,
      coneDegrees: 30,
      height: 1,
      toggleable: true,
      startsOn: true,
    });
    expect(lightFrom(c, eid, 0, 1, 0, 0)).toBe(0);
    expect(lightFrom(c, eid, 0, 1, -1, 0)).toBeCloseTo((1 - 1 / 25) ** 2);
    // Without Look, the beam points level along the entity's facing.
    c.Transform.yaw[eid] = Math.PI;
    expect(lightFrom(c, eid, 0, 1, -1, 0)).toBe(0);
    expect(lightFrom(c, eid, 0, 1, 1, 0)).toBeGreaterThan(0);
  });
});

describe('the night XP bonus reads the light model', () => {
  it('pays ×1.5 for a night kill in the dark, and ×1 by the fire', () => {
    const sim = createSim({ seed: 'light-xp', mode: 'MULTIPLAYER', sessionLength: 'SHORT' });
    const eid = sim.addPlayer('p', { displayName: 'P' });
    let seq = 0;
    const step = (buttons = 0) => {
      sim.applyInput('p', {
        seq: ++seq,
        tick: sim.tick + 1,
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons,
      });
      sim.tickOnce();
    };
    while (sim.phase !== 'NIGHT') step();
    sim.events.drain();
    const at = sim.getPlayerMotion('p')!;
    const kill = () => {
      sim.spawnCombatant({
        faction: 'HOLLOW',
        position: { x: at.x, y: 0, z: at.z - 1.2 },
        yaw: Math.PI,
        healthMax: 2,
        xpTier: 1,
      });
      step(ATTACK_LIGHT);
      for (let t = 0; t < 10; t++) step();
      return ofType(sim.events.drain(), 'XP_CHANGED').map((e) => e.multiplier);
    };
    expect(sim.isInLight(eid)).toBe(false);
    expect(kill()).toEqual([1.5]);
    sim.attachLight(eid, 'light.campfire'); // standing at the fire
    expect(sim.isInLight(eid)).toBe(true);
    expect(kill()).toEqual([1]);
  });
});
