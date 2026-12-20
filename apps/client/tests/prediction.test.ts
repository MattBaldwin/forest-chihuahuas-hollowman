import { DEFAULT_APPEARANCE, emptyInput, type EntityState, type InputCommand } from '@fch/protocol';
import { idleCombat, type AuthoritativeMotion, type PlayerMotionState } from '@fch/sim';
import { describe, expect, it } from 'vitest';
import {
  LocalPrediction,
  SMOOTHING_SECONDS,
  SNAP_DISTANCE,
  motionFromEntity,
  type PredictorLike,
} from '../src/net/local-prediction';

function motion(x: number, extra: Partial<PlayerMotionState> = {}): PlayerMotionState {
  return {
    x,
    y: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    vx: 1,
    vy: 0,
    vz: 0,
    grounded: true,
    mode: 'WALK',
    stamina: 100,
    sinceDrain: 0,
    exhausted: false,
    prevButtons: 0,
    lastSeq: 0,
    current: undefined,
    combat: idleCombat(),
    ...extra,
  };
}

/** Moves +1 m on x per input; reconcile jumps to server.x + pending inputs. */
class FakePredictor implements PredictorLike {
  state = motion(0);
  disposed = false;
  predict(cmd: InputCommand) {
    this.state = motion(this.state.x + 1, { lastSeq: cmd.seq });
    return this.state;
  }
  reconcile(server: AuthoritativeMotion, ack: number, pending: readonly InputCommand[]) {
    this.state = motion(server.x, { lastSeq: ack });
    for (const cmd of pending) if (cmd.seq > ack) this.predict(cmd);
    return this.state;
  }
  dispose() {
    this.disposed = true;
  }
}

const server = (x: number): AuthoritativeMotion => ({
  x,
  y: 0,
  z: 0,
  yaw: 0,
  pitch: 0,
  vx: 0,
  vy: 0,
  vz: 0,
  grounded: true,
  stamina: 100,
});

describe('LocalPrediction', () => {
  /** A prediction already placed by its first authoritative update. */
  function placed() {
    const p = new LocalPrediction(new FakePredictor());
    p.reconcile(server(0), 0, []);
    return p;
  }

  it('treats the first update as placement, not a correction', () => {
    const p = new LocalPrediction(new FakePredictor());
    p.reconcile(server(10), 0, []);
    expect(p.snaps).toBe(0);
    expect(p.lastCorrection).toBe(0);
    expect(p.render(0, 0).transform.x).toBe(10);
  });

  it('moves on input immediately and interpolates between predicted ticks', () => {
    const p = placed();
    p.predict(emptyInput(1, 1));
    expect(p.render(1, 0).transform.x).toBe(1);
    expect(p.render(0.5, 0).transform.x).toBe(0.5);
    expect(p.render(0.5, 0).mode).toBe('WALK');
  });

  it('smooths small corrections away over time', () => {
    const p = placed();
    const pending = [emptyInput(1, 1), emptyInput(2, 2)];
    p.predict(pending[0]!);
    p.predict(pending[1]!); // predicted x = 2
    // Authority says the player was at 0.5 after seq 1 → replayed x = 1.5 (0.5 m correction).
    p.reconcile(server(0.5), 1, pending.slice(1));
    expect(p.lastCorrection).toBeCloseTo(0.5);
    // No visible jump at the moment of correction...
    expect(p.render(1, 0).transform.x).toBeCloseTo(2);
    // ...and it fades out: after one time constant ~37% remains, after many ~0.
    expect(p.render(1, SMOOTHING_SECONDS).transform.x).toBeCloseTo(1.5 + 0.5 * Math.exp(-1));
    for (let i = 0; i < 20; i++) p.render(1, SMOOTHING_SECONDS);
    expect(p.render(1, 0).transform.x).toBeCloseTo(1.5);
    expect(p.snaps).toBe(0);
  });

  it('snaps large corrections', () => {
    const p = placed();
    p.predict(emptyInput(1, 1));
    p.reconcile(server(1 + SNAP_DISTANCE + 1), 1, []);
    expect(p.snaps).toBe(1);
    expect(p.pendingOffset).toBe(0);
    expect(p.render(0, 0).transform.x).toBe(SNAP_DISTANCE + 2);
  });

  it('reads authoritative motion from a snapshot entity', () => {
    const e: EntityState = {
      kind: 'PLAYER',
      transform: { x: 1, y: 2, z: 3, yaw: 0.5 },
      velocity: { x: 4, y: 5, z: 6 },
      player: {
        playerId: 'p',
        displayName: 'P',
        pitch: 0.1,
        grounded: false,
        movement: 'AIRBORNE',
        connected: true,
        appearance: DEFAULT_APPEARANCE,
        stamina: 42,
      },
    };
    expect(motionFromEntity(e)).toEqual({
      x: 1,
      y: 2,
      z: 3,
      yaw: 0.5,
      pitch: 0.1,
      vx: 4,
      vy: 5,
      vz: 6,
      grounded: false,
      stamina: 42,
    });
    expect(motionFromEntity({ kind: 'PROP' })).toBeNull();
  });
});
