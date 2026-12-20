/** @fch/sim — Deterministic, render-free ECS simulation. The only place game rules live. */
export { createSim, initSim, MAX_TICKS_PER_STEP, MAX_QUEUED_INPUTS } from './sim';
export type { Sim, SimOptions, AddPlayerOptions, PlayerMotionState } from './sim';
export { Predictor, type AuthoritativeMotion, type PredictorOptions } from './prediction';
export { EventBus } from './events';
export {
  Lobby,
  lateJoinOpen,
  type GameProgress,
  type LobbyRefusal,
  type LobbyResult,
} from './lobby';
export { createComponents, type Components } from './components';
export {
  SYSTEM_STAGES,
  defineSystem,
  sortSystems,
  type SimConfig,
  type SimContext,
  type SimWorld,
  type SystemDef,
  type SystemStage,
} from './systems/types';
export { MOVEMENT_SYSTEMS, SYSTEMS } from './systems';
export { MAX_INPUT_BACKLOG } from './systems/input';
export {
  PhysicsWorld,
  DEFAULT_CHARACTER,
  GRAVITY,
  type CharacterConfig,
} from './physics/physics-world';
export { initPhysics, isPhysicsReady } from './physics/rapier';
export {
  FLAT_GROUND,
  axisAngle,
  type HeightfieldData,
  type PrimitiveShape,
  type StaticPrimitive,
  type StaticWorldData,
} from './physics/static-world';
export {
  DEFAULT_MOVEMENT,
  forwardFromYaw,
  rightFromYaw,
  stepMover,
  type MovementConfig,
  type MoverResult,
  type MoverState,
} from './movement';
export {
  angleDelta,
  createJerk,
  createStalker,
  nearestIndex,
  snapEase,
  stepJerk,
  stepStalker,
  yawTo,
  type JerkState,
  type JerkTiming,
  type Point3,
  type Range,
  type StalkerInput,
  type StalkerState,
  type StalkerStep,
  type StopMotionConfig,
} from './stalking/stop-motion';
export {
  ambientVolume,
  edgeProximity,
  gust,
  lightGutter,
  presenceStrength,
  type PresenceConfig,
} from './stalking/presence';
