/**
 * Prediction convergence harness: an authoritative sim and a client predictor connected by a
 * simulated link, driven by a recorded input sequence. Shared by the tests and usable to
 * investigate a recorded session by hand.
 */
import type { ContentRegistry } from '@fch/content';
import { createRng } from '@fch/shared';
import {
  INPUT_BUTTON,
  MAX_INPUTS_PER_MESSAGE,
  fromWire,
  toWire,
  type EntityState,
  type InputCommand,
} from '@fch/protocol';
import { Predictor, type AuthoritativeMotion } from '../src/prediction';
import type { Body } from '../src/combat/bodies';
import { createSim } from '../src/sim';
import type { StaticWorldData } from '../src/physics/static-world';
import { testStaticWorld } from '../src/test-arena';

/** One recorded input per tick (seq = index + 1). */
export type InputRecording = Omit<InputCommand, 'seq' | 'tick'>[];

/**
 * A recording that exercises every movement path: walking, strafing, turning, sprinting until
 * exhausted, crouching, jumping (press edges), running into the test wall, and standing still.
 */
export function recordedSession(ticks = 400, seed = 'prediction-recording'): InputRecording {
  const rng = createRng(seed);
  const out: InputRecording = [];
  let yaw = Math.PI; // face +Z, toward the test wall at z = 5
  for (let t = 0; t < ticks; t++) {
    const phase = Math.floor(t / 40) % 6;
    let moveX = 0;
    let moveY = 1;
    let buttons = 0;
    if (phase === 1) buttons |= INPUT_BUTTON.SPRINT;
    if (phase === 2) {
      moveX = 1;
      yaw += 0.03;
    }
    if (phase === 3) buttons |= INPUT_BUTTON.CROUCH;
    if (phase === 4 && t % 12 < 2) buttons |= INPUT_BUTTON.JUMP;
    if (phase === 5) moveY = rng.next() < 0.5 ? 0 : -1;
    out.push({ moveX, moveY, yaw: ((yaw + Math.PI) % (2 * Math.PI)) - Math.PI, pitch: 0, buttons });
  }
  return out;
}

export interface LinkOptions {
  /** One-way delay in ticks, each direction. */
  upTicks: number;
  downTicks: number;
  /** Chance that an input message is lost (resends cover it). */
  inputLoss?: number;
  /** Chance that a message is held back one extra tick (bunching, as with TCP under jitter). */
  jitterChance?: number;
  /** Idle-input ticks after the recording, to let everything arrive. */
  settleTicks?: number;
  /**
   * Send the server's state as clients receive it: quantized on the wire (ADR 0027), the same
   * values the snapshot decoder yields, with the exact motion (`MOTION`) on the first snapshot
   * and after each `RESYNC` the client sends when its prediction is out of sync.
   */
  quantize?: boolean;
  seed?: string;
  /** The world both sides collide with (default: the test arena). */
  staticWorld?: StaticWorldData;
  /** Where the player starts, on the ground (default: the server's spawn). */
  start?: { x: number; z: number; yaw: number };
  /** The server's content (default: the game's), for `enemies`. */
  content?: ContentRegistry;
  /**
   * AI enemies the server spawns before the run, offset from the player's start (#44). The client
   * knows them as a real client does: from the newest snapshot, rounded and late (#331).
   */
  enemies?: { id: string; dx: number; dz: number }[];
}

export interface HarnessResult {
  /** Size of each reconciliation correction (metres), in arrival order. */
  corrections: number[];
  /** Predicted vs. authoritative position once all inputs were applied and acknowledged. */
  finalError: number;
  serverAck: number;
  /** Inputs sent, including the idle ones after the recording. */
  sent: number;
  /** Times the predicted `grounded` changed, tick to tick. */
  groundedChanges: number;
  /** RESYNC requests the client sent (quantize only). */
  resyncs: number;
}

function authoritative(e: EntityState): AuthoritativeMotion {
  const t = e.transform!;
  const v = e.velocity!;
  return {
    x: t.x,
    y: t.y,
    z: t.z,
    yaw: t.yaw,
    pitch: e.player!.pitch,
    vx: v.x,
    vy: v.y,
    vz: v.z,
    grounded: e.player!.grounded,
    stamina: e.player!.stamina ?? 0,
    ...(e.player!.light ? { lit: e.player!.light.on } : {}),
  };
}

/** The living bodies in a snapshot as a client has them: rounded by the wire. */
export function othersIn(entities: Record<number, EntityState>, tick: number): Body[] {
  const out: Body[] = [];
  for (const e of Object.values(entities)) {
    if (e.kind === 'PLAYER' || !e.combat || !e.transform) continue;
    if (e.combat.action === 'DEFEATED' || e.combat.action === 'DODGE') continue;
    const { transform: t, velocity: v, combat } = fromWire(toWire(e, tick), undefined);
    out.push({
      x: t!.x,
      y: t!.y,
      z: t!.z,
      radius: combat?.body?.radius ?? 0.35,
      height: combat?.body?.height ?? 1.8,
      vx: v?.x ?? 0,
      vz: v?.z ?? 0,
    });
  }
  return out;
}

export function runPredictionHarness(recording: InputRecording, link: LinkOptions): HarnessResult {
  const rng = createRng(link.seed ?? 'link');
  const staticWorld = link.staticWorld ?? testStaticWorld();
  const server = createSim({
    seed: 'server',
    mode: 'MULTIPLAYER',
    staticWorld,
    ...(link.content ? { content: link.content } : {}),
  });
  const entity = server.addPlayer('p1', { displayName: 'P1' });
  if (link.start) {
    const m = server.getPlayerMotion('p1')!;
    const { x, z, yaw } = link.start;
    server.setPlayerMotion('p1', {
      ...m,
      x,
      y: (server.physics.groundHeightAt(x, z) ?? 0) + 0.05,
      z,
      yaw,
    });
  }
  if (link.enemies) {
    const m = server.getPlayerMotion('p1')!;
    for (const e of link.enemies) server.spawnEnemy(e.id, { x: m.x + e.dx, z: m.z + e.dz });
  }
  // Let the spawn settle onto the ground, as the server does before a client acts.
  for (let i = 0; i < 5; i++) server.tickOnce();
  const spawn = server.snapshot().entities[entity]!;
  const predictor = new Predictor({ staticWorld }, authoritative(spawn));

  const toServer: { at: number; batch: InputCommand[] }[] = [];
  const toClient: {
    at: number;
    state: EntityState;
    ack: number;
    exact: boolean;
    others: Body[];
  }[] = [];
  /** RESYNC requests on their way to the server (arrival ticks), and whether one is answered. */
  const resyncUp: number[] = [];
  let resyncWanted = Boolean(link.quantize); // the server sends MOTION with the first snapshot
  let resyncInFlight = false;
  let resyncs = 0;
  const pending: InputCommand[] = [];
  const corrections: number[] = [];
  const total = recording.length + (link.settleTicks ?? 20);
  let lastUp = 0;
  let lastDown = 0;
  let grounded = predictor.state.grounded;
  let groundedChanges = 0;

  const last = recording[recording.length - 1];
  // After the last input is sent, keep the link running until everything in flight lands.
  const drain = link.upTicks + link.downTicks + 10;
  for (let t = 1; t <= total + drain; t++) {
    // Client: sample, predict, send the unacknowledged batch. Like a real client it keeps
    // sending (idle) input every tick after the recording ends.
    const rec = recording[t - 1] ?? {
      moveX: 0,
      moveY: 0,
      yaw: last?.yaw ?? 0,
      pitch: 0,
      buttons: 0,
    };
    if (t <= total) {
      const cmd: InputCommand = { ...rec, seq: t, tick: t };
      predictor.predict(cmd);
      pending.push(cmd);
      if (!(link.inputLoss && rng.next() < link.inputLoss)) {
        const extra = link.jitterChance && rng.next() < link.jitterChance ? 1 : 0;
        lastUp = Math.max(lastUp, t + link.upTicks + extra);
        toServer.push({ at: lastUp, batch: pending.slice(-MAX_INPUTS_PER_MESSAGE) });
      }
    }
    // Server: receive what has arrived, tick, send a snapshot.
    while (toServer[0] && toServer[0].at <= t) {
      for (const cmd of toServer.shift()!.batch) server.applyInput('p1', cmd);
    }
    while (resyncUp[0] !== undefined && resyncUp[0] <= t) {
      resyncUp.shift();
      resyncWanted = true;
    }
    server.tickOnce();
    const extra = link.jitterChance && rng.next() < link.jitterChance ? 1 : 0;
    lastDown = Math.max(lastDown, t + link.downTicks + extra);
    const { entities } = server.snapshot();
    const state = entities[entity]!;
    const exact = !link.quantize || resyncWanted;
    resyncWanted = false;
    toClient.push({
      at: lastDown,
      state: exact ? state : fromWire(toWire(state, t), undefined),
      ack: server.lastProcessedInput('p1'),
      exact: Boolean(link.quantize) && exact,
      others: othersIn(entities, t),
    });
    // Client: reconcile with every snapshot that has arrived.
    while (toClient[0] && toClient[0].at <= t) {
      const { state, ack, exact, others } = toClient.shift()!;
      while (pending[0] && pending[0].seq <= ack) pending.shift();
      const before = predictor.state;
      predictor.setOthers(others, ack);
      const after = predictor.reconcile(authoritative(state), ack, pending, exact);
      if (exact) resyncInFlight = false;
      if (link.quantize && !predictor.synced && !resyncInFlight) {
        resyncInFlight = true;
        resyncs++;
        resyncUp.push(t + link.upTicks);
      }
      corrections.push(Math.hypot(after.x - before.x, after.y - before.y, after.z - before.z));
    }
    if (predictor.state.grounded !== grounded) groundedChanges++;
    grounded = predictor.state.grounded;
  }

  const finalServer = server.getPlayerMotion('p1')!;
  const finalClient = predictor.state;
  const result: HarnessResult = {
    corrections,
    finalError: Math.hypot(
      finalClient.x - finalServer.x,
      finalClient.y - finalServer.y,
      finalClient.z - finalServer.z,
    ),
    serverAck: server.lastProcessedInput('p1'),
    sent: total,
    groundedChanges,
    resyncs,
  };
  predictor.dispose();
  server.dispose();
  return result;
}
