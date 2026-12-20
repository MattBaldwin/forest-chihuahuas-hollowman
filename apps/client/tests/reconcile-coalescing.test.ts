/**
 * #179: snapshots that queue up while the main thread is busy are applied in order (the mirror
 * and its interpolation buffers get every one), but the local player is reconciled once per
 * frame, against the newest. The result must match reconciling them one by one, to within the
 * wire's rounding.
 */
import {
  DEFAULT_APPEARANCE,
  INPUT_BUTTON,
  PROTOCOL_VERSION,
  WIRE_ROUNDING,
  fromWire,
  toWire,
  type EntityState,
  type InputCommand,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import {
  FLAT_GROUND,
  initSim,
  Predictor,
  type AuthoritativeMotion,
  type PlayerMotionState,
} from '@fch/sim';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Emitter } from '../src/net/emitter';
import { GameSession } from '../src/net/game-session';
import type { GameTransport } from '../src/net/transport';
import { resetGameState } from '../src/state/game-store';

beforeAll(async () => {
  await initSim();
});
afterEach(() => resetGameState());

const ENTITY = 1;
const SPAWN: AuthoritativeMotion = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  grounded: true,
  stamina: 1,
};
/** Inputs the client sent before it stalled. */
const INPUTS = 40;
/** Snapshots that arrived during the stall. */
const BACKLOG = 100;
/** The newest snapshot acknowledges this input; the rest are replayed. */
const LAST_ACK = 30;

/** Just enough of a transport to feed snapshots to a session. */
class ScriptedTransport implements Partial<GameTransport> {
  readonly snapshots = new Emitter<SnapshotMessage>();
  resyncs = 0;
  readonly welcome: WelcomeMessage = {
    type: 'WELCOME',
    protocolVersion: PROTOCOL_VERSION,
    playerId: 'me',
    entityId: ENTITY,
    mode: 'MULTIPLAYER',
    code: 'ABCDEF',
    seed: 's',
    tick: 0,
  };
  connect = async () => this.welcome;
  sendInput() {}
  sendIntent() {
    return 0;
  }
  onSnapshot = (h: (m: SnapshotMessage) => void) => this.snapshots.on(h);
  onEvent = () => () => {};
  onIntentResult = () => () => {};
  onConnectionChange = () => () => {};
  onLobby = () => () => {};
  onDisconnect = () => () => {};
  disconnect() {}
  requestResync() {
    this.resyncs++;
  }
}

/** Walk, turn, sprint and jump: enough to make every motion field move. */
function input(seq: number): InputCommand {
  return {
    seq,
    tick: seq,
    moveX: seq % 10 < 5 ? 0 : 1,
    moveY: 1,
    yaw: seq * 0.05,
    pitch: 0,
    buttons: (seq > 20 ? INPUT_BUTTON.SPRINT : 0) | (seq % 15 === 0 ? INPUT_BUTTON.JUMP : 0),
  };
}

/** The player entity as a client decodes it: rounded by the wire (ADR 0027). */
function wireEntity(s: PlayerMotionState, tick: number): EntityState {
  const exact: EntityState = {
    kind: 'PLAYER',
    transform: { x: s.x, y: s.y, z: s.z, yaw: s.yaw },
    velocity: { x: s.vx, y: s.vy, z: s.vz },
    player: {
      playerId: 'me',
      displayName: 'Me',
      pitch: s.pitch,
      grounded: s.grounded,
      movement: s.mode,
      connected: true,
      appearance: DEFAULT_APPEARANCE,
      stamina: s.stamina,
    },
  };
  return fromWire(toWire(exact, tick), {
    playerId: 'me',
    displayName: 'Me',
    appearance: DEFAULT_APPEARANCE,
  });
}

function snapshot(tick: number, ack: number, entity: EntityState): SnapshotMessage {
  return {
    type: 'SNAPSHOT',
    tick,
    timeMs: tick * 50,
    phase: 'DAY',
    baseTick: null,
    ack,
    entities: { [ENTITY]: entity },
    removed: [],
  };
}

/**
 * The authority's states after each input. By default it starts 0.3 m away from where the client
 * thinks (the player was shoved), so the first reconcile is a real correction, not a kept
 * prediction.
 */
function authorityStates(shove = 0.3): PlayerMotionState[] {
  const authority = new Predictor({ staticWorld: FLAT_GROUND }, { ...SPAWN, x: shove });
  const states = [authority.state];
  for (let seq = 1; seq <= INPUTS; seq++) states.push(authority.predict(input(seq)));
  authority.dispose();
  return states;
}

/** The backlog: snapshot k acknowledges input ceil(k · LAST_ACK / BACKLOG). */
function backlog(states: PlayerMotionState[]): SnapshotMessage[] {
  const out: SnapshotMessage[] = [];
  for (let k = 1; k <= BACKLOG; k++) {
    const ack = Math.ceil((k * LAST_ACK) / BACKLOG);
    const tick = 1 + k;
    out.push(snapshot(tick, ack, wireEntity(states[ack] as PlayerMotionState, tick)));
  }
  return out;
}

/** A session whose predictor was placed by an exact join snapshot, then sent `INPUTS` inputs. */
async function startedSession() {
  const t = new ScriptedTransport();
  const session = new GameSession(t as unknown as GameTransport, {
    interpolationDelayMs: 100,
    now: () => 0,
  });
  await session.start();
  const predictors: Predictor[] = [];
  /** What reached the predictor, in order: `reconcile <ack>` and `predict <seq>`. */
  const calls: string[] = [];
  session.enablePrediction((spawn) => {
    const p = new Predictor({ staticWorld: FLAT_GROUND }, spawn);
    predictors.push(p);
    return {
      predict: (cmd) => {
        calls.push(`predict ${cmd.seq}`);
        return p.predict(cmd);
      },
      reconcile: (server, ack, pending, exact) => {
        calls.push(`reconcile ${ack}`);
        return p.reconcile(server, ack, pending, exact);
      },
      get state() {
        return p.state;
      },
      get synced() {
        return p.synced;
      },
      dispose: () => p.dispose(),
    };
  });
  const join = snapshot(1, 0, wireEntity({ ...SPAWN } as PlayerMotionState, 1));
  t.snapshots.emit({ ...join, motion: SPAWN });
  for (let seq = 1; seq <= INPUTS; seq++) session.sendInput(input(seq));
  calls.length = 0;
  return { t, session, predictors, calls };
}

/**
 * Two predictions that each started within wire rounding (half a step) of the same rounded
 * server state can be up to one step apart: one kept its own chain (it agreed with the server),
 * the other started from the server's rounded value. So "within wire rounding" of each other is
 * twice `WIRE_ROUNDING`, one quantization step.
 */
function expectWithinWireRounding(a: PlayerMotionState, b: PlayerMotionState): void {
  const near = (x: number, y: number, halfStep: number) =>
    expect(Math.abs(x - y)).toBeLessThanOrEqual(2 * halfStep);
  near(a.x, b.x, WIRE_ROUNDING.position);
  near(a.y, b.y, WIRE_ROUNDING.position);
  near(a.z, b.z, WIRE_ROUNDING.position);
  near(a.vx, b.vx, WIRE_ROUNDING.velocity);
  near(a.vy, b.vy, WIRE_ROUNDING.velocity);
  near(a.vz, b.vz, WIRE_ROUNDING.velocity);
  near(a.yaw, b.yaw, WIRE_ROUNDING.yaw);
  near(a.stamina, b.stamina, WIRE_ROUNDING.stamina);
  expect(a.grounded).toBe(b.grounded);
}

describe('snapshot backlog reconciliation (#179)', () => {
  it('reconciles a 100-snapshot backlog once, matching one-by-one reconciliation', async () => {
    const states = authorityStates();
    const messages = backlog(states);

    // One by one: a frame between every snapshot (the behaviour before #179).
    const one = await startedSession();
    const oneBefore = one.session.reconcileCount;
    for (const m of messages) {
      one.t.snapshots.emit(m);
      one.session.reconcilePending();
    }
    expect(one.session.reconcileCount - oneBefore).toBe(BACKLOG);

    // Coalesced: the whole backlog lands within one frame.
    const all = await startedSession();
    const allBefore = all.session.reconcileCount;
    for (const m of messages) all.t.snapshots.emit(m);
    expect(all.session.reconcileCount - allBefore).toBe(0); // nothing replayed per snapshot
    all.session.reconcilePending();
    all.session.reconcilePending(); // a second call in the same frame has nothing to do
    expect(all.session.reconcileCount - allBefore).toBe(1);
    // ...against the NEWEST snapshot's ack, not the first one queued.
    expect(all.calls).toEqual([`reconcile ${LAST_ACK}`]);

    const coalesced = all.predictors[0]?.state as PlayerMotionState;
    const sequential = one.predictors[0]?.state as PlayerMotionState;
    expectWithinWireRounding(coalesced, sequential);
    // Both replayed the 10 unacknowledged inputs on top of the authority's correction.
    expect(all.session.inputs.pending.map((c) => c.seq)).toEqual(
      Array.from({ length: INPUTS - LAST_ACK }, (_, i) => LAST_ACK + 1 + i),
    );
    expect(Math.abs(coalesced.x - (states[INPUTS] as PlayerMotionState).x)).toBeLessThan(0.01);

    // The interpolation buffers still got every snapshot: remote-style sampling agrees.
    for (let time = 60; time <= (BACKLOG + 1) * 50; time += 35) {
      expect(all.session.mirror.transformAt(ENTITY, time)).toEqual(
        one.session.mirror.transformAt(ENTITY, time),
      );
    }
    expect(all.session.mirror.tick).toBe(BACKLOG + 1);

    one.session.stop();
    all.session.stop();
  });

  it('reconciles an exact MOTION in the backlog at once, then the newest snapshot once', async () => {
    const states = authorityStates();
    const messages = backlog(states);
    const at = 50;
    const m = messages[at] as SnapshotMessage;
    const s = states[m.ack] as PlayerMotionState;
    const motion: AuthoritativeMotion = {
      x: s.x,
      y: s.y,
      z: s.z,
      yaw: s.yaw,
      pitch: s.pitch,
      vx: s.vx,
      vy: s.vy,
      vz: s.vz,
      grounded: s.grounded,
      stamina: s.stamina,
    };
    messages[at] = { ...m, motion };

    const one = await startedSession();
    for (const msg of messages) {
      one.t.snapshots.emit(msg);
      one.session.reconcilePending();
    }

    const all = await startedSession();
    const before = all.session.reconcileCount;
    for (const msg of messages) all.t.snapshots.emit(msg);
    expect(all.session.reconcileCount - before).toBe(1); // the exact one, on arrival
    all.session.reconcilePending();
    expect(all.session.reconcileCount - before).toBe(2);

    expectWithinWireRounding(
      all.predictors[0]?.state as PlayerMotionState,
      one.predictors[0]?.state as PlayerMotionState,
    );
    // Back in sync from the exact motion: no RESYNC outstanding after the frame.
    expect(all.predictors[0]?.synced).toBe(true);

    one.session.stop();
    all.session.stop();
  });

  it('gives exactly the same state when the prediction was right all along', async () => {
    const messages = backlog(authorityStates(0));
    const one = await startedSession();
    for (const m of messages) {
      one.t.snapshots.emit(m);
      one.session.reconcilePending();
    }
    const all = await startedSession();
    for (const m of messages) all.t.snapshots.emit(m);
    all.session.reconcilePending();
    // Every snapshot agreed within rounding, so both kept their own full-precision chain.
    expect(all.predictors[0]?.state).toEqual(one.predictors[0]?.state);
    expect(all.predictors[0]?.synced).toBe(true);
    expect(all.t.resyncs).toBe(0);
    one.session.stop();
    all.session.stop();
  });

  it('reconciles a waiting backlog before predicting a new input', async () => {
    const messages = backlog(authorityStates());
    const { t, session, calls } = await startedSession();
    for (const m of messages) t.snapshots.emit(m);
    expect(calls).toEqual([]); // still waiting for the frame
    session.sendInput(input(INPUTS + 1));
    expect(calls).toEqual([`reconcile ${LAST_ACK}`, `predict ${INPUTS + 1}`]);
    session.reconcilePending(); // the frame: nothing left to do
    expect(calls).toHaveLength(2);
    session.stop();
  });

  it('drops a deferred reconcile when the session stops', async () => {
    const { t, session } = await startedSession();
    const before = session.reconcileCount;
    t.snapshots.emit(backlog(authorityStates())[0] as SnapshotMessage);
    session.stop();
    session.reconcilePending();
    expect(session.reconcileCount).toBe(before);
  });
});
