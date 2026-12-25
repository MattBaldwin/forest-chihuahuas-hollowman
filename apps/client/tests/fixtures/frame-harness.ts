import {
  DEFAULT_APPEARANCE,
  emptyInput,
  type EntityId,
  type EntityState,
  type MovementMode,
  type SnapshotMessage,
  type TransformState,
} from '@fch/protocol';
import type { CombatMotion, PlayerMotionState } from '@fch/sim';
import type { CameraCollider } from '../../src/camera/camera-collider';
import { type CameraInput, ThirdPersonCamera } from '../../src/camera/third-person-camera';
import { CharacterView, resolveRigClips } from '../../src/characters/character-view';
import { cloneLook, DEFAULT_LOOK } from '../../src/engine/look/look-settings';
import {
  type AirBand,
  emptyAirSample,
  mixSkyPhase,
  resolveLook,
  SKY_PHASE_LOOKS,
  ZoneAir,
} from '../../src/engine/look/zone-atmosphere';
import { EntityMirror } from '../../src/net/entity-mirror';
import { LocalPrediction, type PredictorLike } from '../../src/net/local-prediction';
import { EntityDrawer, type DrawSource } from '../../src/scenes/entity-drawer';
import { testRig } from './test-rig';

export const PLAYERS = 10;
export const CHIHUAHUAS = 40;
const LOCAL: EntityId = 1;
const MODES: MovementMode[] = ['IDLE', 'WALK', 'SPRINT', 'CROUCH', 'AIRBORNE'];

function entity(id: EntityId, tick: number): EntityState {
  const player = id <= PLAYERS;
  const a = id * 0.7 + tick * 0.05;
  return {
    kind: player ? 'PLAYER' : 'CHIHUAHUA',
    transform: { x: Math.cos(a) * id, y: 0, z: Math.sin(a) * id, yaw: a },
    velocity: { x: Math.cos(id) * 3, y: id % 5 === 0 ? 1 : 0, z: Math.sin(id) * 3 },
    ...(player
      ? {
          player: {
            playerId: `p${id}`,
            displayName: `P${id}`,
            pitch: 0,
            grounded: true,
            movement: MODES[id % MODES.length]!,
            connected: true,
            appearance: DEFAULT_APPEARANCE,
            stamina: 50,
          },
        }
      : {}),
  };
}

function snapshot(tick: number): SnapshotMessage {
  const entities: Record<EntityId, EntityState> = {};
  for (let id = 1; id <= PLAYERS + CHIHUAHUAS; id++) entities[id] = entity(id, tick);
  return {
    type: 'SNAPSHOT',
    tick,
    timeMs: tick * 50,
    phase: 'NIGHT',
    baseTick: null,
    ack: tick,
    entities,
    removed: [],
  };
}

/**
 * An idle combat state, written out: importing a value from `@fch/sim` would load the whole sim
 * into the heap-measuring process (fixtures/frame-heap.ts) and change what it measures.
 */
const IDLE_COMBAT: CombatMotion = {
  action: 'NONE',
  elapsed: 0,
  attack: null,
  duration: 0,
  dirX: 0,
  dirZ: 0,
  attackYaw: 0,
  buffered: null,
  bufferLeft: 0,
  prevButtons: 0,
  parryable: false,
  sinceBlockRelease: 1 << 16,
  chainNext: 0,
  chainLeft: 0,
  guardLeft: 0,
};

function motion(x: number): PlayerMotionState {
  return {
    x,
    y: 0,
    z: 0,
    yaw: 0.3,
    pitch: 0,
    vx: 4,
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
    combat: IDLE_COMBAT,
  };
}

/** Two predicted states the renderer interpolates between (no ticks run during the frames). */
class StillPredictor implements PredictorLike {
  state = motion(0);
  predict() {
    this.state = motion(this.state.x + 0.2);
    return this.state;
  }
  reconcile() {
    return this.state;
  }
  dispose() {}
}

/** A box-shaped room: walls at |x| = 3 and z = 2.5, the ground at y = 0. Pure arithmetic. */
const room: CameraCollider = {
  sweepSphere(ox, oy, oz, dx, dy, dz, maxDist, radius) {
    let best = Infinity;
    if (dx > 0) best = Math.min(best, (3 - radius - ox) / dx);
    if (dx < 0) best = Math.min(best, (-3 + radius - ox) / dx);
    if (dz > 0) best = Math.min(best, (2.5 - radius - oz) / dz);
    if (dy < 0) best = Math.min(best, (oy - radius) / -dy);
    return best >= 0 && best <= maxDist ? best : null;
  },
  castRay(ox, oy, oz, dx, dy, dz, maxDist) {
    return dy < 0 && oy / -dy <= maxDist ? oy / -dy : null;
  },
};

/**
 * The scene's per-frame work short of drawing: 10 players + 40 chihuahuas drawn through the
 * `EntityDrawer` (real `CharacterView`s on a test rig, remote ones interpolated from snapshots,
 * the local one from prediction), the third-person camera colliding with a room, and the zone
 * air and time of night resolved into the look.
 */
export function frameHarness(zoneBands: readonly AirBand[]) {
  const { rig, root, animations } = testRig();
  const clips = resolveRigClips(rig, root, animations);
  const drawer = new EntityDrawer<CharacterView>();
  const views: CharacterView[] = [];
  for (let id = 1; id <= PLAYERS + CHIHUAHUAS; id++) {
    const view = new CharacterView(rig, root, clips);
    views.push(view);
    drawer.add(id, view);
  }
  const mirror = new EntityMirror();
  for (let tick = 1; tick <= 3; tick++) mirror.apply(snapshot(tick));
  const prediction = new LocalPrediction(new StillPredictor());
  prediction.predict(emptyInput(1, 0));
  let renderTime = 60;
  const source: DrawSource = {
    welcome: { entityId: LOCAL },
    prediction,
    mirror,
    transformInto: (id: EntityId, out: TransformState) => mirror.transformInto(id, renderTime, out),
  };
  const camera = new ThirdPersonCamera();
  camera.setCollider(room);
  const cameraInput: CameraInput = {
    focus: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    aiming: false,
    side: 1,
  };
  const air = new ZoneAir(zoneBands);
  const airNow = emptyAirSample();
  const phaseNow = mixSkyPhase(SKY_PHASE_LOOKS.DUSK, SKY_PHASE_LOOKS.NIGHT, 0);
  const look = cloneLook(DEFAULT_LOOK);

  let frame = 0;
  /** What the game scene does each frame, short of drawing: entities, camera, zone air. */
  const step = () => {
    frame++;
    const dt = 1 / 60;
    renderTime = 60 + (frame % 90); // sweeps across the buffered snapshots, and past them
    const focus = drawer.draw(source, (frame % 3) / 3, dt);
    if (focus) {
      cameraInput.focus = focus;
      cameraInput.yaw = frame * 0.01;
      cameraInput.pitch = Math.sin(frame * 0.02) * 1.2;
      cameraInput.aiming = frame % 120 > 60;
      cameraInput.side = frame % 200 > 100 ? -1 : 1;
      camera.update(cameraInput, dt);
    }
    const phase = mixSkyPhase(
      SKY_PHASE_LOOKS.DUSK,
      SKY_PHASE_LOOKS.NIGHT,
      (frame % 240) / 240,
      phaseNow,
    );
    resolveLook(DEFAULT_LOOK, air.at(400 + (frame % 300), airNow), phase, look);
  };
  return { step, drawer, camera, views };
}
