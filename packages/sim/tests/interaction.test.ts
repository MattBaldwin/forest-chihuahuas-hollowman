import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { idleCombat } from '../src/combat/combat';
import { createComponents } from '../src/components';
import { EventBus } from '../src/events';
import { DEFAULT_INTERACTION } from '../src/interaction/config';
import { createInteractions, type InteractionProvider } from '../src/interaction/interaction';

/** A bare runtime over hand-set components, with a stub provider: no sim, no physics. */
function setup() {
  const c = createComponents();
  const events = new EventBus();
  let tick = 0;
  const runtime = createInteractions({
    c,
    events,
    tick: () => tick,
    config: DEFAULT_INTERACTION,
  });
  const done: number[] = [];
  let open = true;
  // A container-like target: nothing in the runtime knows what it is.
  const stub: InteractionProvider = {
    kind: 'RESOURCE_NODE',
    locate: (id) => (id === 7 ? { x: 0, y: 0, z: -1.5, radius: 0.5 } : null),
    begin: () => ({ ok: true, seconds: 0.25 }),
    blocked: () => (open ? null : 'NO_TARGET'),
    complete: (eid) => done.push(eid),
  };
  runtime.register(stub);
  const eid = 1;
  c.Transform.x[eid] = 0;
  c.Transform.z[eid] = 0;
  c.Look.yaw[eid] = 0;
  c.Health.current[eid] = 100;
  c.Combat.state[eid] = idleCombat();
  const step = (n = 1) => {
    for (let i = 0; i < n; i++) runtime.update(++tick);
  };
  const ended = () =>
    events
      .drain()
      .filter(
        (e): e is Extract<SimEvent, { type: 'INTERACTION_ENDED' }> =>
          e.type === 'INTERACTION_ENDED',
      )
      .map((e) => [e.outcome, e.reason]);
  return { c, runtime, stub, eid, step, ended, done, close: () => (open = false) };
}

describe('the generic interaction channel', () => {
  it('completes any provider’s target after its time, through the provider', () => {
    const { runtime, eid, step, ended, done } = setup();
    expect(runtime.begin(eid, { kind: 'RESOURCE_NODE', id: 7 })).toEqual({ ok: true });
    step(4);
    expect(done).toEqual([]);
    step(1);
    expect(done).toEqual([eid]);
    expect(ended()).toEqual([['COMPLETED', undefined]]);
  });

  it('is interrupted by losing health', () => {
    const { c, runtime, eid, step, ended, done } = setup();
    runtime.begin(eid, { kind: 'RESOURCE_NODE', id: 7 });
    step(2);
    c.Health.current[eid] = 95;
    step(1);
    expect(ended()).toEqual([['INTERRUPTED', 'DAMAGED']]);
    step(5);
    expect(done).toEqual([]);
  });

  it('is interrupted when the target goes away or the player is pushed out of reach', () => {
    const { c, runtime, eid, step, ended, close } = setup();
    runtime.begin(eid, { kind: 'RESOURCE_NODE', id: 7 });
    c.Transform.z[eid] = 3;
    step(1);
    expect(ended()).toEqual([['INTERRUPTED', 'OUT_OF_RANGE']]);
    c.Transform.z[eid] = 0;
    runtime.begin(eid, { kind: 'RESOURCE_NODE', id: 7 });
    close();
    step(1);
    expect(ended()).toEqual([['INTERRUPTED', 'NO_TARGET']]);
  });

  it('refuses kinds without a provider, a second provider for a kind, and busy players', () => {
    const { runtime, stub, eid } = setup();
    expect(runtime.begin(eid, { kind: 'WORLD_ITEM', id: 7 })).toEqual({
      ok: false,
      reason: 'NO_TARGET',
    });
    expect(() => runtime.register(stub)).toThrow();
    runtime.begin(eid, { kind: 'RESOURCE_NODE', id: 7 });
    expect(runtime.begin(eid, { kind: 'RESOURCE_NODE', id: 7 })).toEqual({
      ok: false,
      reason: 'BUSY',
    });
    runtime.forget(eid);
    expect(runtime.channelOf(eid)).toBeUndefined();
  });
});
