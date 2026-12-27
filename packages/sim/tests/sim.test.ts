import {
  DEFAULT_APPEARANCE,
  MAX_HEIGHT_M,
  MAX_PLAYERS,
  SERVER_TICK_HZ,
  buttonsOf,
  emptyInput,
  type InputCommand,
} from '@fch/protocol';
import { addComponent, addEntity, query } from 'bitecs';
import { describe, expect, it } from 'vitest';
import { MAX_QUEUED_INPUTS, MAX_TICKS_PER_STEP, createSim } from '../src/sim';
import { MAX_INPUT_BACKLOG } from '../src/systems/input';
import { defineSystem, sortSystems, type SystemDef } from '../src/systems/types';

const DT = 1 / SERVER_TICK_HZ;
const cmd = (seq: number, patch: Partial<InputCommand> = {}): InputCommand => ({
  ...emptyInput(seq, seq),
  ...patch,
});

describe('fixed timestep', () => {
  it('runs one tick per 1/20 s and exposes the interpolation alpha', () => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER' });
    expect(sim.step(DT * 0.5)).toBe(0);
    expect(sim.alpha).toBeCloseTo(0.5);
    expect(sim.step(DT * 0.75)).toBe(1);
    expect(sim.tick).toBe(1);
    expect(sim.alpha).toBeCloseTo(0.25);
    expect(sim.timeMs).toBe(50);
    expect(sim.step(DT * 3)).toBe(3);
    expect(sim.tick).toBe(4);
  });

  it('caps ticks per step after a stall and drops the backlog', () => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER' });
    expect(sim.step(10)).toBe(MAX_TICKS_PER_STEP);
    expect(sim.alpha).toBeLessThan(1);
    expect(() => sim.step(-1)).toThrow(RangeError);
    expect(() => sim.step(Number.NaN)).toThrow(RangeError);
  });
});

describe('systems', () => {
  it('run in declared stage/order/name order', () => {
    const calls: string[] = [];
    const sys = (name: string, stage: SystemDef['stage'], order: number) =>
      defineSystem({ name, stage, order, setup: () => () => void calls.push(name) });
    const sim = createSim({
      seed: 's',
      mode: 'MULTIPLAYER',
      systems: [
        sys('late', 'LATE', 0),
        sys('b', 'GAMEPLAY', 1),
        sys('a', 'GAMEPLAY', 1),
        sys('first', 'INPUT', 5),
        sys('physics', 'PHYSICS', -10),
      ],
    });
    expect(sim.systemNames).toEqual(['first', 'physics', 'a', 'b', 'late']);
    sim.tickOnce();
    expect(calls).toEqual(['first', 'physics', 'a', 'b', 'late']);
  });

  it('rejects duplicate system names', () => {
    const s = defineSystem({ name: 'x', stage: 'LATE', order: 0, setup: () => () => {} });
    expect(() => sortSystems([s, s])).toThrow(/Duplicate/);
  });

  it('registers the input system by default', () => {
    expect(createSim({ seed: 1, mode: 'MULTIPLAYER' }).systemNames).toContain('input');
  });
});

describe('players', () => {
  it('adds and removes players, emitting events and updating the snapshot', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const eid = sim.addPlayer('p1', { displayName: 'Ana' });
    expect(sim.hasPlayer('p1')).toBe(true);
    expect(sim.playerEntity('p1')).toBe(eid);
    const snap = sim.snapshot();
    expect(snap.entities[eid]).toMatchObject({
      kind: 'PLAYER',
      player: { playerId: 'p1', displayName: 'Ana', connected: true },
    });
    expect(sim.events.drain()).toEqual([
      { type: 'PLAYER_JOINED', tick: 0, playerId: 'p1', entityId: eid },
    ]);
    expect(() => sim.addPlayer('p1', { displayName: 'Again' })).toThrow();
    sim.removePlayer('p1');
    sim.removePlayer('p1');
    expect(sim.hasPlayer('p1')).toBe(false);
    expect(sim.snapshot().entities).toEqual({});
    expect(sim.events.drain()).toEqual([
      { type: 'PLAYER_LEFT', tick: 0, playerId: 'p1', entityId: eid },
    ]);
  });

  it('enforces MAX_PLAYERS', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    for (let i = 0; i < MAX_PLAYERS; i++) sim.addPlayer(`p${i}`, { displayName: `P${i}` });
    expect(() => sim.addPlayer('extra', { displayName: 'X' })).toThrow(/full/);
  });

  it('spawns players at distinct positions', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const a = sim.addPlayer('a', { displayName: 'A' });
    const b = sim.addPlayer('b', { displayName: 'B' });
    const snap = sim.snapshot();
    expect(snap.entities[a]?.transform).not.toEqual(snap.entities[b]?.transform);
  });
});

describe('inputs', () => {
  it('applies one command per tick in seq order and records the last seq', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const eid = sim.addPlayer('p', { displayName: 'P' });
    sim.applyInput('p', cmd(3, { pitch: 0.3 }));
    sim.applyInput('p', cmd(1, { pitch: 0.1 }));
    sim.applyInput('p', cmd(2, { pitch: 0.2 }));
    sim.applyInput('p', cmd(2, { pitch: 99 })); // duplicate seq ignored
    expect(sim.lastProcessedInput('p')).toBe(0);
    sim.tickOnce();
    expect(sim.lastProcessedInput('p')).toBe(1);
    expect(sim.snapshot().entities[eid]?.player?.pitch).toBe(0.1);
    sim.tickOnce();
    sim.tickOnce();
    expect(sim.lastProcessedInput('p')).toBe(3);
    expect(sim.snapshot().entities[eid]?.player?.pitch).toBe(0.3);
    // No new input: the last command stays current.
    sim.tickOnce();
    expect(sim.lastProcessedInput('p')).toBe(3);
    // Stale commands are ignored.
    sim.applyInput('p', cmd(2));
    sim.tickOnce();
    expect(sim.lastProcessedInput('p')).toBe(3);
  });

  it('ignores input for unknown players and bounds the queue', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    sim.applyInput('ghost', cmd(1));
    sim.addPlayer('p', { displayName: 'P' });
    const sent = MAX_QUEUED_INPUTS + 10;
    for (let i = 1; i <= sent; i++) sim.applyInput('p', cmd(i));
    sim.tickOnce();
    // The queue keeps the newest MAX_QUEUED_INPUTS; the backlog bound then skips to the newest few.
    expect(sim.lastProcessedInput('p')).toBe(sent - MAX_INPUT_BACKLOG + 1);
    expect(sim.lastProcessedInput('ghost')).toBe(0);
  });

  it('skips a backlog beyond MAX_INPUT_BACKLOG, carrying button presses forward', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) sim.tickOnce(); // land
    // A burst of 6 inputs; the 2nd presses jump.
    for (let i = 1; i <= 6; i++) {
      sim.applyInput('p', { ...cmd(i), buttons: i === 2 ? buttonsOf('JUMP') : 0 });
    }
    sim.tickOnce();
    expect(sim.lastProcessedInput('p')).toBe(6 - MAX_INPUT_BACKLOG + 1);
    expect(sim.getPlayerMotion('p')?.vy).toBeGreaterThan(0); // the skipped jump still happened
    // Within the bound, inputs are applied one per tick as before.
    sim.tickOnce();
    expect(sim.lastProcessedInput('p')).toBe(6 - MAX_INPUT_BACKLOG + 2);
  });

  it.each([3, 4, 7, 12, 60])('every tap is a press, however the inputs bunch up: %i fps', (fps) => {
    // The client sends one input per tick, all of a frame's at once; a tap is down in the first of
    // them and up in the next. The sim ticks on, so what it has waiting grows and shrinks.
    for (const late of [0, 1, 2]) {
      const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
      sim.addPlayer('p', { displayName: 'P' });
      for (let i = 0; i < 5; i++) sim.tickOnce(); // land
      let seq = 0;
      let taps = 0;
      let presses = 0;
      let was = 0;
      let owed = 0;
      const frame = 20 / fps;
      let next = frame;
      for (let t = 0; t < 400; t++) {
        if (t >= next + (Math.floor(next / frame) % 3 === 0 ? late : 0) && t < 380) {
          next += frame;
          owed += frame;
          for (let k = 0; owed >= 1; k++, owed--) {
            // A tap a frame, or every other tick when frames are as short as that.
            const tap = frame >= 2 ? k === 0 : seq % 2 === 0;
            if (tap) taps++;
            sim.applyInput('p', { ...cmd(++seq), buttons: tap ? buttonsOf('FLASHLIGHT') : 0 });
          }
        }
        sim.tickOnce();
        const now = sim.getPlayerMotion('p')!.prevButtons & buttonsOf('FLASHLIGHT');
        if (now && !was) presses++;
        was = now;
      }
      expect(presses, `${late} ticks late now and then`).toBe(taps);
    }
  });
});

describe('isolation', () => {
  it('keeps two sims in one process independent', () => {
    const a = createSim({ seed: 'a', mode: 'MULTIPLAYER' });
    const b = createSim({ seed: 'b', mode: 'MULTIPLAYER' });
    const ea = a.addPlayer('x', { displayName: 'In A' });
    const eb = b.addPlayer('y', { displayName: 'In B' });
    expect(ea).toBe(eb); // each world numbers its own entities
    expect(a.snapshot().entities[ea]?.player?.displayName).toBe('In A');
    expect(b.snapshot().entities[eb]?.player?.displayName).toBe('In B');
  });
});

describe('determinism', () => {
  /** A test system that spawns, moves and despawns entities using its seeded RNG. */
  const chaos = defineSystem({
    name: 'chaos',
    stage: 'GAMEPLAY',
    order: 0,
    setup: ({ rng }) => {
      return (ctx) => {
        const { Kind, Transform } = ctx.c;
        if (rng.next() < 0.3) {
          const eid = addEntity(ctx.world);
          addComponent(ctx.world, eid, Kind);
          addComponent(ctx.world, eid, Transform);
          Kind.value[eid] = 'ENEMY';
          Transform.x[eid] = rng.float(-50, 50);
          Transform.y[eid] = 0;
          Transform.z[eid] = rng.float(-50, 50);
          Transform.yaw[eid] = rng.float(-Math.PI, Math.PI);
        }
        for (const eid of query(ctx.world, [Transform])) {
          if (ctx.c.Player.playerId[eid] !== undefined) {
            const input = ctx.c.PlayerInput.current[eid];
            Transform.x[eid] = (Transform.x[eid] as number) + (input?.moveX ?? 0) * ctx.dt;
            Transform.yaw[eid] = input?.yaw ?? 0;
            continue;
          }
          Transform.x[eid] = (Transform.x[eid] as number) + rng.float(-1, 1);
        }
        if (ctx.tick % 50 === 0) {
          ctx.events.emit({
            type: 'ENTITY_DAMAGED',
            tick: ctx.tick,
            entityId: 0,
            sourceId: null,
            amount: rng.int(1, 9),
          });
        }
      };
    },
  });

  function run(seed: string) {
    const sim = createSim({ seed, mode: 'MULTIPLAYER', systems: [chaos] });
    const snapshots: string[] = [];
    const events: unknown[] = [];
    sim.addPlayer('p1', { displayName: 'One' });
    sim.addPlayer('p2', { displayName: 'Two' });
    const inputRng = { s: 7 };
    for (let t = 1; t <= 1000; t++) {
      inputRng.s = (inputRng.s * 48271) % 2147483647;
      sim.applyInput(
        'p1',
        cmd(t, { moveX: (inputRng.s % 200) / 100 - 1, yaw: (inputRng.s % 628) / 100 - 3.14 }),
      );
      if (t % 3 === 0) sim.applyInput('p2', cmd(t / 3, { moveX: 1 }));
      if (t === 500) sim.removePlayer('p2');
      sim.tickOnce();
      events.push(...sim.events.drain());
      if (t % 100 === 0) snapshots.push(JSON.stringify(sim.snapshot()));
    }
    return { final: sim.snapshot(), snapshots, events };
  }

  it('same seed + same inputs → identical snapshots after 1,000 ticks', () => {
    const a = run('determinism');
    const b = run('determinism');
    expect(a.final.tick).toBe(1000);
    expect(Object.keys(a.final.entities).length).toBeGreaterThan(100);
    expect(b.snapshots).toEqual(a.snapshots);
    expect(b.final).toEqual(a.final);
    expect(b.events).toEqual(a.events);
  });

  it('a different seed diverges', () => {
    expect(run('other').final).not.toEqual(run('determinism').final);
  });

  it('the default system set is deterministic too', () => {
    const go = () => {
      const sim = createSim({ seed: 42, mode: 'MULTIPLAYER' });
      sim.addPlayer('p', { displayName: 'P' });
      for (let t = 1; t <= 1000; t++) {
        sim.applyInput('p', cmd(t, { moveY: Math.sin(t), yaw: Math.cos(t) }));
        sim.step(DT);
      }
      return sim.snapshot();
    };
    expect(go()).toEqual(go());
  });
});

describe('disconnected players', () => {
  it('keep their entity and state, stand idle, ignore input, and resume on reconnect', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const eid = sim.addPlayer('p1', { displayName: 'One' });
    for (let seq = 1; seq <= 20; seq++) {
      sim.applyInput('p1', cmd(seq, { moveY: 1, yaw: 0.5 }));
      sim.tickOnce();
    }
    const moving = sim.getPlayerMotion('p1');
    expect(Math.hypot(moving?.vx ?? 0, moving?.vz ?? 0)).toBeGreaterThan(1);
    // Queued but not yet applied when the connection drops: must not apply afterwards.
    sim.applyInput('p1', cmd(21, { moveY: 1 }));
    sim.events.drain();
    sim.setPlayerConnected('p1', false);
    expect(sim.isPlayerConnected('p1')).toBe(false);
    expect(sim.events.drain()).toEqual([
      { type: 'PLAYER_DISCONNECTED', tick: sim.tick, playerId: 'p1', entityId: eid },
    ]);
    sim.applyInput('p1', cmd(22, { moveY: 1 }));
    for (let i = 0; i < 40; i++) sim.tickOnce();
    const idle = sim.getPlayerMotion('p1');
    expect(idle?.lastSeq).toBe(20);
    expect(idle?.mode).toBe('IDLE');
    expect(Math.hypot(idle?.vx ?? 1, idle?.vz ?? 1)).toBeLessThan(1e-3);
    expect(sim.snapshot().entities[eid]?.player).toMatchObject({
      playerId: 'p1',
      displayName: 'One',
      connected: false,
    });

    // Same entity, every component kept; input numbering restarts (a fresh page starts at 1).
    sim.setPlayerConnected('p1', true);
    expect(sim.events.drain()).toEqual([
      { type: 'PLAYER_RECONNECTED', tick: sim.tick, playerId: 'p1', entityId: eid },
    ]);
    expect(sim.playerEntity('p1')).toBe(eid);
    const back = sim.getPlayerMotion('p1');
    expect({ ...back, lastSeq: 20, current: undefined }).toEqual({ ...idle, current: undefined });
    expect(sim.lastProcessedInput('p1')).toBe(0);
    sim.applyInput('p1', cmd(1, { moveY: 1 }));
    sim.tickOnce();
    expect(sim.lastProcessedInput('p1')).toBe(1);
    expect(sim.snapshot().entities[eid]?.player?.connected).toBe(true);
  });

  it('ignores redundant and unknown connection changes', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    sim.addPlayer('p1', { displayName: 'One' });
    sim.events.drain();
    sim.setPlayerConnected('p1', true);
    sim.setPlayerConnected('ghost', false);
    expect(sim.events.drain()).toEqual([]);
    expect(sim.isPlayerConnected('ghost')).toBe(false);
  });
});

describe('player appearance', () => {
  it('is part of the player state and snapshot, sanitized, with a default', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const teen = sim.addPlayer('t', {
      displayName: 'Teen',
      appearance: {
        ...DEFAULT_APPEARANCE,
        ageBand: 'TEEN',
        height: 9, // clamped
        skinTone: '#8D5524', // lower-cased
        colors: { primary: 'red', secondary: '#112233', accent: '#445566' }, // bad colour → default
      },
    });
    const plain = sim.addPlayer('p', { displayName: 'Plain' });
    const snap = sim.snapshot();
    expect(snap.entities[teen]?.player?.appearance).toMatchObject({
      ageBand: 'TEEN',
      height: MAX_HEIGHT_M,
      skinTone: '#8d5524',
      colors: { primary: DEFAULT_APPEARANCE.colors.primary, secondary: '#112233' },
    });
    expect(snap.entities[plain]?.player?.appearance).toEqual(DEFAULT_APPEARANCE);
    // Kept across a dropped connection like every other component.
    sim.setPlayerConnected('t', false);
    sim.setPlayerConnected('t', true);
    expect(sim.snapshot().entities[teen]?.player?.appearance.ageBand).toBe('TEEN');
  });

  it('changes a look, keeping the current value for invalid fields', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const eid = sim.addPlayer('p', {
      displayName: 'P',
      appearance: { ...DEFAULT_APPEARANCE, ageBand: 'ELDERLY', skinTone: '#aabbcc' },
    });
    sim.setPlayerAppearance('p', {
      ...DEFAULT_APPEARANCE,
      ageBand: 'TEEN',
      skinTone: 'not a colour',
      hair: { style: 'BUN', color: '#010203' },
    });
    expect(sim.snapshot().entities[eid]?.player?.appearance).toMatchObject({
      ageBand: 'TEEN',
      skinTone: '#aabbcc',
      hair: { style: 'BUN', color: '#010203' },
    });
    sim.setPlayerAppearance('p', null);
    expect(sim.snapshot().entities[eid]?.player?.appearance.ageBand).toBe('TEEN');
    sim.setPlayerAppearance('ghost', DEFAULT_APPEARANCE); // unknown: ignored
  });

  it('carries the body frame in the snapshot, so remote players see the right body', () => {
    const sim = createSim({ seed: 's', mode: 'MULTIPLAYER' });
    const eid = sim.addPlayer('f', {
      displayName: 'F',
      appearance: {
        ...DEFAULT_APPEARANCE,
        bodyFrame: 'FEMININE',
        hair: { style: 'BUZZ', color: '#111111' },
      },
    });
    expect(sim.snapshot().entities[eid]?.player?.appearance).toMatchObject({
      bodyFrame: 'FEMININE',
      hair: { style: 'BUZZ' },
    });
    sim.setPlayerAppearance('f', { ...DEFAULT_APPEARANCE, bodyFrame: 'MASCULINE' });
    expect(sim.snapshot().entities[eid]?.player?.appearance.bodyFrame).toBe('MASCULINE');
    // A look from an older client (no frame) keeps the current frame.
    const { bodyFrame: _omit, ...old } = DEFAULT_APPEARANCE;
    sim.setPlayerAppearance('f', { ...old, bodyFrame: undefined });
    expect(sim.snapshot().entities[eid]?.player?.appearance.bodyFrame).toBe('MASCULINE');
  });
});
