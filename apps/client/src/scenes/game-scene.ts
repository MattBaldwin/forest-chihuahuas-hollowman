import {
  BODY_FRAMES,
  DEFAULT_APPEARANCE,
  type EntityId,
  INPUT_BUTTON,
  MAX_PITCH,
  type Phase,
  SERVER_TICK_HZ,
  TICK_MS,
} from '@fch/protocol';
import { createCarpet, RingMap, worldColliders } from '@fch/worldgen';
import { safeInsets } from '../camera/safe-insets';
import { createTagHold, holdTag, tagForSeen } from '../camera/tag-hold';
import {
  Box3,
  Color,
  Group,
  type InstancedMesh,
  type Material,
  Matrix4,
  type Mesh,
  type Object3D,
  PropertyBinding,
  type PerspectiveCamera,
  Raycaster,
  Scene,
  Vector3,
} from 'three';
import type { GLTF } from '../assets/three-loaders';
import { CameraWorld } from '../camera/camera-world';
import { PhysicsCameraCollider } from '../camera/camera-collider';
import { FightStill } from '../camera/fight-still';
import { EdgeArrows, type Height } from '../camera/edge-arrows';
import { FoesBehind, MOST_TOLD } from '../camera/foes-behind';
import { FightFraming, type FramingView } from '../camera/fight-framing';
import { CHASED, FIGHT_NEAR, FightView, Trading } from '../camera/fight-view';
import { ROUND } from '../camera/group-look';
import { type CameraInput, ThirdPersonCamera } from '../camera/third-person-camera';
import type { Trunk } from '../characters/arm-stop';
import { easeOpacity, EnemyOpening, playerInSight, teammateOpacity } from '../camera/teammate-fade';
import { OccluderFade, WholeOccluder } from '../engine/look/occluder-fade';
import { finishedFragment, isCharacter, lampCeilingGaps } from '../engine/look/lamp-ceiling';
import { nearBlackObjects } from '../engine/look/shade-walk';
import { sceneColorForScreen } from '../engine/look/screen-color';
import { aimLight, lightAhead } from '../characters/flashlight-aim';
import { FlashlightHold, type PosesBody } from '../characters/flashlight-hold';
import { HeldItem, HeldModels } from '../characters/held-item';
import { wornModels } from '../characters/worn-models';
import { aimFromYawPitch, PlayerFlashlight } from '../characters/player-flashlight';
import { PlayerView } from '../characters/player-view';
import { WildChihuahuaView } from '../characters/wild-chihuahua-view';
import { CrewChihuahuaView, type GuardianBody } from '../characters/crew-chihuahua-view';
import { HOLLOWED_STAND_IN } from '../characters/stand-ins';
import { bakeFigure } from '../characters/still-figure';
import { CombatPresenter } from '../combat-fx/combat-presenter';
import { playCue } from '../audio/cues';
import { attackStep } from '../net/attack-step';
import { withHideLog, withLowLog } from '../net/low-log';
import { sparFlat } from '../net/sparring';
import { sparContent } from '../net/spar-content';
import { wantsTestSpawn } from '../net/starter-kit';
import { dodgePast, passedBy, passedOn } from '../net/dodge-past';
import { touchMeleeAssist } from '../input/touch/assist-source';
import { PLAYER_HEIGHT, aimStrike, runsIn, type AimTarget } from '../combat-fx/swing-aim';
import { blowFor, seversWith, strikeFor, swingFor } from '../combat-fx/swing-for';
import { warmUpStandIns } from './warm-up-bodies';
import { gameShown } from './world-shown';
import { shoulderCalm } from './look-trial/shoulder-calm';
import { DrawnFighter, GoreLookup } from '../combat-fx/fighters';
import { type LoadedPlayerRigs, loadPlayerRigs, releasePlayerRigs } from '../characters/rig-loader';
import { DEBUG_HANDLES } from '../debug';
import { glDebugFlags } from '../engine/debug/gl-debug-flags';
import { type ContextGuard, contextGuard, guardedContext } from '../engine/context-loss';
import { TOUCH_TARGET_FPS, touchPrimary } from '../engine/touch';
import { changedSince, onRedrawRequest, StillFrame } from '../engine/still-frame';
import { ContactShadows, type Footprint } from '../engine/contact-shadows';
import { DynamicResolution } from '../engine/dynamic-resolution';
import { CampfireView } from '../engine/lighting/campfire-view';
import { SimFireFollower } from '../engine/lighting/sim-fire';
import { createFlashlightModel } from '../engine/lighting/flashlight-model';
import { FlashlightFalter } from '../engine/lighting/flashlight-falter';
import { FlashlightSwitch } from '../engine/lighting/flashlight-switch';
import { setLightShown } from '../state/light-shown';
import { acquireCampfireMaps, releaseCampfireMaps } from '../engine/lighting/campfire-maps';
import { SOFTWARE_LIGHT_BUDGET } from '../engine/lighting/light-budget';
import {
  castPointShadows,
  type PointSource,
  SceneLighting,
  seeHolders,
} from '../engine/lighting/scene-lighting';
import { Atmosphere } from '../engine/look/atmosphere';
import { SkyFollow } from '../engine/look/sky-follow';
import { gameStore } from '../state/game-store';
import { framePhases } from '../engine/perf/frame-phases';
import { gameLoadMark, hasGameLoadMark, openingMark } from '../engine/perf/load-marks';
import { PipelineWarmQueue, warmQueueWanted } from '../engine/pipeline-warm';
import { sceneDirector, type SceneDirector } from '../engine/perf/scene-director';
import { sceneParts } from './scene-parts';
import { simMessages } from '../net/sim-messages';
import { GpuCaughtUp } from '../engine/gpu-caught-up';
import { isSoftwareRenderer, programCount, warmShaders } from '../engine/shader-warmup';
import { TickClock } from '../engine/tick-clock';
import { PlayerInput } from '../input/player-input';
import { inputModeStore } from '../input/touch/input-mode';
import { touchSettingsStore } from '../input/touch/touch-settings';
import { activeGame, closeGame, openGame } from '../net/active-game';
import { parseGameLaunch, playerProfile } from '../net/create-transport';
import type { GameSession } from '../net/game-session';
import { TransportError } from '../net/transport';
import type { MirrorChanges } from '../net/entity-mirror';
import { INITIAL_VIEW_STATE, viewStore } from '../state/view-store';
import { zones } from '../world';
import { loadClientWorld, loadTexturePixels, type LoadedWorld } from '../world-worker/client-world';
import { rapierModule } from '../physics/rapier-wasm';
import { SINGLE_PLAYER_SEED } from '../net/single-player-seed';
import { provideTexturePixels, releaseTexturePixels, restoreTextures } from './flora/textures';
import {
  combatFeedbackFor,
  ContainerType,
  GroundCoverType,
  LandmarkType,
  LightType,
  PoiPartType,
  TreeSpeciesType,
} from '@fch/content';
import { gameContent } from '../content';
import { setAttackWaiting } from '../state/attack-cue';
import { setCrouchHeld } from '../state/crouch-cue';
import { containerSites } from '@fch/sim/loot-sites';
import { impostorCoverage } from './flora/impostor';
import { createGatheringLayer, type GatheringLayer } from './gathering/gathering-layer';
import { drawnOver } from './gathering/world-items-view';
import type { TargetBounds } from './gathering/interaction-targets';
import { resetCraftingState } from '../state/crafting-store';
import { createWorldItemModels } from './gathering/world-item-models';
import {
  interactionStore,
  pressInteract,
  resetInteractionState,
  sameRef,
  type PromptRef,
} from '../state/interaction-store';
import { pageSearch } from '../page-search';
import {
  createVegetationViewInSteps,
  treeWithered,
  type VegetationView,
  type ViewWedge,
} from './flora/vegetation-view';
import { SunShafts } from './forest/sun-shafts';
import { buildCanopyShade, type CanopyShade } from './forest/canopy-shade';
import { acquireForestMaps, type ForestMaps, releaseForestMaps } from './forest/forest-maps';
import {
  chihuahuaStore,
  receiveChihuahuaEvents,
  resetChihuahuaState,
  typeDef,
} from '../state/chihuahua-store';
import { resetEnemyState } from '../state/enemy-store';
import { EntityDrawer } from './entity-drawer';
import { CampStashView } from './camp/camp-stash-view';
import { CAMP_STASH, GAME_SCENE_ASSETS, LANTERN } from './game-assets';
import { createTerrainView, type TerrainView } from './terrain-view';
import { ScenePings } from '../comms/scene-pings';
import { type GroundOval, type ScreenBox } from '../comms/ping-markers';
import { DownedGroundRings, type DrawnBody, ringAxes } from './downed/downed-ground-rings';
import { DOWNED_COLOR } from './downed/status-markers';
import { setOutlineWidth } from '../characters/outline-hull';
import {
  coveredLift,
  easeLift,
  LIFT_EXIT,
  overPlayer,
  type PlayerShape,
  playerShape,
  sideSpot,
} from '../camera/foe-mark-place';
import { crosshairPoint, pitchTo, setCrosshairNdcY } from '../camera/crosshair';
import { PLAYABLE_BUILD } from '../net/playable-build';
import { setPlayerOnScreen } from '../camera/player-screen';
import { boneScreenBox } from '../camera/bone-box';
import {
  ownBodyOnScreen,
  ownBodyWanted,
  pinOwnBody,
  setOwnBodyOnScreen,
} from '../camera/own-body-screen';
import { projectBounds, setPromptBottom, type ScreenRect } from '../camera/prompt-place';
import { placeTag, tagKeepOff, tipToRing, type TagKind } from '../camera/tag-place';
import { downedTagAim } from '../camera/downed-aim';
import {
  setPlayerBox,
  namedRingBox,
  setNamedRingBox,
  setTagSpot,
  setFightQuiet,
  setUseOutOfView,
  setUseWhere,
  tagSize,
} from '../state/tag-store';
import { setMatesOnScreen } from '../state/mates-on-screen';
import { offViewOf } from '../camera/off-view';
import type { Vec3 } from '../comms/ping-aim';
import {
  arrowX,
  clearAtEdge,
  edgeMark,
  foeArrow,
  type FoeMarkPoint,
  setFoeArrow,
  setFoeMark,
} from '../state/foe-mark';
import { setGrowlSign } from '../state/growl-sign';
import {
  headingOf,
  SIGN_SECONDS as GROWL_SIGN_SECONDS,
  SAY_AGAIN,
  GrowlSay,
  edgeArrowFor,
  sectorOf,
  viewAngle,
} from '../ui/screens/chihuahuas/growl-sign';
import { selectFoeClose, selectFoeTarget, selectThreat } from '../ui/touch/touch-context';
import { setGuideView } from '../ui/guide/guide-point';
import { fightUse, quietInFight } from '../camera/fight-quiet';
import { fuelAction, inFreeView, UseViewHold } from '../camera/use-in-view';
import { foeCovered, sightBlocked, type SightShapes } from './foe-sight';
import { hudCards, markerParts } from '../ui/aim/hud-cards';
import {
  createTargetMarker,
  RING_OUT,
  ringMeetsBodies,
  ringMeetsPlayer,
  type TargetMarker,
  type TargetOval,
} from './gathering/target-marker';
import { groundRingOverPlayer, projectGroundRing } from './gathering/ring-on-screen';
import { lookTrial, trialStamp } from './look-trial/flag';
import type { LookTrial } from './look-trial/look-trial';
import type { NewPeople } from './look-trial/people';
import { createZoneScenery, type ZoneScenery } from './zone-scenery';
import type { ClientScene, SceneServices } from './types';

/** Any colour: the warm-up's faded stand-ins draw an outline so its program compiles. */
const WARM_OUTLINE = new Color(1, 0.5, 0.6);

/** A downed teammate's pink outline: a thin line, CSS px (#296 round 12 final review). */
const OUTLINE_CSS_PX = 2;
/** A downed body drawn at less than this opacity gets neither ground ring nor outline (#397). */
const SEEN_OPACITY = 0.5;

/** From a head's bone to its top, and half a trunk's breadth at a person's size (m). */
const HEAD_OVER = 0.2;
const HALF_TRUNK = 0.25;
/** Someone this near a swinging player (m) is being fought; the view lingers this long (s). */
const MELEE_RANGE = 3;
const MELEE_LINGER = 1.6;
/** Who strikes at the player counts as a foe for this long, struck back or not (s). */
const STRUCK_FOR = 3;

/** A player light's height when the roster has not said which light they carry yet, metres. */
const FALLBACK_LIGHT_HEIGHT = 1.3;

/** A marked thing this near Use's ringed thing is the same thing, metres (#397 rule 7). */
const MARKED_SAME_M = 0.6;

export { GAME_SCENE_ASSETS };

const ORIGIN = { x: 0, z: 0 } as const;

/** A review capture's camera (end-to-end builds only): where it is and what it looks at. */
interface CaptureCamera {
  from: [number, number, number];
  at: [number, number, number];
  fov?: number;
}

/** Place `camera` as a capture asks. */
function pose(camera: PerspectiveCamera, shot: CaptureCamera): PerspectiveCamera {
  camera.position.set(shot.from[0], shot.from[1], shot.from[2]);
  camera.lookAt(shot.at[0], shot.at[1], shot.at[2]);
  // A posed shot is centred on its target: no lens shift (the rig puts it back next frame).
  if (camera.view?.enabled) camera.clearViewOffset();
  if (shot.fov && camera.fov !== shot.fov) {
    camera.fov = shot.fov;
    camera.updateProjectionMatrix();
  }
  camera.updateMatrixWorld();
  return camera;
}

/**
 * Let the browser run a frame and handle input between the load's main-thread steps, so no
 * step joins the next into one long task (#161).
 */
const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Until the browser has painted a frame, so the step just marked shows on the loading screen
 * before the next long step starts (#388): yielding alone lets the load run on without a paint.
 * Two animation frames, as the first runs before the paint and the second after it. A hidden tab
 * runs no frames, so it waits at most `most` ms.
 */
const painted = (most = 60) =>
  new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame !== 'function') return resolve();
    const timer = setTimeout(resolve, most);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });

/**
 * A review capture's cue to hold the game (`__FCH_HOLD_ON__`, debug builds only): when a combat
 * stat rises above `above`, or fighter `bled` has bled more than `above` times.
 */
interface HoldCue {
  stat?: 'blood' | 'sprays' | 'sparks' | 'decals' | 'pieces';
  bled?: number;
  above: number;
  /** Effects advanced this long (s) into the held instant, as one frame of play would. */
  advance?: number;
}

/** How often the HUD's card boxes are measured again for the tag, ms (they change slowly). */
const HUD_BOXES_MS = 250;

/**
 * In-game scene. Everything comes through a `GameSession`, whatever the transport: the sim in
 * a Web Worker (single player) or a Colyseus room (multiplayer, connected in the lobby). Characters render from snapshots,
 * interpolated a short delay behind the authority, except the local player, which is predicted
 * (moves on input immediately) and reconciled with each snapshot.
 */
export function createGameScene({
  renderer,
  assets,
  quality,
  getSettings,
  leaveGame,
}: SceneServices): ClientScene {
  const scene = new Scene();
  const camera = new ThirdPersonCamera(undefined, quality.drawDistance);
  seeHolders(camera.camera);
  const views = new EntityDrawer<PlayerView>();
  // Wild chihuahuas (#64), drawn as the look-dev stand-in until they have models.
  // Chihuahuas: wild ones as the look-dev stand-in, crew members (#465) as the camp guardian.
  const wilds = new EntityDrawer<WildChihuahuaView | CrewChihuahuaView>();
  /** The camp guardian's body, once the look trial has it: crew members are drawn with it. */
  let guardianBody: GuardianBody | null = null;
  const dogView = (id: EntityId) => {
    const type = guardianBody ? chihuahuaStore.getState().crew.get(id) : undefined;
    const dog =
      type !== undefined
        ? new CrewChihuahuaView(guardianBody!, typeDef(type)?.coat)
        : new WildChihuahuaView();
    castPointShadows(dog.root);
    atmosphere?.applyTo(dog.root);
    scene.add(dog.root);
    wilds.add(id, dog);
  };
  // A body that turns out to be a crew member's (its event can come after it) is drawn again. For
  // the scene's life: it does nothing while no game is loaded.
  chihuahuaStore.subscribe(({ crew }) => {
    if (!guardianBody) return;
    for (const id of crew.keys()) {
      if (!(wilds.get(id) instanceof WildChihuahuaView)) continue;
      wilds.remove(id)!.dispose();
      dogView(id);
    }
  });
  // A crew member's growl (#465) shows on its body: it turns to the threat and hunches.
  let growlSeen = -1;
  chihuahuaStore.subscribe(({ growl }) => {
    if (!growl || growl.id === growlSeen) return;
    growlSeen = growl.id;
    const dog = wilds.get(growl.member);
    if (dog instanceof CrewChihuahuaView) dog.growl(growl.dx, growl.dz);
  });
  // Camera collision queries the local predictor's Rapier world (the authority's colliders).
  const cameraCollider = new PhysicsCameraCollider();
  camera.setCollider(cameraCollider);
  const cameraInput: CameraInput = {
    focus: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    aiming: false,
    side: 1,
  };
  let world: TerrainView | null = null;
  /** The follow camera's own collision world (#277): no tree trunks. Built while loading. */
  let cameraWorld: CameraWorld | null = null;
  /** Where the streams and bogs are: a step in stops at deep water, as the authority's does. */
  let water: TerrainView['queries'] | null = null;
  /** The loose props that can hide a foe from the camera (not in the camera world). */
  const sightProps: Object3D[] = [];
  /** The look trial's own lanterns, trunks, tents and huts (it takes the plain scene's out). */
  let sightShapes: SightShapes | null = null;
  let vegetation: VegetationView | null = null;
  /** The stylized look trial (#315, `?look=trial` in review builds): replaces the world as drawn. */
  let trial: LookTrial | null = null;
  /** The new people (#326, `?people=new` in review builds, and with the trial). */
  let people: NewPeople | null = null;
  let followPeople: ((view: PlayerView) => void) | null = null;
  let canopyShade: CanopyShade | null = null;
  let shafts: SunShafts | null = null;
  let forestMapsHeld = false;
  // What the camera sees from above, for culling the forest's instances. Reused every frame.
  const wedge: Required<ViewWedge> = { x: 0, z: 0, dirX: 0, dirZ: 1, half: Math.PI };
  const facing = new Vector3();
  const viewWedge = (): ViewWedge => {
    const cam = camera.camera;
    cam.getWorldDirection(facing);
    wedge.x = cam.position.x;
    wedge.z = cam.position.z;
    wedge.dirX = facing.x;
    wedge.dirZ = facing.z;
    const v = (cam.fov * Math.PI) / 360;
    // Tilted views reach further round at their top and bottom corners.
    const down = Math.abs(Math.asin(Math.min(1, Math.max(-1, facing.y)))) + v;
    wedge.half =
      down > 1.2 ? Math.PI : Math.atan((Math.tan(v) * cam.aspect) / Math.max(0.2, Math.cos(down)));
    return wedge;
  };
  // Each nearby ring's bundle, terrain chunks and sites, streamed by distance (#31).
  let scenery: ZoneScenery | null = null;
  // Resource nodes, items on the ground and the interaction prompt (#34).
  let gathering: GatheringLayer | null = null;
  // The interact tag sits on the target it names, from its drawn outline (#296 round 3).
  let tagKind: TagKind | null = null;
  const tagHold = createTagHold();
  let heldTarget: PromptRef | null = null;
  /** The mark on the object the tag names, round its base (#296 round 3). */
  let marker: TargetMarker | null = null;
  /**
   * The ground ring round a marked thing in view (#397 rule 7: the guide's or a pack's marker,
   * its thing ringed on the ground as well), and where Use's own ring stands this frame (the
   * same thing is never ringed twice).
   */
  let markedRing: TargetMarker | null = null;
  // Where the target rings are seen from, so a band seen edge-on far off is widened to stay whole
  // (#397 follow-up 5: the camp fire's ring broke into dashes).
  const ringEyeAt = new Vector3();
  const ringEye = (): Vector3 => camera.camera.getWorldPosition(ringEyeAt);
  const ringFocal = (): number =>
    window.innerHeight / 2 / Math.tan((camera.camera.fov * Math.PI) / 360);
  let useRingAt: { x: number; z: number } | null = null;
  /** The rings on the ground round downed teammates close by (#296 round 12 review). */
  let downedRings: DownedGroundRings | null = null;
  /** The downed bodies whose outline is lit (their ring would be mostly hidden). */
  const outlined = new Set<number>();
  let downedPink: Color | null = null;
  const chestAt = new Vector3();
  // A body whose part poses it over its clips (#326) is read only once that part has posed it this
  // frame; read before, its bones are still where the clips left them, not where it is drawn.
  const posersOf = new WeakMap<Object3D, PosesBody | null>();
  const posed = (body: Object3D): Object3D => {
    let poser = posersOf.get(body);
    if (poser === undefined) {
      poser = null;
      body.traverse((o) => {
        if ('poseBody' in o) poser = o as Object3D & PosesBody;
      });
      posersOf.set(body, poser);
    }
    poser?.poseBody();
    return body;
  };
  /** Scratch for the guide's view of the world (#397 follow-up 1). */
  const guideAt = new Vector3();
  /** Where a downed body's chest is drawn, on the ground under it; null with no body drawn. */
  const downedChest = (id: number): { x: number; y: number; z: number } | null => {
    const body = views.get(id)?.character?.body;
    const chest = body ? posed(body).getObjectByName('Chest') : undefined;
    if (!chest) return null;
    chest.getWorldPosition(chestAt);
    const y = groundAt(chestAt.x, chestAt.z);
    return { x: chestAt.x, y: Number.isFinite(y) ? y : chestAt.y, z: chestAt.z };
  };
  // The downed body as drawn, for the ring round it (#397 rule 2): its long axis from the feet to
  // the head, and how far its bones reach along and across that axis (the arms flung out too).
  const headAt = new Vector3();
  const footAt = new Vector3();
  const footAt2 = new Vector3();
  const boneAt = new Vector3();
  const bonesOf = new WeakMap<Object3D, Object3D[]>();
  const downedBody = (id: number): DrawnBody | null => {
    const body = views.get(id)?.character?.body;
    if (!body) return null;
    posed(body);
    let bones = bonesOf.get(body);
    if (!bones) {
      bones = [];
      body.traverse((o) => {
        if ((o as { isBone?: boolean }).isBone) bones!.push(o);
      });
      bonesOf.set(body, bones);
    }
    const head = body.getObjectByName('Head');
    // As loaded, a bone's name has no dot (`Foot.L` is `FootL`).
    const l = body.getObjectByName(PropertyBinding.sanitizeNodeName('Foot.L'));
    const r = body.getObjectByName(PropertyBinding.sanitizeNodeName('Foot.R'));
    if (!head || !l || !r || bones.length === 0) return null;
    head.getWorldPosition(headAt);
    l.getWorldPosition(footAt);
    r.getWorldPosition(footAt2);
    footAt.add(footAt2).multiplyScalar(0.5);
    const ax = headAt.x - footAt.x;
    const az = headAt.z - footAt.z;
    const len = Math.hypot(ax, az);
    if (len < 0.2) return null;
    const dx = ax / len;
    const dz = az / len;
    let u0 = Infinity;
    let u1 = -Infinity;
    let w0 = Infinity;
    let w1 = -Infinity;
    for (const b of bones) {
      b.getWorldPosition(boneAt);
      const px = boneAt.x - footAt.x;
      const pz = boneAt.z - footAt.z;
      const u = px * dx + pz * dz;
      const w = -px * dz + pz * dx;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      w0 = Math.min(w0, w);
      w1 = Math.max(w1, w);
    }
    const um = (u0 + u1) / 2;
    const wm = (w0 + w1) / 2;
    const places: [number, number][] = [];
    for (const b of bones) {
      b.getWorldPosition(boneAt);
      const px = boneAt.x - footAt.x;
      const pz = boneAt.z - footAt.z;
      places.push([px * dx + pz * dz - um, -px * dz + pz * dx - wm]);
    }
    return {
      x: footAt.x + dx * um - dz * wm,
      z: footAt.z + dz * um + dx * wm,
      dx,
      dz,
      bones: places,
    };
  };
  /** The ground ring's oval round a downed body as drawn (#397 rule 2); null with none drawn. */
  const downedOval = (id: number): GroundOval | null => {
    const body = downedBody(id);
    if (!body) return null;
    const { along, across } = ringAxes(body);
    const y = groundAt(body.x, body.z);
    return {
      x: body.x,
      y: Number.isFinite(y) ? y : 0,
      z: body.z,
      dx: body.dx,
      dz: body.dz,
      along,
      across,
    };
  };
  // A revive prompt's target, moved onto the drawn chest (#397 must 1), and its covers.
  const downedBounds: TargetBounds = { x: 0, y: 0, z: 0, radius: 0, height: 0 };
  const chestScreen = new Vector3();
  const standBounds = { x: 0, y: 0, z: 0, radius: 0.28, height: 1.75 };
  const standRects: ScreenRect[] = [];
  /** The characters standing (not the local player, not the downed), as drawn on screen. */
  /** For each rect `standingOnScreen` gave last, whether it is a teammate (a player). */
  const standingIsMate: boolean[] = [];
  const standingOnScreen = (width: number, height: number): ScreenRect[] => {
    const { localEntityId, entities } = gameStore.getState();
    const out: ScreenRect[] = [];
    let i = 0;
    for (const [key, e] of Object.entries(entities)) {
      const id = Number(key);
      if (id === localEntityId || e.player?.downed) continue;
      if (e.combat && e.combat.health <= 0) continue;
      const at = views.get(id)?.root.position;
      if (!at) continue;
      standBounds.x = at.x;
      standBounds.y = at.y;
      standBounds.z = at.z;
      const rect = (standRects[i] ??= { left: 0, top: 0, right: 0, bottom: 0 });
      if (projectBounds(standBounds, camera.camera, width, height, rect)) {
        out.push(rect);
        standingIsMate[i] = e.player !== undefined;
        i++;
      }
    }
    return out;
  };
  const promptRect: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** The target's drawn top points on screen, for the tag's tip (#397: never on grass). */
  const drawnTops: number[] = [];
  // The target's ring on screen (its centre on the ground), for the tag's tail (#296 round 6).
  const ringAt = { x: 0, y: 0, rx: 0, ry: 0 };
  const playerRect: ScreenRect = { left: 0, top: 0, right: 0, bottom: 0 };
  // The body as drawn: shoulders about 0.25 m either side (#296 round 4: 0.35 kept the tag out of
  // the clear spot right above a pile beside the player).
  const playerBounds = { x: 0, y: 0, z: 0, radius: 0.28, height: 1.75 };
  const ownBodyFeet = new Vector3();
  const coarse =
    typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : { matches: false };
  const projectRing = (
    b: { x: number; y: number; z: number; radius: number; oval?: TargetOval | undefined },
    width: number,
    height: number,
  ) => projectGroundRing(b, camera.camera, width, height, ringAt, groundAt);
  /**
   * #296 round 12: the target look goes on the foe a swing would land on (the melee assist's own
   * choice), just over its head, not at the screen's centre. None while down or off screen.
   */
  const foeAt = new Vector3();
  const foeHeadAt = new Vector3();
  const myHead = new Vector3();
  const myFeet = new Vector3();
  /** How far over the foe's head bone (or its hips, if it has no head) the mark sits, metres. */
  const FOE_MARK_ABOVE_HEAD = 0.42;
  const FOE_MARK_ABOVE_HIPS = 1.25;
  const sightFrom = new Vector3();
  /** Just over the thing Use acts on, for the sight test in a fight (rule 1). */
  const useSight = new Vector3();
  const sightHead = new Vector3();
  const sightMiddle = new Vector3();
  /** Whom they fight at the picture's edge or past it: the mark stays at the edge (#484), never nothing. */
  const atTheEdge = (id: EntityId | null): FoeMarkPoint | null => {
    const self = gameStore.getState().localEntityId;
    const down = self === null || gameStore.getState().entities[self]?.player?.downed;
    const body = id === null || down ? null : fighters.get(id)?.character?.body;
    const head = body?.getObjectByName('Head') ?? body?.getObjectByName('Hips');
    if (!head || fighters.get(id!)?.defeated) return null;
    head.getWorldPosition(foeHeadAt).project(camera.camera);
    const mark = edgeMark(
      foeHeadAt.x,
      foeHeadAt.y,
      foeHeadAt.z > 1,
      window.innerWidth,
      window.innerHeight,
      id === selectFoeTarget(gameStore.getState()),
    );
    if (mark) markedAtEdge = id;
    return mark;
  };
  /** Whom they fight, out of the picture this time. */
  let markedAtEdge: EntityId | null = null;
  const foesBehind = new FoesBehind();
  const behindAt = new Vector3();
  const behindMiddle = new Vector3();
  /** How far off somebody in the picture is noticed (m), and how tall one of no known height is (m). */
  const NOTICED_WITHIN = 20;
  const USUAL_HEIGHT = 1.75;
  const edgeArrows = new EdgeArrows(MOST_TOLD);
  /** Sight is looked at for one of them a picture, in turn: a few rays are not free. */
  let sightTurn = 0;
  const arrowClearOf: (readonly ScreenRect[])[] = [[], [], []];
  const arrowHeight: Height = (place, side, at) => {
    const other = edgeArrows.kept(1 - place);
    return clearAtEdge(
      arrowX(side, window.innerWidth),
      at,
      window.innerHeight,
      arrowClearOf,
      other?.side === side ? other.y : Number.NaN,
    );
  };
  /** The arrows at the edge (#484, `FoesBehind`, `EdgeArrows`). After `placeFoeMark`. */
  const placeFoeArrows = (local: { x: number; y: number; z: number } | null, dt: number): void => {
    const me = session?.welcome?.entityId;
    const down =
      me === undefined || gameStore.getState().entities[me]?.player?.downed !== undefined;
    foesBehind.begin(dt);
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (local && !down) {
      let k = 0;
      sightTurn++;
      for (const f of fighters.values()) {
        const entity = session?.mirror.get(f.id);
        if (entity?.kind !== 'ENEMY') continue;
        if (f.defeated) {
          foesBehind.forget(f.id);
          continue;
        }
        k++;
        const p = f.root.position;
        const dx = p.x - local.x;
        const dz = p.z - local.z;
        if (dx * dx + dz * dz > NOTICED_WITHIN ** 2) continue;
        const tall = tallness(f.id) ?? USUAL_HEIGHT;
        behindAt.set(p.x, p.y + tall * 0.95, p.z);
        sightHead.copy(behindAt);
        behindAt.project(camera.camera);
        if (!edgeMark(behindAt.x, behindAt.y, behindAt.z > 1, width, height, false)) {
          if (Math.abs(behindAt.y) > 1 || sightTurn % fighters.size !== k % fighters.size) continue;
          camera.camera.getWorldPosition(sightFrom);
          behindMiddle.set(p.x, p.y + tall * 0.6, p.z);
          if (!foeCovered(cameraWorld, sightProps, sightFrom, sightHead, behindMiddle, sightShapes))
            foesBehind.inSight(f.id);
          continue;
        }
        if (f.id === markedAtEdge) continue;
        const action = entity.combat?.action;
        const strikes = action === 'LIGHT_ATTACK' || action === 'HEAVY_ATTACK';
        const { velocity: v } = entity;
        foesBehind.out(f.id, dx, dz, v?.x ?? 0, v?.z ?? 0, strikes);
      }
    }
    if (markedAtEdge !== null) foesBehind.fights(markedAtEdge);
    foesBehind.end();
    if (foesBehind.told[0] !== null || foesBehind.told[1] !== null) {
      arrowClearOf[0] = hudCards();
      arrowClearOf[1] = touchButtonBoxes();
      arrowClearOf[2] = markerParts();
    }
    for (let place = 0; place < MOST_TOLD; place++) {
      const f = fighters.get(foesBehind.told[place] ?? Number.NaN);
      if (f) behindAt.copy(f.root.position).applyMatrix4(camera.camera.matrixWorldInverse);
      // (In the camera's own space: x to the right, z backwards.)
      const aside = Math.atan2(behindAt.x, -behindAt.z);
      const at = edgeArrows.step(place, f?.id ?? null, aside, foesBehind.time, arrowHeight);
      setFoeArrow(place, at && { x: arrowX(at.side, width), y: at.y, edge: at.side });
    }
  };
  /** #397 G: the diamond lifted over the player (hysteresis), and its eased lift, px. */
  let foeLifted = false;
  let foeLift = 0;
  let foeLiftAt = 0;
  /** #397 follow-up 2: the diamond's eased slide beside the player, px (0: at the foe's head). */
  let foeSlide = 0;
  /** The player's drawn shape the diamond last kept clear of (test builds read it). */
  let lastPlayerShape: PlayerShape | null = null;
  /** The foe's parts a covered diamond may sit over: head down to hands and hips. */
  const FOE_PARTS = [
    'Head',
    'Neck',
    'Chest',
    'Spine',
    'UpperArm.L',
    'UpperArm.R',
    'LowerArm.L',
    'LowerArm.R',
    'Hand.L',
    'Hand.R',
    'Hips',
  ];
  const foePartAt = new Vector3();
  const foeParts: { x: number; y: number }[] = [];
  const placeFoeMark = (local: { x: number; y: number; z: number } | null): void => {
    markedAtEdge = null;
    const state = gameStore.getState();
    // Down, nothing can be aimed (round 11): no diamond.
    const self = state.localEntityId === null ? undefined : state.entities[state.localEntityId];
    const id = self?.player?.downed ? null : selectFoeTarget(state);
    const body = id === null ? null : views.get(id)?.character?.body;
    const head = body?.getObjectByName('Head') ?? body?.getObjectByName('Hips');
    if (!head || id === null) {
      foeLifted = false;
      foeLift = 0;
      foeSlide = 0;
      foeLiftAt = 0;
      return setFoeMark(atTheEdge(foughtId ?? strikerId));
    }
    // Just over the foe's head (round 12 checkpoint: at the hips, a foe right ahead of the player
    // was hidden by them and the mark sat on the player's back).
    const width = window.innerWidth;
    const height = window.innerHeight;
    head.getWorldPosition(foeAt);
    foeHeadAt.copy(foeAt).project(camera.camera);
    const headSpot = {
      x: ((foeHeadAt.x + 1) / 2) * width,
      y: ((1 - foeHeadAt.y) / 2) * height,
    };
    foeAt.y += head.name === 'Head' ? FOE_MARK_ABOVE_HEAD : FOE_MARK_ABOVE_HIPS;
    foeAt.project(camera.camera);
    const edge = atTheEdge(id);
    if (edge || foeAt.z > 1 || foeHeadAt.z > 1) return setFoeMark(edge);
    const spot = { x: ((foeAt.x + 1) / 2) * width, y: ((1 - foeAt.y) / 2) * height };
    const markY = spot.y;
    // Round 12 final review: the diamond whenever the foe's head shows beside or above the
    // player; with the head behind the player, no world mark (the lit crosshair and Attack are
    // enough).
    let me: PlayerShape | null = null;
    const myBody = state.localEntityId === null ? null : views.get(state.localEntityId)?.character;
    const myHeadBone = myBody?.body.getObjectByName('Head');
    if (local && myHeadBone) {
      myHeadBone.getWorldPosition(myHead);
      myFeet.set(local.x, local.y, local.z);
      me = playerShape(myHead, myFeet, camera.camera, width, height);
    }
    // #397 G: covered by the player's own figure, the diamond is lifted over them at the foe's x,
    // a stem down to the foe; the change eased, with hysteresis (`coveredLift`).
    // #397 follow-up 2 (the supervisor): lifted over the player it still read as a mark on their
    // own head (10, 20 sideways). Covered, it goes beside the player instead, over the highest
    // part of the foe that shows (`sideSpot`); none showing, no diamond.
    // Beside, too, when the diamond over the foe's own head would stand over the player's
    // (the foe half beside them, its head level with theirs), with hysteresis.
    const lifting = coveredLift(headSpot, markY, me, foeLifted);
    const over = me !== null && overPlayer(spot, me, foeLifted ? LIFT_EXIT : 0);
    foeLifted = lifting.lifted || over;
    lastPlayerShape = me;
    let wantX = 0;
    let wantY = 0;
    if (foeLifted && me) {
      foeParts.length = 0;
      for (const name of FOE_PARTS) {
        const bone = body?.getObjectByName(name);
        if (!bone) continue;
        bone.getWorldPosition(foePartAt).project(camera.camera);
        if (foePartAt.z > 1) continue;
        foeParts.push({ x: ((foePartAt.x + 1) / 2) * width, y: ((1 - foePartAt.y) / 2) * height });
      }
      const beside = sideSpot(foeParts, me);
      if (!beside) {
        foeLift = 0;
        foeSlide = 0;
        foeLiftAt = 0;
        return setFoeMark(null);
      }
      wantX = beside.x - spot.x;
      wantY = spot.y - beside.y;
    }
    const t = performance.now();
    const dt = foeLiftAt === 0 ? 1 : (t - foeLiftAt) / 1000;
    foeLift = easeLift(foeLift, wantY, dt);
    foeSlide = easeLift(foeSlide, wantX, dt);
    foeLiftAt = t;
    // Dimmed while the foe is hidden behind something (#397 blind review: the diamond sat on a
    // lantern's roof, its enemy behind it): neither its head nor its middle in sight.
    camera.camera.getWorldPosition(sightFrom);
    head.getWorldPosition(sightHead);
    (body?.getObjectByName('Spine') ?? body?.getObjectByName('Hips') ?? head).getWorldPosition(
      sightMiddle,
    );
    const covered = foeCovered(
      cameraWorld,
      sightProps,
      sightFrom,
      sightHead,
      sightMiddle,
      sightShapes,
    );
    setFoeMark({
      x: spot.x + foeSlide,
      y: spot.y - foeLift,
      covered,
    });
  };
  /**
   * A crew growl's sign this picture (#465): which way the threat lies in the view, whether it is on
   * the screen, and where the player's figure is. `CrewGrowlSign` draws it.
   */
  const growlThreatAt = new Vector3();
  const growlForward = new Vector3();
  const growlHead = new Vector3();
  const growlFeet = new Vector3();
  const growlSay = new GrowlSay();
  const placeGrowlSign = (local: { x: number; y: number; z: number } | null): void => {
    const { growl, rushAt } = chihuahuaStore.getState();
    const now = performance.now();
    const age = growl ? (now - growl.at) / 1000 : Infinity;
    const state = gameStore.getState();
    const self = state.localEntityId === null ? undefined : state.entities[state.localEntityId];
    if (!growl || age >= SAY_AGAIN || !local || self?.player?.downed) {
      return setGrowlSign(null);
    }
    const threatBody = views.get(growl.threat)?.character?.body;
    const threat = state.entities[growl.threat]?.transform;
    if (threatBody) threatBody.getWorldPosition(growlThreatAt);
    else if (threat) growlThreatAt.set(threat.x, threat.y, threat.z);
    else return setGrowlSign(null);
    const width = window.innerWidth;
    const height = window.innerHeight;
    camera.camera.getWorldDirection(growlForward);
    const forward = { x: growlForward.x, z: growlForward.z };
    const angle = viewAngle(forward, local, growlThreatAt);
    // The growl speaks once per threat (#482): its words only when `GrowlSay` says so; it keeps
    // watching the threat's side between growls.
    if (age >= GROWL_SIGN_SECONDS) {
      growlSay.watch(growl.threat, sectorOf(angle), now / 1000);
      return setGrowlSign(null);
    }
    if (
      !growlSay.say(
        growl.id,
        growl.threat,
        sectorOf(angle),
        now / 1000,
        rushAt === undefined ? -Infinity : rushAt / 1000,
      )
    )
      return setGrowlSign(null);
    // Seen: on the screen (its middle, in front of the camera) and not behind anything (the
    // diamond's sight test, #397). Then its body says where, and the arrow fades. On the screen but
    // hidden, the arrow stays (the supervisor's review).
    growlThreatAt.y += 0.8;
    growlThreatAt.project(camera.camera);
    let inView =
      growlThreatAt.z < 1 && Math.abs(growlThreatAt.x) < 0.92 && Math.abs(growlThreatAt.y) < 0.92;
    if (inView && threatBody) {
      const head = threatBody.getObjectByName('Head') ?? threatBody.getObjectByName('Hips');
      const middle = threatBody.getObjectByName('Spine') ?? threatBody.getObjectByName('Hips');
      if (head && middle) {
        camera.camera.getWorldPosition(sightFrom);
        head.getWorldPosition(sightHead);
        middle.getWorldPosition(sightMiddle);
        inView = !foeCovered(
          cameraWorld,
          sightProps,
          sightFrom,
          sightHead,
          sightMiddle,
          sightShapes,
        );
      }
    }
    const myBody = state.localEntityId === null ? null : views.get(state.localEntityId)?.character;
    const myHeadBone = myBody?.body.getObjectByName('Head');
    if (!myHeadBone) return setGrowlSign(null);
    myHeadBone.getWorldPosition(growlHead);
    growlFeet.set(local.x, local.y, local.z);
    const shape = playerShape(growlHead, growlFeet, camera.camera, width, height);
    if (!shape) return setGrowlSign(null);
    setGrowlSign({
      id: growl.id,
      name: growl.name,
      angle,
      heading: headingOf(forward),
      inView,
      // The edge arrows (#484) hold whom they fight out of the picture too: only they count.
      edgeArrow: edgeArrowFor(
        growl.threat,
        null,
        false,
        foesBehind.told,
        (place) => foeArrow(place) !== null,
      ),
      age,
      figure: {
        x: (shape.body.left + shape.body.right) / 2,
        top: shape.head.y - shape.head.r,
        bottom: shape.body.bottom,
      },
    });
  };
  /** The usable thing's ring and name card this frame, for edge markers to keep clear of. */
  let useBoxes: ScreenBox[] = [];
  const useViewHold = new UseViewHold();
  const placeInteractPrompt = (local: { x: number; y: number; z: number } | null): void => {
    const quiet = quietInFight(
      interactionStore.getState().prompt?.target ?? null,
      selectThreat(gameStore.getState()),
    );
    const width = window.innerWidth;
    const height = window.innerHeight;
    let player: ScreenRect | null = null;
    if (local) {
      playerBounds.x = local.x;
      playerBounds.y = local.y;
      playerBounds.z = local.z;
      player = projectBounds(playerBounds, camera.camera, width, height, playerRect);
    }
    setPlayerOnScreen(player);
    // #397 blind review of 6b8eaa8b, point 46: teammates on their feet, for the controls over them.
    setMatesOnScreen(
      standingOnScreen(width, height)
        .filter((_, i) => standingIsMate[i])
        .map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })),
    );
    // In a fight (#397 blind review, rule 1): Use only while its thing is in the free part of
    // the picture, and then a quiet ring on it and no name; otherwise no button and no ring.
    if (quiet) {
      const fightBounds = gathering?.targetBounds() ?? null;
      const fightRect =
        fightBounds && projectBounds(fightBounds, camera.camera, width, height, promptRect);
      const promptRef = interactionStore.getState().prompt?.target;
      const useTarget = promptRef ? `${promptRef.kind}:${promptRef.id}` : null;
      let inView = inFreeView(
        fightRect,
        [...touchButtonBoxes(), ...hudCardBoxes()],
        safeInsets(),
        width,
        height,
        useViewHold.margin(useTarget),
      );
      if (inView && fightBounds) {
        camera.camera.getWorldPosition(sightFrom);
        // Just over its top: a line to its middle would end inside the thing itself.
        useSight.set(fightBounds.x, fightBounds.y + fightBounds.height + 0.1, fightBounds.z);
        inView = !sightBlocked(cameraWorld, sightProps, sightFrom, useSight, sightShapes);
      }
      inView = useViewHold.update(useTarget, inView, performance.now());
      setUseOutOfView(!inView);
      setFightQuiet(true);
      useBoxes = [];
      // Kept in a fight out of view (the fire's fuel): its name beside the button, the last
      // resort; in view, the quiet ring alone.
      const fuelOnUse = !inView && fuelAction(interactionStore.getState().prompt?.act);
      setTagSpot(null, fuelOnUse);
      // Which way the fire lies, beside its name (must 8: no "Camp fire" with no fire in view).
      setUseWhere(
        fuelOnUse && fightBounds
          ? offViewOf(camera.camera, middleOf(fightBounds), width / height)
          : null,
      );
      setPlayerBox(player);
      // #397 rule 3: no ring for what Use does not offer in a fight.
      const { prompt: now, campfire } = interactionStore.getState();
      const offered = fightUse(now, campfire, selectFoeClose(gameStore.getState()));
      marker?.update(inView && offered ? fightBounds : null, performance.now(), false, true);
      if (DEBUG_HANDLES) {
        promptTargetOnScreen = fightRect ? { ...fightRect } : null;
        tagInput = null;
      }
      heldTarget = interactionStore.getState().prompt?.target ?? null;
      return;
    }
    setUseOutOfView(false);
    setFightQuiet(false);
    useViewHold.reset();
    let bounds = gathering?.targetBounds() ?? null;
    // A downed teammate (#397 must 1): the card points at the body as drawn, its chest; with the
    // chest cut off by the edge or covered by someone standing, Use names them, with no tail.
    let downedUnseen = false;
    const aimed = interactionStore.getState().prompt?.target ?? null;
    // The ring round a downed teammate surrounds their drawn body (#397 rule 2): an oval fitted to
    // it, while the tag still points at the chest.
    let ringBounds: (TargetBounds & { oval?: TargetOval }) | null = null;
    if (bounds && aimed?.kind === 'DOWNED_PLAYER') {
      const body = downedBody(aimed.id);
      const ground = downedOval(aimed.id);
      if (body && ground) {
        const { along, across } = ground;
        const oval = {
          dx: body.dx,
          dz: body.dz,
          along: along - RING_OUT,
          across: across - RING_OUT,
        };
        ringBounds = {
          ...bounds,
          x: body.x,
          z: body.z,
          // The circle round the oval, for what reads `radius`; `projectRing` draws the oval.
          radius: Math.max(oval.along, oval.across),
          shape: undefined,
          oval,
        };
      }
    }
    if (bounds && aimed?.kind === 'DOWNED_PLAYER') {
      const chest = downedChest(aimed.id);
      if (chest) {
        Object.assign(downedBounds, bounds, {
          x: chest.x,
          y: chest.y,
          z: chest.z,
          shape: undefined,
        });
        bounds = downedBounds;
        chestScreen.set(chest.x, chest.y + 0.25, chest.z).project(camera.camera);
      }
      const onScreen =
        chest && chestScreen.z <= 1
          ? { x: (chestScreen.x + 1) * 0.5 * width, y: (1 - chestScreen.y) * 0.5 * height }
          : null;
      downedUnseen =
        downedTagAim(onScreen, width, height, [player, ...standingOnScreen(width, height)]) ===
        'ON_USE';
    }
    const rect =
      bounds && projectBounds(bounds, camera.camera, width, height, promptRect, drawnTops);
    const layout = {
      width,
      height,
      crosshairY: ((1 - camera.crosshairNdcY) / 2) * height,
      portrait: height > width && coarse.matches,
      touch: inputModeStore.getState().mode === 'TOUCH',
      // The touch buttons, and the HUD's cards (#393: in a fight a name slid under the health card).
      keepClear: [...touchButtonBoxes(), ...hudCardBoxes()],
      player,
      safe: safeInsets(),
      ring: rect && bounds ? projectRing(ringBounds ?? bounds, width, height) : null,
      drawn: rect ? drawnTops : null,
      thumbsTop: stickTop(),
    };
    // Nor across anyone else standing at it (point 6 of the #397 follow-up: the cooler, from behind).
    const ringOverPlayer =
      ringMeetsPlayer(layout.ring, player) ||
      (layout.ring !== null && ringMeetsBodies(layout.ring, standingOnScreen(width, height)));
    const spot = placeTag(rect, layout, tagSize(), tagKind);
    tagKind = spot?.kind ?? null;
    // Held steady (#296 round 4 review): no flicker between the tag and the name on Use.
    const target = interactionStore.getState().prompt?.target ?? null;
    const newTarget = !(
      target === heldTarget ||
      (target !== null && heldTarget !== null && sameRef(target, heldTarget))
    );
    heldTarget = target;
    const held = holdTag(tagHold, spot, newTarget, performance.now());
    // Drawn under the controls too, the same both ways up (#397 review): they give way over it.
    // (But not through the wall of a building: what is beyond it is in no picture.)
    const walled = Boolean(local && bounds && trial?.walled(local, bounds));
    const ringDrawn = Boolean(rect && bounds) && !walled;
    // A character the camera has faded (#397): Use names them, no tag over the see-through body.
    // A craft's id names its job, not an entity.
    const body = target && target.kind !== 'CRAFT' ? views.get(target.id)?.character : undefined;
    // A downed teammate is named by REVIVE itself and the row at the top (#397 rule 2): no tag over
    // the body as well (three names for one teammate).
    const shown = tagForSeen(
      held,
      ringDrawn,
      (body?.opacity ?? 1) < SEEN_OPACITY || downedUnseen || target?.kind === 'DOWNED_PLAYER',
    );
    setTagSpot(shown.spot, shown.nameOnUse);
    // The name on Use with its thing out of the picture: which way it lies (must 8).
    setUseWhere(
      shown.nameOnUse && !rect && bounds
        ? offViewOf(camera.camera, middleOf(bounds), width / height)
        : null,
    );
    setPlayerBox(player);
    // The ring stays on the object with or without a tag (#296 round 4: with none, the Use button
    // names it), while the object is on screen.
    // A downed teammate has one mark, the pink ring under the body (or its outline): never Use's
    // own ring as well (#397 review of the e9d2993c set: orange inside pink, or drawn across).
    marker?.setView?.(ringEye(), ringFocal());
    marker?.update(
      ringDrawn && target?.kind !== 'DOWNED_PLAYER' ? (ringBounds ?? bounds) : null,
      performance.now(),
      ringOverPlayer,
    );
    useRingAt =
      ringDrawn && bounds && target?.kind !== 'DOWNED_PLAYER' ? { x: bounds.x, z: bounds.z } : null;
    // #397 blind review, rule 2: edge markers keep their 24 px from this ring and name card.
    useBoxes = [];
    const r = layout.ring;
    const ringBox =
      ringDrawn && r && r.rx !== undefined && r.ry !== undefined
        ? { left: r.x - r.rx, top: r.y - r.ry, right: r.x + r.rx, bottom: r.y + r.ry }
        : null;
    if (ringBox) useBoxes.push(ringBox);
    setNamedRingBox(ringBox);
    if (held.spot)
      useBoxes.push({
        left: held.spot.left,
        top: held.spot.top,
        right: held.spot.left + held.spot.width,
        bottom: held.spot.top + held.spot.height,
      });
    if (DEBUG_HANDLES) {
      promptTargetOnScreen = rect ? { ...rect } : null;
      // With the box the tag keeps off the thing (the end-to-end tests check against it).
      tagInput = {
        rect: rect && { ...rect },
        layout,
        size: tagSize(),
        spot,
        keepOff: rect && tagKeepOff(rect, layout),
        toRing: !!rect && tipToRing(rect, layout.ring),
      };
    }
  };
  /**
   * The touch buttons' and the stick's boxes, for the prompt to keep clear of (#296). They move only with the
   * viewport, the touch settings and the weapon in hand, so they are read at most once a second
   * (and on a resize or a swap), not every frame.
   */
  let buttonBoxes: ScreenRect[] = [];
  let buttonBoxesAt = -Infinity;
  let buttonBoxesSize = '';
  /** The HUD's cards (`data-keep-clear`): health, the clock, the top buttons, the guide line. */
  let hudBoxes: readonly ScreenRect[] = [];
  let hudBoxesAt = -Infinity;
  const hudCardBoxes = (): readonly ScreenRect[] => {
    const now = performance.now();
    if (now - hudBoxesAt < HUD_BOXES_MS) return hudBoxes;
    hudBoxesAt = now;
    hudBoxes = Array.from(document.querySelectorAll<HTMLElement>('[data-keep-clear]'), (el) =>
      el.getBoundingClientRect(),
    )
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
    return hudBoxes;
  };
  /** The top buttons' row (backpack, MENU): a card for placement, a control for markers. */
  const topButtonBoxes = (): readonly ScreenRect[] =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-keep-clear-control]'), (el) =>
      el.getBoundingClientRect(),
    ).map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
  const sameRect = (a: ScreenRect, b: ScreenRect): boolean =>
    Math.abs(a.left - b.left) < 0.5 &&
    Math.abs(a.top - b.top) < 0.5 &&
    Math.abs(a.right - b.right) < 0.5 &&
    Math.abs(a.bottom - b.bottom) < 0.5;
  // The top of the thumbs' row: the stick's drawn top (upright, no tag goes below it).
  const stickTop = (): number | null => {
    const el = document.querySelector<HTMLElement>('[data-testid="touch-stick"]');
    return el ? el.getBoundingClientRect().top : null;
  };
  const touchButtonBoxes = (): readonly ScreenRect[] => {
    const now = performance.now();
    // Armed and unarmed have their own places (#296 round 4), and buttons show and hide with the
    // fight, so the key holds which layout is up and how many buttons show.
    const hand = touchSettingsStore.getState().leftHanded ? 'L' : 'R';
    const corner =
      document.querySelector<HTMLElement>('[data-touch-button="attack"]')?.dataset.primary ?? '';
    const drawn = (el: HTMLElement): boolean =>
      el.dataset.visible === 'true' || Number(getComputedStyle(el).opacity) > 0;
    const shown = Array.from(document.querySelectorAll<HTMLElement>('[data-touch-button]'), (el) =>
      drawn(el) ? '1' : '0',
    ).join('');
    const size = `${window.innerWidth}x${window.innerHeight}:${hand}:${corner}:${shown}`;
    if (now - buttonBoxesAt < 1000 && size === buttonBoxesSize) return buttonBoxes;
    buttonBoxesAt = now;
    buttonBoxesSize = size;
    // The buttons on screen and the stick's drawn ring (round 4 review: a tag for something at
    // the feet sat across it). Not a hidden button whose spot still takes a press (Block, calm):
    // nothing is drawn there, and on touch the tag lets presses through to it (#296 round 7: with
    // Block in the one column, its hidden spot beside the ring sent a long name between the thumbs).
    // Round 9: and a button drawn dim though it takes no press (Use while the player is down)
    // is still drawn there, so it counts too.
    buttonBoxes = Array.from(
      document.querySelectorAll<HTMLElement>('[data-touch-button], [data-testid="touch-stick"]'),
    )
      .filter((el) => el.dataset.touchButton === undefined || drawn(el))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
    return buttonBoxes;
  };
  // End-to-end tests check the prompt against where its target is drawn (#296).
  let promptTargetOnScreen: ScreenRect | null = null;
  let tagInput: unknown = null;
  if (DEBUG_HANDLES && typeof window !== 'undefined')
    Object.assign(window, {
      __FCH_PROMPT_TARGET__: () => promptTargetOnScreen,
      __FCH_TAG_INPUT__: () => tagInput,
    });

  /** Ping markers and aiming (#87). */
  let pings: ScenePings | null = null;
  let session: GameSession | null = null;
  let input: PlayerInput | null = null;
  let stopResize = () => {};
  let stopRestore = () => {};
  let rigs: LoadedPlayerRigs | null = null;
  // Whether the bodies are chosen (the new people, #326): until then a view made for someone who
  // appears while loading (a start at night) got the player's old body (combat lane, #393).
  let bodiesReady = false;
  /** The shared camp stash's crate (#38), placed from the authority's stash events. */
  let stash: CampStashView | null = null;
  // True from the moment the load asks for the lantern and rigs, so `unload` releases only what
  // this scene acquired (a failed load unloads itself).
  let holdsAssets = false;
  // A context restore empties the far trees' baked billboards (render targets). They are baked
  // again once the bark and card textures have their pixels back (#177). A restore while the
  // vegetation is still being built leaves `impostorsLost` set for the load to finish.
  let impostorsLost = false;
  let restoring: Promise<void> = Promise.resolve();
  // While single player is paused the world is drawn once and the picture kept (#354).
  const still = new StillFrame();
  const settingsChanged = changedSince<unknown>();
  const gameChanged = changedSince<unknown>();
  let stopRedraws = () => {};
  const onVisible = () => {
    if (document.visibilityState === 'visible') still.invalidate();
  };
  const onRestored = () => {
    still.invalidate();
    impostorsLost = true;
    // Redrawn again once the textures and impostors are back, for a paused game's held picture.
    restoring = restoreTextures(() => loadTexturePixels())
      .then(rebakeIfLost)
      .then(() => still.invalidate());
  };
  /** Whether the local player is down, as the authority last said (#393: the camera's view). */
  function localDowned(): boolean {
    const { localEntityId, entities } = gameStore.getState();
    return localEntityId !== null && !!entities[localEntityId]?.player?.downed;
  }

  function rebakeIfLost() {
    if (!impostorsLost || !vegetation) return;
    impostorsLost = false;
    vegetation.rebakeImpostors();
  }
  // Watches the WebGL context while a load runs (#177); see `load` below.
  let gpu: ContextGuard | null = null;
  // Between the load's steps: let the browser run, then wait out a lost context, so nothing
  // (terrain, impostor bakes, the post stack, the warm-up) is built against a dead one.
  const step = async () => {
    await yieldToMain();
    await gpu?.live();
  };
  let atmosphere: Atmosphere | null = null;
  /** The sky's day/night phase from the authority (#29). */
  let skyFollow: SkyFollow | null = null;
  // Scenery between the camera and the local player is cut away so they always show (#254).
  const occluders = new OccluderFade();
  /** The small props that fade as one piece. */
  const wholes: WholeOccluder[] = [];
  const wholeOccluder = (root: Object3D) => {
    const w = new WholeOccluder(root);
    wholes.push(w);
    return w;
  };
  /** The camera's look direction for the fade's crosshair window, reused every frame. */
  const lookScratch = new Vector3();
  const chestScratch = new Vector3();
  const ownScratch = new Vector3();
  const headScratch = new Vector3();
  const hipsScratch = new Vector3();
  const faceScratch = new Vector3();
  // Campfire, flashlights and lanterns under the preset's light budget (#28).
  let lighting: SceneLighting | null = null;
  let campfire: CampfireView | null = null;
  let campfireMapsHeld = false;
  let fire: PointSource | null = null;
  // Each player's flashlight, by view (the drawer's arrays stay the one list of players).
  // Combat presentation (#40): sparks, blood, gore and impact feel from the authority's events.
  let combat: CombatPresenter | null = null;
  let stopCombatEvents = () => {};
  // The sim's camp fire (#52), when the game simulates one (`?campfire=on`): the drawn fire
  // follows it. Otherwise it never hears of one and the look's fire burns as before.
  const simFire = new SimFireFollower(() => interactionStore.getState().campfire);
  let stopFireEvents = () => {};
  const fighters = new Map<EntityId, DrawnFighter>();
  /** How far each enemy has faded out of the view. */
  const openings = new WeakMap<object, EnemyOpening>();
  let gores: GoreLookup | null = null;
  const reducedMotion =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const held = new Map<
    PlayerView,
    { readonly id: EntityId; readonly flashlight: PlayerFlashlight; readonly hand: HeldItem }
  >();
  // What players hold in the main hand (#310), and the models for it.
  let heldModels: HeldModels | null = null;
  const handsWarm: HeldItem[] = [];
  /** Show what an entity has equipped, in the hand that strikes; the flashlight is always in the left. */
  const showHeld = (view: PlayerView) => {
    const h = held.get(view);
    if (!h) return;
    h.hand.show(view.character?.body, session?.mirror.get(h.id)?.player?.equipment?.MAIN_HAND);
    view.character?.setWeaponLength(h.hand.length);
  };
  /** Show what an entity wears (#155): the clothes made for the new bodies, by its items' models. */
  const showWorn = (view: PlayerView) => {
    const h = held.get(view);
    if (!h || !people || !view.character) return;
    const { equipment } = session?.mirror.get(h.id)?.player ?? {};
    people.wardrobe.wear(view.character.body, wornModels(gameContent(), equipment), (o) => {
      castPointShadows(o);
      atmosphere?.applyTo(o);
    });
  };
  // Every flashlight is drawn as the sim has it (#375); the local one shows a press at once.
  const localFlashlight = new FlashlightSwitch();
  // A light running low falters before it dies (#380): its low line is content's.
  const falter = new FlashlightFalter((id) => gameContent().get(LightType, id)?.low?.secondsLeft);
  const simLightOn = (id: EntityId | undefined) =>
    id === undefined ? undefined : session?.mirror.get(id)?.player?.light?.on;
  // Review captures (debug builds): effect time still to show once the game is held.
  let holdAdvance = 0;
  let shotCamera: PerspectiveCamera | undefined;
  /**
   * Hold the game (`__FCH_HOLD__`, the single-player authority paused) once the review capture's
   * cue (`__FCH_HOLD_ON__`) is met: an effect can live a fraction of a second, shorter than a
   * frame takes on the CPU rasterizer, so only the game itself can catch it.
   */
  const checkHoldCue = () => {
    const w = window as { __FCH_HOLD_ON__?: HoldCue | null; __FCH_HOLD__?: boolean };
    const cue = w.__FCH_HOLD_ON__;
    if (!cue || !combat || !session || w.__FCH_HOLD__ === true) return;
    const value =
      cue.bled !== undefined
        ? combat.bledCount(cue.bled as EntityId)
        : cue.stat !== undefined
          ? combat.stats[cue.stat]
          : -Infinity;
    if (!(value > cue.above)) return;
    w.__FCH_HOLD__ = true;
    w.__FCH_HOLD_ON__ = null;
    holdAdvance = cue.advance ?? 0;
    session.setPaused(true);
  };
  // The warm-up's faded stand-ins' flashlights (kept so their programs stay compiled).
  const heldWarm: FlashlightHold[] = [];
  let prevButtons = 0;
  let walking = false;
  /** Where the local player was drawn last frame (the look trial steers by it, #315). */
  let walkedTo: { x: number; z: number } | null = null;
  let time = 0;
  const aim = new Vector3();
  const aimPoint = new Vector3();
  // The point the crosshair is on (#273), where the local beam and the aim sent to the authority
  // are pointed; and how far the sent pitch is from the look pitch to reach it (0 on a landscape
  // screen, where the aim is the look as before).
  const crosshairDir = new Vector3();
  /** Where the camera would be if it had not to look over anything (`LookTrial.rise`). */
  const unlifted = new Vector3();
  const crosshairAt = new Vector3();
  let aimPitchOffset = 0;
  /** The look's yaw the last frame was drawn with. */
  let drawnYaw = 0;
  // The height the authority casts the local player's light from (the light's content
  // definition, by the id the roster gives), cached by id.
  let lightHeightFor: { sourceId: string; height: number } | null = null;
  const localLightHeight = (): number => {
    const id = session?.welcome?.entityId;
    const sourceId =
      id === undefined ? undefined : session?.mirror.get(id)?.player?.light?.sourceId;
    if (!sourceId) return FALLBACK_LIGHT_HEIGHT;
    if (lightHeightFor?.sourceId !== sourceId) {
      const height = gameContent().get(LightType, sourceId)?.height ?? FALLBACK_LIGHT_HEIGHT;
      lightHeightFor = { sourceId, height };
    }
    return lightHeightFor.height;
  };
  // The benchmark's camera and extra load (#156); null in normal play.
  let director: SceneDirector | null = null;
  // The speed test (#412) draws without the post stack, or with the simulation paused.
  let postOff = false;
  let simulationOff = false;
  // Native resolution, dropping only while frames miss the budget. `?dynres=0` pins it at native,
  // for captures; `?dynres=0.6` pins that render scale, to measure its cost.
  const pinned = Number(new URLSearchParams(pageSearch()).get('dynres') ?? Number.NaN);
  const dynres = Number.isFinite(pinned)
    ? null
    : new DynamicResolution(quality.minRenderScale, touchPrimary() ? TOUCH_TARGET_FPS : 60);
  if (pinned > 0) renderer.setDynamicScale(Math.min(1, pinned));
  const clock = new TickClock(SERVER_TICK_HZ);
  let firstFrameDrawn = false;
  /** The first frame the player could move: input read, the loading screen gone (#412's card). */
  let canMove = false;
  // Asked each frame after the first whether the GPU has caught up with it (#353).
  let caughtUp: GpuCaughtUp | null = null;
  // The kinds the warm-up frame did not draw, drawn one a frame from the melt on (#353).
  let warmQueue: PipelineWarmQueue | null = null;
  let lastFrameAt = 0;
  let lastFrameMs = 0;
  let queueRecord: PipelineWarmQueue['done'] | null = null;
  let inputOpen = false;

  // A soft shadow under every figure's feet, in any light (#198): one pooled draw.
  let shadows: ContactShadows | null = null;
  const footprint: Footprint = { x: 0, z: 0, ground: 0, radius: 0, height: 0 };
  // The drawn terrain under a point, so drawn feet meet it (#198). NaN before the world loads.
  const groundAt = (x: number, z: number): number =>
    trial ? trial.floorAt(x, z) : world ? world.surfaceAt(x, z) : Number.NaN;

  let meleeFor = 0;
  /** The dodge just asked for goes round someone: the view comes round to the left (1) or right (-1). */
  let roundThem: 1 | -1 | 0 = 0;
  /** Who they are trading blows with (where they stand), or null. */
  let fought: { x: number; y: number; z: number } | null = null;
  let foughtId: EntityId | null = null;
  /** Who struck at them last, and how long that counts yet (s). */
  let strikerId: EntityId | null = null;
  let strikerFor = 0;
  /** Keeps them on the screen: the view turns after them when a dodge would lose them. */
  const framing = new FightFraming();
  /** #484: it stands still in a fight. `?fightcam=old`: as it was, to compare. */
  const calm = !(DEBUG_HANDLES && new URLSearchParams(location.search).get('fightcam') === 'old');
  const stays = new FightStill();
  cameraInput.still = calm;
  const framingView: FramingView = {
    depth: 1,
    side: 0,
    halfWidth: 1,
    lens: 0,
    buttons: 1,
    clear: 1,
  };
  const fightView = new FightView();
  /** How far the view turned by itself in this frame (rad): for measuring. */
  let turnedBy = 0;
  const trading = new Trading<EntityId>();
  /** Whom the picture makes room for: the nearest, whoever they strike at, and the next. */
  const nearest = new Trading<EntityId>();
  const next = new Trading<EntityId>();
  /** How tall someone is (m), if their kind says so. */
  const tallness = (id: EntityId | null): number | undefined =>
    id === null ? undefined : session?.mirror.get(id)?.combat?.body?.height;
  /** The camera steps aside for this one, where they are drawn (`ClearSide`). */
  function stepRound(f: DrawnFighter, tall: number): void {
    const { character } = f;
    if (!character?.chestAt(chestScratch) || !character.headAt(headScratch)) return;
    camera.clear.add(
      chestScratch,
      headScratch.y + HEAD_OVER,
      (HALF_TRUNK * Math.max(PLAYER_HEIGHT, tall)) / PLAYER_HEIGHT,
    );
  }
  /**
   * Whether the camera takes its fighting view. Notes who the player trades blows with: swinging or
   * dodging with someone near, and for a moment after.
   */
  function fighting(at: { x: number; z: number }, dt: number): boolean {
    const me = session?.welcome?.entityId;
    meleeFor = Math.max(0, meleeFor - dt);
    if (meleeFor === 0 || (foughtId !== null && (fighters.get(foughtId)?.defeated ?? true))) {
      fought = null;
      foughtId = null;
    }
    const dodging = session?.prediction?.state.combat.action === 'DODGE';
    const swinging =
      !dodging && me !== undefined && (fighters.get(me)?.character?.swinging ?? false);
    if (framing.watch(dodging, swinging, calm ? 0 : roundThem)) {
      framing.gentle = reducedMotion?.matches === true;
      roundThem = 0;
    }
    // However far a dodge goes, it is still the same fight.
    if (dodging && fought) meleeFor = MELEE_LINGER;
    const looking = swinging || (dodging && !fought);
    trading.begin();
    const [first, second] = [nearest.with, next.with];
    nearest.begin();
    let near = Infinity;
    const { group } = framing;
    // Whom a blow is aimed at, not whoever stands nearest: that one has to be seen too.
    const own = me === undefined ? undefined : fighters.get(me)?.character;
    const aimed = swinging ? own?.aimedAt : undefined;
    group.begin(dt);
    stays.begin();
    strikerFor = Math.max(0, strikerFor - dt);
    if (strikerFor === 0) strikerId = null;
    if (me !== undefined && fighters.has(me))
      for (const f of fighters.values()) {
        if (f.id === me || f.defeated) continue;
        const entity = session?.mirror.get(f.id);
        const kind = entity?.kind;
        if (kind === 'PLAYER') continue;
        const p = f.root.position;
        const off = (p.x - at.x) ** 2 + (p.z - at.z) ** 2;
        if (kind === 'ENEMY') {
          near = Math.min(near, off);
          nearest.see(f.id, Math.sqrt(off), FIGHT_NEAR, first);
          const action = entity?.combat?.action;
          const strikes = action === 'LIGHT_ATTACK' || action === 'HEAVY_ATTACK';
          // (Those who do neither count only in a fight: nobody turns to who merely walks by.)
          if (strikes && off < MELEE_RANGE ** 2) {
            strikerId = f.id;
            strikerFor = STRUCK_FOR;
          }
          // Who struck at them is a foe as well, if they never struck back; but with the stick pushed the
          // view does not come right round for that one, or ahead would lead back to them.
          const foe = f.id === foughtId || (f.id === strikerId && !walking);
          // (One who does nothing yet is in the picture all the same: then it stays.)
          if (off < MELEE_RANGE ** 2 || strikes || fought || foe)
            stays.see(
              p.x - at.x,
              p.z - at.z,
              strikes || fought || foe ? (strikes ? 2 : 0) + (foe ? 1 : 0) : -1,
              f.id,
              f.id === aimed,
            );
          if (off < ROUND * ROUND)
            group.see(f.id, p, tallness(f.id) ?? 0, f.id === foughtId, strikes, f.id === aimed);
        }
        if (looking) trading.see(f.id, Math.sqrt(off), MELEE_RANGE, foughtId);
      }
    // Out of a dodge they fight whom it went round, whoever else is nearer: the view turns by the
    // side that one went by.
    if (trading.with !== null && framing.past && fought) meleeFor = MELEE_LINGER;
    else if (trading.with !== null) {
      // That one is down, and with them the side to turn by.
      if (framing.past) framing.take();
      fight(trading.with);
    }
    const facing = framing.past && foughtId !== null ? foughtId : nearest.with;
    next.begin();
    if (facing !== null)
      for (const f of fighters.values()) {
        if (f.id === facing || f.defeated || session?.mirror.get(f.id)?.kind !== 'ENEMY') continue;
        const p = f.root.position;
        const off = Math.hypot(p.x - at.x, p.z - at.z) - group.pull(f.id);
        next.see(f.id, off, FIGHT_NEAR, second);
      }
    // Whoever strikes is to be seen before whoever is nearest.
    let front = facing;
    let behind = next.with;
    if (!framing.past && facing !== null && behind !== null && group.goesBefore(behind, facing)) {
      front = behind;
      behind = facing;
    }
    cameraInput.foe = front === null ? null : fighters.get(front)?.root.position;
    cameraInput.other = behind === null ? null : fighters.get(behind)?.root.position;
    cameraInput.foeTall = tallness(front);
    cameraInput.otherTall = tallness(behind);
    const leaving =
      framing.leaving(framingView.buttons) && !swinging && !dodging && near > CHASED * CHASED;
    fightView.update(
      leaving ? Infinity : Math.sqrt(near),
      !leaving && meleeFor > 0,
      swinging,
      dodging,
      dt,
    );
    cameraInput.striking = swinging || session?.prediction?.swingAhead === true;
    cameraInput.sprinting = !dodging && !swinging && session?.prediction?.state.mode === 'SPRINT';
    cameraInput.past = inputModeStore.getState().mode === 'TOUCH' ? framing.passed : 0;
    return fightView.fighting;
  }

  /** The way to the enemy a dodge has just gone round, for an attack out of it; else NaN. */
  function dodgedYaw(): number {
    const at = session?.prediction?.state;
    if (!at || !fought || !framing.past || inputModeStore.getState().mode !== 'TOUCH')
      return Number.NaN;
    const [dx, dz] = [fought.x - at.x, fought.z - at.z];
    return dx * dx + dz * dz < MELEE_RANGE ** 2 ? Math.atan2(-dx, -dz) : Number.NaN;
  }

  /** The one the player trades blows with from now on. */
  function fight(id: EntityId): void {
    const f = fighters.get(id);
    if (!f) return;
    meleeFor = MELEE_LINGER;
    fought = f.root.position;
    foughtId = id;
  }

  /** Where everyone `id` could hit is drawn (one list, reused: this runs every frame of a swing). */
  type FoeSeen = AimTarget & { id: EntityId; trunk: Trunk | null; soon?: { x: number; z: number } };
  const foes: FoeSeen[] = [];
  const spare: { -readonly [K in keyof FoeSeen]: FoeSeen[K] }[] = [];
  /** Where the authority has the local player, at the moment everyone else is drawn at. */
  const truth = { x: 0, y: 0, z: 0, yaw: 0 };
  function foesOf(id: EntityId): readonly FoeSeen[] {
    foes.length = 0;
    const me = session?.welcome?.entityId;
    const kind = session?.mirror.get(id)?.kind;
    // (They are drawn in this order.)
    let behind = false;
    for (const f of fighters.values()) {
      const entity = session?.mirror.get(f.id);
      behind ||= f.id === id;
      if (f.id === id || f.defeated || entity?.kind === kind) continue;
      const at = f.root.position;
      const body = entity?.combat?.body;
      const foe = (spare[foes.length] ??= {
        id: f.id,
        x: 0,
        y: 0,
        z: 0,
        radius: undefined,
        height: undefined,
        reeling: false,
        trunk: null,
        truth: null,
        velocity: undefined,
        behind: false,
      });
      foe.id = f.id;
      foe.x = at.x;
      foe.y = at.y;
      foe.z = at.z;
      foe.radius = body?.radius;
      foe.height = body?.height;
      foe.reeling = entity?.combat?.action === 'STAGGER';
      foe.trunk = f.character?.trunk ?? null;
      foe.velocity = entity?.velocity;
      foe.behind = behind;
      foe.truth = f.id === me && session?.transformInto(f.id, truth) ? truth : null;
      const own = id === me ? fighters.get(id) : undefined;
      const mine = own?.root.position;
      if (mine)
        foe.truth = runsIn(
          mine,
          entity?.transform,
          entity?.velocity,
          (foe.soon ??= { x: 0, z: 0 }),
          own?.character?.windsUp,
        );
      foes.push(foe);
    }
    return foes;
  }

  function syncViews({ added, removed }: MirrorChanges) {
    gathering?.sync({ added, removed });
    for (const id of removed) wilds.remove(id)?.dispose();
    for (const id of removed) {
      const view = views.remove(id);
      if (!view) continue;
      held.get(view)?.flashlight.dispose();
      held.get(view)?.hand.dispose();
      held.delete(view);
      fighters.delete(id);
      combat?.forget(id);
      view.dispose();
    }
    // Views wait for the rig and the bodies; load() syncs every entity once they are ready.
    if (!rigs || !bodiesReady) return;
    for (const id of added) {
      const entity = session?.mirror.get(id);
      if (!entity || views.has(id) || wilds.has(id)) continue;
      if (entity.kind === 'CHIHUAHUA') {
        dogView(id);
        continue;
      }
      // Players, and any other fighter (drawn as a stand-in until creatures have models, #44).
      const isPlayer = entity.kind === 'PLAYER';
      if (!isPlayer && !entity.combat) continue;
      const view = new PlayerView(isPlayer ? rigs : (people?.hollowed ?? rigs));
      followPeople?.(view);
      view.groundAt = groundAt;
      view.seenFrom = camera.camera.position;
      view.bodiesNear = () => foesOf(id);
      if (!isPlayer) view.waits = id;
      view.swingAim = (strike, closing, keep) =>
        aimStrike(
          strike,
          view.root.position,
          view.root.rotation.y,
          foesOf(id),
          session?.mirror.get(id)?.combat?.body?.height,
          closing,
          keep,
        );
      view.setAppearance(
        isPlayer ? (entity.player?.appearance ?? DEFAULT_APPEARANCE) : HOLLOWED_STAND_IN,
      );
      // A stand-in is as tall as what it stands in for.
      if (!isPlayer && entity.combat?.body)
        view.root.scale.setScalar(entity.combat.body.height / PLAYER_HEIGHT);
      if (!isPlayer) view.character?.useClaws();
      view.root.traverse((o) => {
        o.castShadow = true;
        o.receiveShadow = true;
      });
      // Every player holds a flashlight; only the local one casts shadows. It goes in the hand
      // before the fog is applied, so the model shares the fogged program the warm-up compiled.
      if (lighting && heldModels && isPlayer) {
        const flashlight = new PlayerFlashlight(lighting, id === session?.welcome?.entityId);
        const hand = new HeldItem(heldModels, (o) => {
          castPointShadows(o);
          atmosphere?.applyTo(o);
        });
        held.set(view, { id, flashlight, hand });
        showHeld(view);
        showWorn(view);
        flashlight.attach(view.root);
      }
      castPointShadows(view.root);
      atmosphere?.applyTo(view.root);
      scene.add(view.root);
      views.add(id, view);
      if (gores) fighters.set(id, new DrawnFighter(id, view, (i) => session?.mirror.get(i), gores));
    }
  }

  /**
   * Build the programs `model` needs as it is, for the target the scene is drawn into. A mesh on
   * no layer is never drawn, so its materials are left out, as the warm-up leaves them out: three's
   * `compile` takes hidden meshes too, and the old body under a new one (#326, `putAway`) cost the
   * first enemy in view 21 programs nobody draws (build 5).
   */
  const buildPrograms = (model: Object3D) => {
    if (!atmosphere) return;
    const previous = renderer.three.getRenderTarget();
    renderer.three.setRenderTarget(atmosphere.post.sceneTarget);
    const never: { mesh: Mesh; material: Mesh['material'] }[] = [];
    model.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || mesh.layers.mask !== 0) return;
      never.push({ mesh, material: mesh.material });
      mesh.material = [];
    });
    try {
      renderer.three.compile(model, camera.camera, scene);
    } finally {
      for (const { mesh, material } of never) mesh.material = material;
      renderer.three.setRenderTarget(previous);
    }
  };

  const game: ClientScene = {
    id: 'GAME',
    pointer: 'WORLD',
    async load(params = {}) {
      gameLoadMark('load-start');
      const launch = params.attach === true ? null : parseGameLaunch(params);
      // Single player's seed is known before it connects: the world worker starts building the
      // world now, while the sim worker generates the same world for the authority (#161).
      const early: { seed: string; world: Promise<LoadedWorld> } | null =
        launch?.mode === 'SINGLE_PLAYER'
          ? {
              seed: SINGLE_PLAYER_SEED,
              world: loadClientWorld(SINGLE_PLAYER_SEED, undefined, trialStamp(pageSearch())),
            }
          : null;
      early?.world.catch(() => undefined); // awaited below; a failed connect drops it
      // Connect first: if it fails, nothing else has been allocated yet. A multiplayer game
      // arrives already connected from the lobby (`attach`); single player connects here.
      if (!launch) {
        session = activeGame();
        if (!session) throw new TransportError('DISCONNECTED');
      } else {
        session = await openGame(launch, playerProfile(params));
      }
      gameLoadMark('connected');
      session.onChange(syncViews);
      session.onDisconnect((error) => leaveGame(error.playerMessage));
      // Predict the local player with the sim's own movement code (same collision world).
      const { Predictor, PhysicsWorld, initSim } = await import('@fch/sim');
      await initSim({ wasm: rapierModule() });
      gameLoadMark('sim-ready');
      // The world comes from the seed in WELCOME: the same one the authority collides with. The
      // world worker builds it (and the terrain's buffers and the texture pixels) off the main
      // thread and transfers it here.
      const seed = session.welcome?.seed;
      if (seed === undefined) throw new TransportError('DISCONNECTED');
      const {
        world: seedWorld,
        terrain: terrainMesh,
        textures,
      } = await (early?.seed === seed ? early.world : loadClientWorld(seed));
      provideTexturePixels(textures);
      // A test launch may ask for a trunk to crawl under (#333); the authority adds the same one.
      const spawn = launch && wantsTestSpawn(pageSearch());
      const worldData =
        spawn === 'low'
          ? withLowLog(seedWorld)
          : spawn === 'hide'
            ? withHideLog(seedWorld)
            : seedWorld;
      gameLoadMark('worldgen');
      await painted();
      const staticWorld = worldColliders(worldData);
      // The camera collides with its own world, built here behind the loading screen: the same
      // static data without the tree trunks, which it passes through (#277, ADR 0060).
      cameraWorld = new CameraWorld(PhysicsWorld, staticWorld);
      cameraCollider.attach(cameraWorld);
      // The predictor itself, not a hand-written stand-in for it: one that left out
      // `setEquipment` had every armed swing predicted with bare-hand timings (#310).
      const deepWaterAt = (x: number, z: number) => water?.waterAt(x, z)?.deep ?? false;
      session.enablePrediction((spawn) => {
        const downedRules = session?.welcome?.downedRules ?? false;
        return new Predictor(
          {
            staticWorld,
            deepWaterAt,
            downedRules,
            resourceNodes: worldData.resourceNodes,
            spentNodes: () => interactionStore.getState().depleted,
          },
          spawn,
        );
      });
      if (DEBUG_HANDLES)
        Object.assign(window, {
          __FCH_SESSION__: session,
          // The crew's client state, and a way to feed it events (#465: stills of the growl's sign
          // for a chosen direction, the clock held so page and picture agree). Debug builds only.
          __FCH_CHIHUAHUA__: { state: chihuahuaStore.getState, feed: receiveChihuahuaEvents },
          // Every drawn player's movement mode, how far its lowest sole is off the ground (#198),
          // and whether its gait has a foot planted (#253: false in a run's flight), all as drawn
          // last frame. The mode is the drawn one: a snapshot that arrived since then is not on
          // screen yet (a figure still drawn mid-fall must not count as walking).
          __FCH_FIGURES__: () =>
            [...held].map(([view, h]) => ({
              local: h.id === session?.welcome?.entityId,
              mode: view.character?.mode ?? null,
              clearance: view.character?.groundClearance() ?? null,
              planted: view.character?.planted ?? null,
              beam: h.flashlight.on, // #375: whether its flashlight is drawn lit
              beamLevel: h.flashlight.level, // #380: how bright, below 1 as it falters
              falter: falter.view(h.id) ?? null, // #380: where it is in its last stretch
            })),
          // The contact-shadow pool: blobs drawn last frame (#198).
          __FCH_CONTACT_SHADOWS__: () => shadows,
        });

      const zoneDefs = zones();
      forestMapsHeld = true;
      const forestMaps: ForestMaps = await acquireForestMaps(assets);
      await step();
      const terrain = createTerrainView(
        worldData,
        zoneDefs,
        renderer.three,
        terrainMesh,
        forestMaps,
        !quality.shadows,
      );
      water = terrain.queries;
      world = terrain;
      terrain.root.traverse((o) => {
        o.receiveShadow = true;
        o.castShadow = o.name === 'deadfall';
      });
      scene.add(terrain.root);
      // The guide names the crate in view, else says where its target lies (#397 follow-up 1).
      setGuideView({
        inFrame: (x, y, z) => {
          guideAt.set(x, y, z).project(camera.camera);
          return guideAt.z < 1 && Math.abs(guideAt.x) <= 1 && Math.abs(guideAt.y) <= 1;
        },
        forward: () => {
          camera.camera.getWorldDirection(guideAt);
          return { x: guideAt.x, z: guideAt.z };
        },
        halfWidthDeg: () => {
          const c = camera.camera;
          const half = Math.atan(Math.tan(((c.fov / 2) * Math.PI) / 180) * c.aspect);
          return (half * 180) / Math.PI;
        },
      });
      pings = new ScenePings({
        host: renderer.domElement.parentElement ?? document.body,
        camera: camera.camera,
        heightAt: (x, z) => (trial ? trial.heightAt(x, z) : terrain.heightAt(x, z)),
      });
      // A marker off screen sits on the edge inside the safe area, clear of the touch controls;
      // and (#296 round 10 review) clear of the downed rows and card at the top, which would
      // otherwise hide another teammate's disc; and (#393) of the HUD's cards, or a marker on
      // the top edge slid its label under the clock.
      pings.setEdge(safeInsets, () => {
        const boxes = inputModeStore.getState().mode === 'TOUCH' ? touchButtonBoxes() : [];
        const stack = document.querySelector('[data-testid="downed-stack"]');
        const cards = hudCardBoxes();
        return stack ? [...boxes, ...cards, stack.getBoundingClientRect()] : [...boxes, ...cards];
      });
      // Cards may give way to a marker that has nowhere else to go; the top buttons (backpack,
      // MENU) never do (#397: a named teammate's edge disc slid under MENU), so the marker
      // layer has them among the controls only.
      pings.setCards(() => {
        const controls = topButtonBoxes();
        return hudCardBoxes().filter((b) => !controls.some((c) => sameRect(c, b)));
      });
      pings.setUseClear(() => useBoxes);
      if (DEBUG_HANDLES && typeof window !== 'undefined')
        Object.assign(window, { __FCH_STATUS_MARKERS__: () => pings?.debugStatus() ?? null });
      await step();
      // Trees, rocks, undergrowth and sites: drawn from the same world data the sim collides with.
      const content = gameContent();
      const queries = terrain.queries;
      const vitality = new Map(zoneDefs.map((z) => [z.ring, z.vegetation?.vitality ?? 0.7]));
      const treeSpecies = content.all(TreeSpeciesType);
      const { x: treeX, z: treeZ } = worldData.trees;
      const withered = (i: number) =>
        treeWithered(vitality.get(queries.ringAt(treeX[i]!, treeZ[i]!)) ?? 0, treeX[i]!, treeZ[i]!);
      impostorsLost = false; // a restore before the bakes start does not touch them
      vegetation = await createVegetationViewInSteps(
        {
          trees: worldData.trees,
          cover: worldData.cover,
          species: treeSpecies,
          groundCover: content.all(GroundCoverType),
          drawDistance: quality.drawDistance,
          renderer: renderer.three,
          shadows: quality.shadows,
          shadowExtent: quality.moonShadowExtent,
          maps: forestMaps,
          withered,
          carpet: createCarpet(queries, zoneDefs, content.all(GroundCoverType)),
          carpetDistance: quality.undergrowthDistance,
          heightAt: (x, z) => queries.heightAt(x, z),
        },
        step,
      );
      if (impostorsLost) {
        await restoring;
        rebakeIfLost();
      }
      // Vegetation is also cut close to the camera, so a conifer behind the player does not
      // black out the view ahead (#277).
      occluders.applyTo(vegetation.root, { near: true });
      scene.add(vegetation.root);
      await step();
      // Terrain chunks, sites and zone bundles stream with the camera's distance from the camp
      // (#31); nothing is shown until the camera is placed below.
      // Parts that are lootable containers are drawn (open or closed) by the gathering layer (#37).
      const containers = containerSites(worldData.pois, content);
      const containerParts = new Set(content.all(ContainerType).flatMap((d) => d.parts));
      const scenicParts = content.all(PoiPartType).filter((p) => !containerParts.has(p.id));
      scenery = createZoneScenery({
        zones: zoneDefs,
        viewDistance: quality.drawDistance,
        assets,
        terrain,
        sites: {
          pois: worldData.pois,
          landmarks: worldData.landmarks,
          parts: scenicParts,
          landmarkDefs: content.all(LandmarkType),
          material: vegetation.weathered,
        },
        parent: scene,
        prepare: (root) => {
          atmosphere?.applyTo(root);
          occluders.applyTo(root);
        },
      });
      gathering = createGatheringLayer({
        nodes: worldData.resourceNodes,
        containers,
        content,
        materials: vegetation.materials,
        assets,
        session,
        shadows: quality.shadows,
        stout: lookTrial(location.search),
      });
      // Gatherables fade like the plants they stand among, which also keeps them on the same
      // shader programs (the fade is part of a program's key).
      for (const root of gathering.roots) occluders.applyTo(root);
      scene.add(...gathering.roots);
      marker = createTargetMarker(groundAt, 0xffffff, () => renderer.three.toneMappingExposure);
      scene.add(marker.mesh);
      markedRing = createTargetMarker(groundAt, 0xffc45c, () => renderer.three.toneMappingExposure);
      scene.add(markedRing.mesh);
      // Every procedural texture exists now: drop pixels none of them took (they would pin the
      // worker's whole buffer), and rebuild the freed pixels if the GL context is lost (#161).
      releaseTexturePixels();
      await step();

      // Fog, moonlight, sky and post, tuned by the zone the player stands in (#27).
      const rings = new RingMap(worldData.seed, worldData.zones);
      atmosphere = new Atmosphere({
        renderer: renderer.three,
        scene,
        camera: camera.camera,
        quality,
        zones: zoneDefs,
        ringRadius: (x, z) => rings.ringRadius(x, z),
      });
      await step();
      canopyShade = buildCanopyShade(worldData, queries, treeSpecies, withered);
      atmosphere.fog.setCanopyShade(canopyShade);
      if (quality.shadows) {
        shafts = new SunShafts(canopyShade, (x, z) => terrain.heightAt(x, z));
        scene.add(shafts.mesh);
      }
      // The sky shows the authoritative day/night phase (#29): as it is now, without easing; the
      // first phase the authority sends, should it come after this, too.
      skyFollow = new SkyFollow(atmosphere);
      skyFollow.start(gameStore.getState());
      // The camp's fire sits at the centre of the rings. Its light radius is the look's tier 1
      // value until the sim models fuel and light (#32), which will drive `radius`/`strength`.
      const fx = new Group();
      fx.name = 'lighting';
      scene.add(fx);
      // No GPU: a single real light, the rest fakes (ADR 0021). Runs that stand in for a GPU on
      // a software rasterizer keep the preset's pool: the benchmark and the stats overlay
      // (`?bench`, `?stats=1`: #156's gate and the captures), and the end-to-end shader test
      // (`__FCH_FORCE_WARMUP__`).
      const search = new URLSearchParams(pageSearch());
      const gpuPath =
        search.has('bench') ||
        search.get('stats') === '1' ||
        (DEBUG_HANDLES &&
          (window as { __FCH_FORCE_WARMUP__?: boolean }).__FCH_FORCE_WARMUP__ === true) ||
        !isSoftwareRenderer(renderer.three);
      lighting = new SceneLighting(fx, {
        quality,
        groundAt: (x, z) => terrain.heightAt(x, z),
        budget: gpuPath ? undefined : SOFTWARE_LIGHT_BUDGET,
        lite: !gpuPath,
      });
      const groundY = terrain.heightAt(0, 0);
      const campfireMaps = await acquireCampfireMaps(assets);
      campfireMapsHeld = true;
      // The deadfall shares the campfire's scanned bark (#247), before the shader warm-up.
      terrain.useBark(campfireMaps.bark);
      vegetation.materials.useRock(campfireMaps.rock);
      campfire = new CampfireView('camp-fire', campfireMaps, gpuPath ? 'FULL' : 'LITE');
      campfire.root.position.set(0, groundY, 0);
      scene.add(campfire.root);
      fire = lighting.addFire({ x: 0, y: groundY + 1.0, z: 0 }, atmosphere.look.fire.radius);
      atmosphere.setFire({ x: 0, y: groundY, z: 0 }, fire.radius, 1);
      gameLoadMark('scenery');
      await painted();
      await step();

      holdsAssets = true;
      const [lantern, crate, loadedRigs, loadedHeld] = await Promise.all([
        assets.acquire<GLTF>(LANTERN),
        assets.acquire<GLTF>(CAMP_STASH),
        loadPlayerRigs(assets, { lowDetail: quality.level === 'LOW' }),
        HeldModels.load(assets, gameContent()),
      ]);
      rigs = loadedRigs;
      scenery.addFigures((figure) => bakeFigure(loadedRigs, HOLLOWED_STAND_IN, figure));
      heldModels = loadedHeld;
      gameLoadMark('assets');

      lantern.scene.scale.setScalar(0.12);
      lantern.scene.position.set(1.5, terrain.heightAt(1.5, -1.5), -1.5);
      occluders.applyTo(lantern.scene, { whole: wholeOccluder(lantern.scene) });
      scene.add(lantern.scene);
      sightProps.push(lantern.scene);
      // The lantern's light hangs from the post's arm (offset in the model's own units).
      lantern.scene.updateMatrixWorld(true);
      lighting.attach(lantern.scene, 'LANTERN', { offset: { x: 0, y: 2.2 / 0.12, z: 0.6 / 0.12 } });
      stash = new CampStashView(crate.scene, (x, z) => terrain.heightAt(x, z));
      occluders.applyTo(crate.scene, { whole: wholeOccluder(crate.scene) });
      scene.add(crate.scene);
      sightProps.push(crate.scene);
      stash.update(gameStore.getState().stash);

      // Before the warm-up, so its one program compiles behind the loading screen.
      shadows = new ContactShadows();
      scene.add(shadows.mesh);
      gores = new GoreLookup(gameContent());
      const look0 = atmosphere;
      combat = new CombatPresenter({
        // Unlit effects that must show a palette colour, through the post stack (#251).
        screenColor: (hex) => sceneColorForScreen(hex, look0.look.post),
        fighter: (id) => fighters.get(id) ?? null,
        fighterIds: () => fighters.keys(),
        sound: (id, at, gain) => playCue(id, at.x, at.y, at.z, gain),
        localId: () => session?.welcome?.entityId,
        groundAt,
        settings: () => {
          const s = getSettings();
          return {
            reduceGore: s.reduceGore,
            impactEffects: s.impactEffects,
            reducedMotion: reducedMotion?.matches === true,
          };
        },
        applyLook: (root) => look0.applyTo(root),
        overlayParent: renderer.domElement.parentElement,
        feedback: combatFeedbackFor(gameContent()),
        swingFor: (move, step) =>
          swingFor(sparFlat(pageSearch()) ? sparContent() : gameContent(), move, step),
        strikeFor: (e) => strikeFor(sparFlat(pageSearch()) ? sparContent() : gameContent(), e),
        seversWith: (move) => seversWith(gameContent(), move),
        blowFor: (move, step) => blowFor(gameContent(), move, step),
      });
      scene.add(combat.root);
      // Downed teammates close by: a ring on the ground round the chest, in the HUD's pink.
      const paint = (hex: string) => sceneColorForScreen(hex, look0.look.post);
      downedPink = paint(DOWNED_COLOR);
      downedRings = new DownedGroundRings(scene, {
        groundAt,
        paint,
        color: DOWNED_COLOR,
        bodyOf: downedBody,
      });
      pings?.setAnchor(downedChest);
      pings?.setOval(downedOval);
      // A body faded below half (a revivable one stays solid) is not ringed or outlined
      // (#397 blind review): a glass outline alone, or a ring round empty ground, reads as a bug.
      pings?.setSeen((id) => (views.get(id)?.character?.opacity ?? 1) >= SEEN_OPACITY);
      // The characters standing, drawn where they are this frame: a rescue marker's stem never
      // ends on one in front of the body (#397 blind review of 2ec8df25, must 3).
      const standingNow: Vec3[] = [];
      pings?.setStanding(() => {
        standingNow.length = 0;
        const { localEntityId, entities } = gameStore.getState();
        for (const [key, e] of Object.entries(entities)) {
          const id = Number(key);
          if (id === localEntityId || e.player?.downed) continue;
          if (e.combat && e.combat.health <= 0) continue;
          const at = views.get(id)?.root.position;
          if (at) standingNow.push({ x: at.x, y: at.y, z: at.z });
        }
        return standingNow;
      });
      const presenter = combat;
      stopCombatEvents = session.onEvents((events) => {
        presenter.handle(events);
        // Checked as the events land: a frame on a software rasterizer outlasts a droplet.
        if (DEBUG_HANDLES) checkHoldCue();
      });
      stopFireEvents = session.onEvents((events) => {
        simFire.handle(events, time);
        falter.hear(events);
        // Waking at camp (#393): the look level and turned to the pack, not still steeply up.
        for (const e of events) {
          // The lookout (#465): a crew member turns its head to look aside for a while.
          if (e.type === 'CREW_LOOKED') {
            const dog = wilds.get(e.entityId);
            if (dog instanceof CrewChihuahuaView) dog.look(e.look, e.seconds);
          }
          // A crew member's bite is drawn on its body (#481: the guardian has no bite clips).
          if (e.type === 'ATTACK_STARTED') {
            const dog = wilds.get(e.entityId);
            if (dog instanceof CrewChihuahuaView) dog.bite(e.windupMs, e.activeMs, e.recoveryMs);
          }
          if (e.type !== 'PLAYER_RESPAWNED' || e.entityId !== gameStore.getState().localEntityId)
            continue;
          const pack = e.packId === null ? undefined : gameStore.getState().packs[e.packId];
          const yaw = pack
            ? Math.atan2(-(pack.x - e.x), -(pack.z - e.z))
            : (input?.state.look.yaw ?? 0);
          input?.levelLook(yaw);
        }
      });
      atmosphere.applyTo(scene);
      // Spelled out so an ordinary build drops the branch, and with it the trial's code and files.
      if (
        (import.meta.env.DEV ||
          import.meta.env.VITE_DEBUG_HANDLES === 'true' ||
          import.meta.env.VITE_TEST_KIT === 'on' ||
          PLAYABLE_BUILD) &&
        lookTrial(pageSearch())
      ) {
        const { LookTrial } = await import('./look-trial/look-trial');
        const { ToneMappingMode } = await import('postprocessing');
        trial = await LookTrial.build(
          quality,
          await LookTrial.loadPlayer(),
          await LookTrial.loadFigures().then((f) => ((guardianBody = f.guardian), f)),
          step,
        );
        openingMark('trial-built');
        // Its ground is sculpted: a level shadow would be cut by the banks.
        shadows.slopeOf = trial.floorAt.bind(trial);
        scene.add(trial.root);
        const drawn = trial;
        // Single player's world has this place in it (`trialStamp`); a server's has not.
        drawn.stamped = (worldData.solids?.length ?? 0) > 0;
        camera.setCollider(drawn.boom(cameraCollider));
        sightShapes = drawn.sightShapes();
        rigs = trial.player.dress(loadedRigs);
        (await import('./look-trial/weapons')).dressHeld(loadedHeld);
        views.lift = wilds.lift = (x, z) => drawn.heightAt(x, z) - terrain.surfaceAt(x, z);
        gathering.lift = (x, z) => drawn.heightAt(x, z) - queries.heightAt(x, z);
        gathering.dropsOn = drawnOver(worldData.heightmap, (x, z) => drawn.heightAt(x, z));
        gathering.settled = drawn.stamped;
        for (const root of gathering.roots) drawn.found(root);
        campfire.root.position.y = drawn.heightAt(0, 0);
        campfire.root.traverse((o) => {
          const m = (o as Mesh).material as Material | undefined;
          if (m?.name === 'campfire-stone') o.layers.disableAll(); // the trial lays its own ring
        });
        crate.scene.position.y = drawn.heightAt(crate.scene.position.x, crate.scene.position.z);
        atmosphere.tune = trial.tune;
        atmosphere.post.toneMapping = ToneMappingMode.ACES_FILMIC;
        // On no layer, not only hidden: the warm-up then leaves its program out.
        atmosphere.sky.mesh.layers.disableAll();
        for (const o of [terrain.root, vegetation.root, lantern.scene]) o.removeFromParent();
        shafts?.mesh.removeFromParent();
      }
      if (
        import.meta.env.DEV ||
        import.meta.env.VITE_DEBUG_HANDLES === 'true' ||
        import.meta.env.VITE_TEST_KIT === 'on' ||
        PLAYABLE_BUILD
      ) {
        const { NewPeople, newPeople } = await import('./look-trial/people');
        const asked = trial ? 'new' : newPeople(pageSearch());
        if (asked) {
          people = await NewPeople.load(
            loadedRigs,
            trial ? null : groundAt,
            trial ? rigs : undefined,
          );
          rigs = people.players;
          if (asked === 'player') people.hollowed = loadedRigs;
          followPeople = NewPeople.follow;
        }
      }
      bodiesReady = true;
      syncViews({ added: [...session.mirror.ids()], removed: [] });

      // Size the camera and the post targets before the warm-up (`onResize` applies the current
      // size at once), so the warm-up frame draws at the size every later frame uses and the
      // first frame does not reallocate the targets (#161).
      stopResize = renderer.onResize((w, h) => {
        still.invalidate();
        camera.setAspect(w / h);
        combat?.setViewport(h);
        atmosphere?.setSize(w, h);
      });

      // Put the scene where the first frame will find it: the camera behind the local player,
      // the near trees and ground cover filled in around it, the zone air for that spot. The
      // warm-up frame then draws (and uploads) what the first frame draws, instead of the first
      // frame doing it all in one long task (#161).
      const start = views.draw(session, clock.alpha, 0);
      if (start) {
        cameraInput.focus = start;
        camera.update(cameraInput, 0);
      }
      vegetation.update(viewWedge(), true);
      // Only the ring the camera starts in (with `core`, above) must be loaded before the first
      // frame; the other rings in view are built now and their bundles download after it.
      if (!trial) await scenery.ready(camera.camera.position);
      atmosphere.update(0, start ?? ORIGIN, camera.camera.position);
      await step();

      // Compile every shader the game can need now, behind the loading screen, instead of on
      // first sight mid-play: a character of each body frame (players who join later), and one
      // frame through shadows and the post stack. Skipped on a software rasterizer (see
      // `isSoftwareRenderer`); end-to-end tests force it with `__FCH_FORCE_WARMUP__`.
      const look = atmosphere;
      const forced =
        DEBUG_HANDLES && (window as { __FCH_FORCE_WARMUP__?: boolean }).__FCH_FORCE_WARMUP__;
      const warmUp = forced || !isSoftwareRenderer(renderer.three);
      // Each body frame twice: as drawn, and faded (a downed body's fade draws it see-through:
      // another program, #40).
      // The look trial alone (#315): in single player with nobody else in it, it skips the
      // stand-ins (a third of its programs); bots and the sparring ground bring them back (#353).
      const others = warmUpStandIns(
        warmUp,
        trial !== null,
        launch?.mode === 'SINGLE_PLAYER',
        location.search,
      );
      // Each body frame solid and faded; the trial's own bodies faded besides (#310: a teammate in
      // the way of the view fades from the first frame on, and that see-through program is not one
      // of the old bodies'); then one more standing in the way of the view (#396, #421); and one
      // more, faded as a body lying on the ground: its depth twins are solid, another program
      // (#397 blind review 1), which a downed teammate otherwise compiled in the fight.
      const dressed = trial && rigs && rigs !== loadedRigs ? rigs : null;
      const n = BODY_FRAMES.length;
      const bodies = [
        ...BODY_FRAMES,
        ...BODY_FRAMES,
        ...(dressed ? BODY_FRAMES : []),
        BODY_FRAMES[0]!,
        BODY_FRAMES[0]!,
      ];
      const inTheWay = bodies.length - 2;
      const grounded = bodies.length - 1;
      const standIns = (others ? bodies : []).map((bodyFrame, i) => {
        // The one in the way wears what players wear (the look trial dresses them, #315).
        const view = new PlayerView(
          i < 2 * n || i === grounded
            ? loadedRigs
            : i === inTheWay
              ? (rigs ?? loadedRigs)
              : (dressed ?? loadedRigs),
        );
        view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame });
        view.root.traverse((o) => {
          o.castShadow = true;
          o.receiveShadow = true;
        });
        const faded = i >= n && i !== inTheWay;
        if (faded && lighting) {
          // A downed player fades with the flashlight in their hand: its see-through programs too.
          const hold = new FlashlightHold(createFlashlightModel(lighting.modelSegments));
          const body = view.root.children[0];
          if (body) hold.bind(body);
          heldWarm.push(hold);
        }
        // Everything a hand can hold, solid and faded.
        for (const itemId of heldModels?.items() ?? []) {
          const hand = new HeldItem(loadedHeld);
          hand.show(view.character?.body, itemId);
          handsWarm.push(hand);
        }
        look.applyTo(view.root);
        if (i === grounded) view.character?.setGroundDepth(true);
        if (faded) view.character?.setOpacity(0.5);
        // A downed teammate's outline (#296 round 12): its one hull program compiles here.
        if (faded && (i < 2 * n || i === grounded)) view.character?.setOutline(WARM_OUTLINE);
        // Someone between the camera and the player is a dim shadow (#396): programs of its own,
        // linked in play once a crowd stood in the way (#421).
        if (i === inTheWay) view.character?.setInTheWay(0.45);
        return view;
      });
      // Without the stand-ins (the look trial alone in single player), an enemy as the game draws
      // it (`syncViews`): solid, faded (`readyToFade`) and in the way. The combat stack readies
      // the first enemy in view to fade, and without these it linked their programs in play then.
      const foeRigs = people?.hollowed ?? rigs ?? loadedRigs;
      const foes =
        warmUp && !others
          ? (['solid', 'faded', 'in the way'] as const).map((kind) => {
              const view = new PlayerView(foeRigs);
              view.setAppearance(HOLLOWED_STAND_IN);
              view.character?.useClaws();
              view.root.traverse((o) => {
                o.castShadow = true;
                o.receiveShadow = true;
              });
              castPointShadows(view.root);
              look.applyTo(view.root);
              if (kind === 'faded') view.character?.setOpacity(0.5);
              if (kind === 'in the way') view.character?.setInTheWay(0.45);
              // In front of the view, so the warm-up's frame draws them, shadows too (their depth
              // programs are built only by drawing: three on Medium, build 5).
              camera.camera.updateMatrixWorld();
              const ahead = camera.camera.getWorldDirection(new Vector3()).setY(0).normalize();
              view.root.position.copy(camera.camera.position).addScaledVector(ahead, 4);
              view.root.position.y -= 1.6;
              return view;
            })
          : [];
      // Severed pieces (cut from the stand-ins: their materials without skinning), a wound cap
      // and the pools' particles. The cap and the particles even with no stand-ins: in single
      // player an enemy is still cut (#310), and its first cap linked a program in play (#353).
      const fxWarm = warmUp
        ? combat.warmUpExtras(
            standIns
              .slice(0, BODY_FRAMES.length)
              .flatMap((v) => (v.character ? [v.character] : [])),
            standIns[0]?.rig ?? null,
          )
        : null;
      for (const o of fxWarm?.objects ?? []) look.applyTo(o);
      let warm: Awaited<ReturnType<typeof warmShaders>> | null = null;
      try {
        if (warmUp) {
          // Beams, their fake pools and SceneLighting's spare flashlight are hidden until needed
          // (players usually arrive after this): show them so they never compile mid-play.
          const hideBeams = lighting.revealForWarmUp();
          // The downed ground ring likewise (its program into the post stack's target).
          const hideRing = downedRings?.revealForWarmUp() ?? (() => {});
          try {
            // `compileAsync` polls each program until it links, and a lost context never answers,
            // so the warm-up is raced against the context not coming back (#177).
            const guard = gpu;
            const warming = warmShaders(renderer.three, scene, camera.camera, {
              extras: [
                ...standIns.map((v) => v.root),
                ...foes.map((v) => v.root),
                ...(fxWarm?.objects ?? []),
                // Items that land later (drops, finds): their program now, not mid-play (#37).
                ...(gathering ? [gathering.items.warmUpObject()] : []),
              ],
              // Not after the load gave up: the scene is unloaded by then.
              renderFrame: () => {
                if (!guard?.failed) look.render(0);
              },
              target: look.post.sceneTarget,
              pause: step,
              shapes: !!trial,
            });
            warm = await (guard ? guard.race(warming) : warming);
            if (warm?.undrawn.length && warmQueueWanted(pageSearch()))
              warmQueue = new PipelineWarmQueue(
                renderer.three,
                scene,
                camera.camera,
                look.post.sceneTarget,
                warm.undrawn,
              );
          } finally {
            hideBeams();
            hideRing();
          }
        }
      } finally {
        for (const v of [...standIns, ...foes]) v.dispose();
        // Their flashlights stay until the scene goes: disposing them would release the
        // see-through programs they compiled, and a downed player's fade would compile them again.
        for (const h of heldWarm) h.model.root.removeFromParent();
        fxWarm?.done();
      }
      if (DEBUG_HANDLES) {
        Object.assign(window, {
          // Lit materials a flashlight could burn out (#259): none.
          __FCH_LAMPS__: {
            gaps: () => lampCeilingGaps(scene, (m) => finishedFragment(renderer.three, m)),
          },
          // Things drawn near black by day (#259): none. Characters are #281's.
          __FCH_SHADE__: {
            dark: (reach?: number, below?: number) =>
              nearBlackObjects(renderer.three, scene, camera.camera, isCharacter, reach, below),
          },
          __FCH_SHADERS__: {
            warmUp: warm,
            programs: () => programCount(renderer.three),
            // The queue after the melt (#353): kinds drawn, frames skipped, frames taken.
            queue: () => queueRecord,
          },
          // Frames the scene has drawn (#354): it stops counting while a paused game holds still.
          __FCH_FRAMES__: () => still.framesDrawn,
          // An item's ground model loaded from scratch, off the view (#352, `scripts/find-hitch.ts`):
          // resolves once it is ready, so a profile can time a find's own work on its own.
          __FCH_GROUND_MODEL__: (itemId: string) =>
            new Promise<boolean>((resolve) => {
              const fresh = createWorldItemModels(assets, content, () => {
                resolve(true);
                fresh.dispose();
              });
              if (fresh.get(itemId) === null) setTimeout(() => resolve(false), 120_000);
            }),
          // The ring round the thing Use names, on screen (#397 blind review of 6b8eaa8b, point 2:
          // controls on a downed teammate's ring give way).
          __FCH_TAGS__: {
            namedRingBox,
            // The downed teammate's ring drawn or not (0 or 1), for the torso spec (#397 blind review
            // of 6b8eaa8b, point 1: the same frame with and without it, to see it never shows
            // through the body).
            // Held until released with `null`: the rings' own update would set it back the next
            // frame, and their arc keeps shrinking, so it is held still as well.
            downedRingOpacity: (v: number | null) => {
              if (downedRings) downedRings.hold = v;
            },
            // A body drawn or not, for the same spec: it counts only the pixels the body covers
            // (a spot near the head took in the ground, and the ring there, past it).
            bodyShown: (id: EntityId, on: boolean) => {
              const view = views.get(id);
              if (view) view.root.visible = on;
            },
          },
          // What combat presentation is showing (#40): live effects, and a fighter's treatment.
          __FCH_COMBAT__: {
            stats: () => combat?.stats ?? null,
            bled: (id: EntityId) => combat?.bledCount(id) ?? 0,
            treating: (id: EntityId) => combat?.treating(id) ?? 'NONE',
            opacity: (id: EntityId) => views.get(id)?.character?.opacity ?? null,
            // Downed teammates close by (#296 round 12): rings drawn on the ground, outlines lit.
            downedRings: () => downedRings?.shown ?? [],
            downedOutlines: () => [...outlined],
            // Fade a fighter by hand: whether its see-through programs were ready (#372).
            fade: (id: EntityId, to: number) => views.get(id)?.character?.setOpacity(to),
            // Where a downed body's bones and its marks' anchor are on the screen (#397 point A).
            downedProbe: (id: EntityId) => {
              const view = views.get(id)?.character;
              if (!view) return null;
              const { width, height } = renderer.size;
              const px = (v: Vector3) => {
                const p = v.project(camera.camera);
                return p.z > 1 ? null : [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
              };
              const bone = (name: string) => {
                const b = view.body.getObjectByName(name);
                return b ? px(b.getWorldPosition(new Vector3())) : null;
              };
              const anchor = downedChest(id);
              return {
                hips: bone('Hips'),
                chest: bone('Chest'),
                head: bone('Head'),
                anchor: anchor && px(new Vector3(anchor.x, anchor.y, anchor.z)),
              };
            },
            layer: (id: EntityId) => views.get(id)?.character?.combatLayer ?? null,
            // The authored swing playing: its motion, drawn phase and the sim's phase (#310).
            swing: (id: EntityId) => views.get(id)?.character?.swing ?? null,
            // Which way its weapon points in the world, which way it faces, and the view's yaw.
            weapon: (id: EntityId) => {
              const view = views.get(id);
              if (!view?.character) return null;
              const [grip, tip] = [new Vector3(), new Vector3()];
              view.character.weaponAt(0, grip);
              view.character.weaponAt(1, tip);
              const points = tip.sub(grip).normalize().toArray();
              return {
                points,
                at: view.root.position.toArray(),
                facing: view.root.rotation.y,
                view: drawnYaw,
              };
            },
            // Where a fighter's hips are on the screen (CSS px), for reviewing touch captures.
            onScreen: (id: EntityId) => {
              const hips = views.get(id)?.character?.body.getObjectByName('Hips');
              if (!hips) return null;
              const p = hips.getWorldPosition(new Vector3()).project(camera.camera);
              const { width, height } = renderer.size;
              return p.z > 1 ? null : [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
            },
            // A fighter's whole body on the screen (CSS px): the box of its bones' points, padded
            // by `pad` metres round each, and how high its head is (world y, m). #397 follow-up:
            // the down and wake cards keep off a body lying or getting up.
            bodyBox: (id: EntityId, pad = 0.15) => {
              const body = views.get(id)?.character?.body;
              const { width, height } = renderer.size;
              return body ? boneScreenBox(body, camera.camera, width, height, pad) : null;
            },
            // The local body as the down and wake cards last read it (null: not measured).
            ownBody: () => ownBodyOnScreen(),
            // The player's drawn shape the target diamond last kept clear of (#397 follow-up 2).
            playerShape: () => lastPlayerShape,
            pinOwnBody,
            // Where a combat particle pool's live particles are on the screen (CSS px), for
            // reviewing whether an effect is in frame (#251): null for one behind the camera.
            particles: (name: string) => {
              const mesh = combat?.root.getObjectByName(name) as InstancedMesh | undefined;
              if (!mesh?.isInstancedMesh) return [];
              const m = new Matrix4();
              const p = new Vector3();
              const { width, height } = renderer.size;
              return Array.from({ length: mesh.count }, (_, i) => {
                mesh.getMatrixAt(i, m);
                p.setFromMatrixPosition(m).applyMatrix4(mesh.matrixWorld).project(camera.camera);
                return p.z > 1 ? null : [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
              });
            },
            // While held, move the effects on by `seconds` (a frame strip of one blow, #251).
            step: (seconds: number) => {
              holdAdvance += seconds;
            },
            // Where the follow camera looks (#251: touch captures turn it with a look drag).
            look: () =>
              input ? { yaw: input.state.look.yaw, pitch: input.state.look.pitch } : null,
            // Where a fighter's body is drawn (its hips), for review captures of a fallen body.
            /** The downed body as the ring round it takes it (#397 rule 2). */
            drawnBody: (id: EntityId) => downedBody(id),
            /** Whether the Use ring is drawn now (#397 rule 3: none for what a fight holds back). */
            /** Whether the ring round a marked thing in view is drawn (#397 rule 7). */
            markedRing: () =>
              Boolean(markedRing?.mesh.visible) &&
              ((markedRing?.mesh.material as { opacity?: number } | undefined)?.opacity ?? 0) > 0,
            useRing: () =>
              Boolean(marker?.mesh.visible) &&
              ((marker?.mesh.material as { opacity?: number } | undefined)?.opacity ?? 0) > 0,
            bodyAt: (id: EntityId) => {
              const hips = views.get(id)?.character?.body.getObjectByName('Hips');
              return hips ? hips.getWorldPosition(new Vector3()).toArray() : null;
            },
            // Whether `to` is in plain sight from `from` (review captures pick an unblocked
            // angle): nothing solid within the line short of the last `margin` metres.
            clearView: (
              from: [number, number, number],
              to: [number, number, number],
              margin = 0.35,
            ) => {
              const a = new Vector3(...from);
              const ray = new Vector3(...to).sub(a);
              const length = ray.length();
              const caster = new Raycaster(a, ray.normalize(), 0.05, Math.max(0, length - margin));
              const solid = (o: Object3D): boolean => {
                for (let q: Object3D | null = o; q; q = q.parent) if (!q.visible) return false;
                const m = (o as Mesh).material as Material | Material[] | undefined;
                const first = Array.isArray(m) ? m[0] : m;
                return first !== undefined && !first.transparent && first.colorWrite !== false;
              };
              return !caster.intersectObject(scene, true).some((h) => solid(h.object));
            },
            // Whether a prop (a post, a fire, a stone: anything solid smaller than the ground)
            // stands within `radius` of `at`, where it would fill a review capture's foreground.
            propNear: (at: [number, number, number], radius: number) => {
              const p = new Vector3(...at);
              const box = new Box3();
              const size = new Vector3();
              let near = false;
              scene.traverse((o) => {
                // Many of a kind (plants) are not props; one alone is (the boot by the fire).
                const many = (o as InstancedMesh).isInstancedMesh && (o as InstancedMesh).count > 1;
                if (near || !(o as Mesh).isMesh || many) return;
                for (let q: Object3D | null = o; q; q = q.parent) if (!q.visible) return;
                box.setFromObject(o);
                if (box.isEmpty() || Math.max(box.getSize(size).x, size.z) > 12) return;
                if (box.distanceToPoint(p) < radius) near = true;
              });
              return near;
            },
          },
          // How much of each far-tree billboard is drawn, read from the GPU (#177).
          __FCH_IMPOSTORS__: () =>
            (vegetation?.impostorTextures ?? []).map((t) => impostorCoverage(renderer.three, t)),
        });
      }
      director = sceneDirector.get();
      director?.load({
        // The speed test's switches (#412).
        parts: sceneParts({
          three: renderer.three,
          scene,
          plants: () => {
            const found: Object3D[] = [];
            trial?.root.traverse((o) => {
              if (o.name === 'look-trial-scatter') found.push(o);
            });
            return vegetation ? [...found, vegetation.root] : found;
          },
          people: () => [...views.values(), ...wilds.values()].map((v) => v.root),
          scale: () => renderer.picture.scale,
          setScale: (scale) => renderer.setDynamicScale(scale),
          setPost: (on) => (postOff = !on),
          setMessages: (on) => (simMessages.drop = !on),
          setNearFirst: (on) => trial?.drawNearFirst(on),
          setSimulation: (on) => {
            simulationOff = !on;
            session?.setPaused(!on);
          },
        }),
        scene,
        world: worldData,
        heightAt: (x, z) => terrain.heightAt(x, z),
        applyLook: (root) => atmosphere?.applyTo(root),
        players: () => [...views.values()].map((v) => v.root),
        streaming: () => {
          const streamer = scenery?.streamer;
          return {
            acquired: streamer?.stats.acquired ?? 0,
            released: streamer?.stats.released ?? 0,
            worstStepMs: Math.round((streamer?.stats.worstStepMs ?? 0) * 100) / 100,
            resident: streamer?.resident() ?? [],
          };
        },
      });
      gameLoadMark('loaded');
    },
    enter() {
      still.invalidate();
      stopRedraws();
      stopRedraws = onRedrawRequest(() => still.invalidate());
      document.addEventListener('visibilitychange', onVisible);
      input = new PlayerInput(
        renderer.domElement,
        getSettings,
        (s) => viewStore.setState({ pointerLocked: s.locked, aiming: s.aiming }),
        {
          dodgedYaw,
          meleeAssist: (yaw, stick) =>
            touchMeleeAssist(
              yaw,
              session?.prediction?.stepReach,
              stick,
              session?.prediction?.blowYaw,
            ),
          swingAhead: () => session?.prediction?.swingAhead ?? false,
          swingDue: (late) => session?.prediction?.swingDueWithin(late) ?? false,
        },
      );
      openingMark('controls');
    },
    frame({ dt: frameDt }) {
      const now = performance.now();
      lastFrameMs = lastFrameAt ? now - lastFrameAt : 0;
      lastFrameAt = now;
      // Before anything that may skip the frame: the loading screen waits on this.
      if (caughtUp?.poll()) {
        caughtUp = null;
        gameLoadMark('gpu-caught-up');
      }
      if (!input || !session) return;
      // End-to-end builds can hold the moment still (`__FCH_HOLD__`, #40): no time passes for
      // inputs, animation or effects, so a slow full-resolution review capture shows one instant.
      const holding = DEBUG_HANDLES && (window as { __FCH_HOLD__?: boolean }).__FCH_HOLD__ === true;
      const dt = holding ? 0 : frameDt;
      // Paused (single player, a full panel open): draw once, then only when something that
      // shows changes (#354). Review captures pause the game too, and keep drawing.
      const capturing =
        DEBUG_HANDLES &&
        (holding ||
          (window as { __FCH_CAPTURE_CAMERA__?: unknown }).__FCH_CAPTURE_CAMERA__ != null ||
          (window as { __FCH_PHASE__?: unknown }).__FCH_PHASE__ !== undefined);
      // The speed test pauses the simulation and keeps drawing (#412).
      const holdPicture = session.paused && !capturing && !simulationOff;
      if (holdPicture && (settingsChanged(getSettings()) || gameChanged(gameStore.getState()))) {
        still.invalidate();
      }
      // The world starts once the game is shown (#353), checked before a held picture returns.
      if (session.worldWaitsForShown && gameShown()) session.worldShown();
      if (!still.shouldDraw(holdPicture)) return;
      // Sample one input per client tick and send it with any unacknowledged ones.
      framePhases.begin('sim');
      // Snapshots that queued up since the last frame are reconciled once, against the newest.
      if (!holding) session.reconcilePending();
      const ticks = Math.min(clock.advance(session.inputSeconds(dt)), 5);
      // The look trial keeps some of the way ahead in view (#315): straight down is a map.
      if (trial) {
        const lowest = trial.lowestLook(camera.rig.aimTilt);
        if (input.state.look.pitch < lowest) input.state.look.pitch = lowest;
      }
      for (let i = 0; i < ticks; i++) {
        const cmd = input.sample(session.mirror.tick + 1);
        if (!canMove && !document.querySelector('[data-testid="scene-loading"]')) {
          canMove = true;
          openingMark('can-move');
        }
        // Upright, aim at the crosshair's point rather than along the look (#273).
        if (aimPitchOffset !== 0) {
          cmd.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, cmd.pitch + aimPitchOffset));
        }
        const me = session.welcome?.entityId;
        const step =
          session.prediction && me !== undefined
            ? attackStep(session.prediction, cmd, foesOf(me), simFire.safe)
            : 0;
        if (step > 0) cmd.step = step;
        const pressed = cmd.buttons & ~prevButtons;
        const dodge = (pressed & INPUT_BUTTON.DODGE) !== 0;
        // A dodge the sim refused leaves nothing behind for the next one.
        if (dodge) roundThem = 0;
        if (session.prediction && me !== undefined) {
          const { side } = cameraInput;
          const bent = dodgePast(session.prediction, cmd, dodge, foesOf(me), side);
          if (bent !== null) {
            const past = passedBy(session.prediction.state, cmd, foesOf(me));
            roundThem = passedOn(session.prediction.state, cmd, foes);
            if (past) fight(past.id);
          }
          // Only on touch does the view turn by itself, and the stick with it.
          const touch = inputModeStore.getState().mode === 'TOUCH';
          if (dodge) input.dodged(touch ? (bent ?? 0) : 0);
        }
        if (pressed & INPUT_BUTTON.FLASHLIGHT) {
          localFlashlight.press(simLightOn(session.welcome?.entityId), time);
        }
        if (pressed & INPUT_BUTTON.INTERACT) pressInteract();
        prevButtons = cmd.buttons;
        walking = cmd.moveX !== 0 || cmd.moveY !== 0;
        if (trial && walkedTo) trial.steer(cmd, walkedTo);
        session.sendInput(cmd);
      }
      framePhases.end('sim');
      time += dt;

      // A tap not yet sampled into a command already moves the body (#310).
      session.prediction?.press(input.pending, input.pendingYaw);
      setAttackWaiting(session.prediction?.awaitsStamina ?? false);
      const mine = session.prediction?.state;
      setCrouchHeld(mine?.cramped ?? false);
      cameraInput.roofed = mine?.cramped ?? false;
      cameraInput.low = mine?.low ?? 0;
      // The local player is drawn from prediction (immediate); everyone else is interpolated.
      const local = views.draw(session, clock.alpha, dt);
      walkedTo = local;
      wilds.draw(session, clock.alpha, dt);
      let focus: { x: number; z: number } | null = local;
      if (local) {
        const { look, aiming, shoulder } = input.state;
        cameraInput.focus = local;
        cameraInput.yaw = look.yaw;
        cameraInput.pitch = look.pitch;
        cameraInput.aiming = aiming;
        // Left-handed touch controls mirror the camera's shoulder too (#254): the player stands a
        // little to the side away from the buttons, whichever side those are on.
        const mirrored =
          inputModeStore.getState().mode === 'TOUCH' && touchSettingsStore.getState().leftHanded;
        cameraInput.side = mirrored ? (-shoulder as 1 | -1) : shoulder;
        cameraInput.fighting = fighting(local, dt);
        const leaps = session.prediction?.state.combat.action === 'DODGE';
        if (calm) cameraInput.focus = stays.follow(local, leaps && fought !== null, dt);
        framing.lean(input.takeLean());
        if (input.takeDragged()) {
          framing.yield();
          stays.yield();
        }
        if (inputModeStore.getState().mode === 'TOUCH' && !aiming && session.prediction) {
          camera.framing(local, drawnYaw, framingView);
          const { vx, vz } = session.prediction.state;
          if (framing.past) {
            const { swingAhead } = session.prediction;
            const goal = swingAhead ? dodgedYaw() : Number.NaN;
            if (Number.isFinite(goal)) framing.strike(goal, input.pushingOn);
            else if (!swingAhead) framing.struck();
            if (!swingAhead && !fightView.dodged) framing.settle();
          }
          if (!input.pushingOn || prevButtons & INPUT_BUTTON.BLOCK) framing.ask();
          const by = calm
            ? stays.turn(framingView, look.yaw, leaps ? vx : 0, leaps ? vz : 0, dt, walking)
            : framing.turn(framingView, look.yaw, local, vx, vz, fought, dt);
          turnedBy = by;
          if (by !== 0) input.turnView(by);
          cameraInput.yaw = look.yaw;
        }
        drawnYaw = look.yaw;
        // Down: look down on the body, never up from a fight's framing (#393).
        cameraInput.downed = localDowned();
        // Over the other shoulder for a trunk in the way (#412), only while calm: a fight has its own
        // camera, and aiming looks from the player's own side (#421).
        if (trial)
          cameraInput.side = trial.shoulder(local, look.yaw, cameraInput.side, camera.rig, {
            walking,
            calm: shoulderCalm({ fighting: cameraInput.fighting, aiming }),
          }) as 1 | -1;
        if (trial)
          cameraInput.pitch -= trial.rise(
            local,
            look.yaw,
            look.pitch,
            cameraInput.side,
            camera.rig,
            aiming,
          );
        const me = session.welcome && fighters.get(session.welcome.entityId)?.character;
        cameraInput.body = null;
        if (me?.chestAt(ownScratch)) {
          ownScratch.y = local.y;
          cameraInput.body = ownScratch;
        }
        camera.update(cameraInput, dt);
        if (DEBUG_HANDLES) {
          const { x, y, z } = camera.camera.position;
          Object.assign(window, {
            __FCH_CAM__: {
              ...camera.moved,
              eye: [x, y, z],
              at: [local.x, local.y, local.z],
              yaw: look.yaw,
              pitch: cameraInput.pitch,
              turned: turnedBy,
              side: cameraInput.side,
              fighting: cameraInput.fighting,
              foe: fought && [fought.x, fought.y, fought.z],
              // Everyone's trunk in the picture (NDC): its middle and half its width.
              seen: [...fighters.values()]
                .filter((f) => f.id !== session?.welcome?.entityId && !f.defeated)
                .map((f) => {
                  const p = f.root.position.clone();
                  p.y += 1.2;
                  const far = -p.clone().applyMatrix4(camera.camera.matrixWorldInverse).z;
                  const half = 0.25 * camera.camera.projectionMatrix.elements[0]!;
                  return [f.id, p.project(camera.camera).x, half / far, f.id === foughtId];
                }),
            },
          });
        }
        // Upright, the camera's lens is shifted: the crosshair sits just under the horizon, and its
        // line meets the ground far ahead (#273). The local beam and the aim sent to the authority
        // point at that same spot (the input sampled next frame takes this frame's offset).
        setCrosshairNdcY(camera.crosshairNdcY);
        camera.camera.getWorldDirection(crosshairDir);
        unlifted.copy(camera.camera.position);
        trial?.unrisen(unlifted, crosshairDir, local, look.yaw, camera.rig);
        crosshairPoint(unlifted, crosshairDir, local.y, camera.portraitAmount, crosshairAt);
        aimPitchOffset =
          camera.portraitAmount *
          (pitchTo(local.x, local.y + localLightHeight(), local.z, crosshairAt) - look.pitch);
      }
      if (!local) aimPitchOffset = 0;
      pings?.update(local);
      // #397 rule 7: a marked thing in view is ringed on the ground as well, out of a fight, unless
      // Use's ring already stands on it.
      if (markedRing) {
        const fight = selectThreat(gameStore.getState());
        const thing = fight
          ? undefined
          : pings?.marked.find(
              (m) =>
                (!useRingAt || Math.hypot(m.x - useRingAt.x, m.z - useRingAt.z) > MARKED_SAME_M) &&
                !(local && trial?.walled(local, m)),
            );
        // Its copy drawn through everything is left out while it meets the player on screen, as
        // Use's own ring's is (#397: a pack's ring drew a pale band across the player's neck).
        const overPlayer =
          thing !== undefined &&
          local !== null &&
          local !== undefined &&
          groundRingOverPlayer(thing, local, camera.camera, window.innerWidth, window.innerHeight);
        markedRing.setView?.(ringEye(), ringFocal());
        markedRing.update(
          thing ? { x: thing.x, z: thing.z, radius: thing.radius } : null,
          performance.now(),
          overPlayer,
        );
      }
      if (pings && downedRings) {
        const { grounds, outlines } = pings.downed;
        downedRings.update(grounds, camera.camera);
        for (const id of outlined) {
          if (outlines.includes(id)) continue;
          views.get(id)?.character?.setOutline(null);
          outlined.delete(id);
        }
        for (const id of outlines) {
          views.get(id)?.character?.setOutline(downedPink);
          outlined.add(id);
        }
        // The outline is a 2 px line at 1x, drawn into the post stack's target (its own scale).
        if (outlines.length > 0 && atmosphere) {
          const target = atmosphere.post.sceneTarget;
          const scale = target.width / Math.max(1, window.innerWidth);
          setOutlineWidth(OUTLINE_CSS_PX, scale, target.width, target.height);
        }
      }
      // After the fighters are posed: effects follow their bones. A capture's cue can hold the
      // game mid-frame (as this frame's events land): from then on no effect time passes.
      const heldNow =
        holding || (DEBUG_HANDLES && (window as { __FCH_HOLD__?: boolean }).__FCH_HOLD__ === true);
      // (Effects are drawn a little towards whoever looks: seen from the side by a capture, a flash
      // brought towards the game's own camera hung in the air behind the fist.)
      const shot = DEBUG_HANDLES
        ? (window as { __FCH_CAPTURE_CAMERA__?: CaptureCamera | null }).__FCH_CAPTURE_CAMERA__
        : null;
      const seenBy = shot ? pose((shotCamera ??= camera.camera.clone()), shot) : camera.camera;
      combat?.update(heldNow ? 0 : dt, seenBy);
      if (heldNow && holdAdvance > 0) {
        combat?.update(holdAdvance, seenBy);
        holdAdvance = 0;
      }
      // End-to-end builds can hold the lights still (`__FCH_STEADY_LIGHTS__`), for tests that
      // compare the brightness of two frames: the fire's flicker and flames pinned to one moment,
      // and other players' flashlights off.
      const steady =
        DEBUG_HANDLES &&
        (window as { __FCH_STEADY_LIGHTS__?: boolean }).__FCH_STEADY_LIGHTS__ === true;
      // Flashlights after the views are posed and the camera has moved (the local aim uses it).
      // The drawer's own array and Map lookups, so nothing is allocated per frame.
      const drawn = views.values();
      for (let i = 0; i < drawn.length; i++) {
        const view = drawn[i]!;
        const h = held.get(view);
        if (!h) continue;
        showHeld(view);
        showWorn(view);
        h.hand.update();
        const yaw = view.root.rotation.y;
        if (h.id === session.welcome?.entityId) {
          // The local beam goes the way the body faces (ADR 0092), as far up or down as what the
          // crosshair is on (#273: 20 m out along the view on
          // a landscape screen; upright, where its line meets the ground ahead).
          h.flashlight.on = localFlashlight.shown(simLightOn(h.id), time);
          setLightShown(h.flashlight.on);
          aimPoint.copy(crosshairAt);
          if (trial && local) {
            trial.aimBeam(unlifted, local, aimPoint, camera.portraitAmount);
            lightAhead(aimPoint, camera.camera.position, local, input.state.look.pitch);
          }
          const lies = session.mirror.get(h.id)?.combat?.action === 'DEFEATED';
          aimLight(
            aimPoint,
            h.flashlight.lensPosition,
            view.root.position,
            yaw,
            lies,
            aim,
            camera.camera.position,
          );
          if (!Number.isFinite(aim.x) || h.flashlight.lensPosition.lengthSq() === 0)
            aimFromYawPitch(yaw, input.state.look.pitch + aimPitchOffset, aim);
        } else {
          h.flashlight.on = !steady && simLightOn(h.id) === true;
          aimFromYawPitch(yaw, session.mirror.get(h.id)?.player?.pitch ?? 0, aim);
        }
        const light = session.mirror.get(h.id)?.player?.light;
        // Review captures can set the falter clock (`__FCH_FALTER_CLOCK__`, sim seconds) to show
        // a chosen moment of a light's last stretch, frame by frame (debug builds only).
        const pinned = DEBUG_HANDLES
          ? (window as { __FCH_FALTER_CLOCK__?: number }).__FCH_FALTER_CLOCK__
          : undefined;
        if (pinned !== undefined) falter.pinClock(pinned);
        const simNow = pinned ?? session.mirror.latestTimeMs / 1000;
        h.flashlight.level = falter.level(
          h.id,
          light,
          pinned ?? time,
          simNow,
          reducedMotion?.matches === true,
        );
        if (h.id === session.welcome?.entityId) {
          const { on, level, lensPosition } = h.flashlight;
          trial?.shine(lensPosition, aim, aimPoint, on ? level : 0);
        }
        // The light arm goes with the body while the other one swings.
        h.flashlight.update(view.root, aim, yaw, dt, view.character?.freesLightArm ?? 0);
      }
      const directed = director?.frame(dt, camera.camera);
      if (directed) focus = directed;
      // End-to-end builds can frame a shot for review captures (#40): the camera placed and
      // aimed by the test (`__FCH_CAPTURE_CAMERA__`), the world drawn as usual.
      if (shot) {
        pose(camera.camera, shot);
        focus = { x: shot.at[0], z: shot.at[2] };
      }
      const eye = camera.camera.position;
      const self = session?.welcome?.entityId;
      const downed = self !== undefined && session?.mirror.get(self)?.combat?.action === 'DEFEATED';
      const own = self === undefined ? undefined : fighters.get(self)?.character;
      const face = own?.headAt(faceScratch) ? faceScratch : undefined;
      // Where their body is drawn: in a lunge it is well away from where they stand.
      const body = local && own?.chestAt(ownScratch) ? ownScratch : local;
      if (local) ownScratch.y = local.y;
      const looks = local && !shot && !directed;
      camera.camera.updateMatrixWorld();
      if (looks)
        camera.clear.from(
          (downed ? null : body) ?? local,
          cameraInput.yaw,
          cameraInput.side,
          downed,
        );
      // (Whom the player strikes goes first: the camera would keep them in sight too.)
      if (looks && !downed && cameraInput.foe)
        for (const f of fighters.values())
          if (f.root.position === cameraInput.foe) stepRound(f, cameraInput.foeTall ?? 0);
      for (const f of fighters.values()) {
        if (f.id === self || !f.character) continue;
        const entity = session?.mirror.get(f.id);
        if (!entity) continue;
        let to = 1;
        if (entity.kind === 'PLAYER') {
          if (local && !shot && !directed)
            to = teammateOpacity(
              f.root.position,
              eye,
              local,
              meleeFor > 0,
              entity.combat?.action === 'DEFEATED',
            );
        } else if (local && !shot && !directed) {
          const tall = entity.combat?.body?.height ?? PLAYER_HEIGHT;
          const chest = f.character.chestAt(chestScratch) ? chestScratch : undefined;
          const head = f.character.headAt(headScratch) ? headScratch : undefined;
          to = playerInSight(f.root.position, tall, eye, body ?? local, downed, chest, head, face);
          const near = Math.hypot(f.root.position.x - local.x, f.root.position.z - local.z) < 4;
          if (near && (downed || f.root.position !== cameraInput.foe)) stepRound(f, tall);
        }
        if (entity.kind === 'PLAYER') {
          f.character.setInTheWay(easeOpacity(f.character.inTheWay, to, dt));
          continue;
        }
        let fade = openings.get(f.character);
        if (!fade) {
          openings.set(f.character, (fade = new EnemyOpening()));
          // In single player no other body was in the warm-up: ready it now, not as the player falls.
          f.character.readyToFade(buildPrograms);
        }
        const action = entity.combat?.action;
        const strikes = action === 'LIGHT_ATTACK' || action === 'HEAVY_ATTACK';
        const share = fade.update(to, dt, strikes, downed);
        f.character.setInTheWay(fade.solid);
        if (share > 0 && face && own?.hipsAt(hipsScratch) && f.character.headAt(headScratch)) {
          f.character.hipsAt(chestScratch);
          const tall = entity.combat?.body?.height ?? PLAYER_HEIGHT;
          f.character.opening.set(
            share,
            camera.camera.matrixWorldInverse,
            face,
            hipsScratch,
            headScratch,
            chestScratch,
            tall,
          );
        }
        f.character.setOpens(share > 0);
      }
      if (looks && local) camera.clear.settle(eye, local.y, (!!fought && !calm) || downed, dt);
      if (local) occluders.update(eye, local, camera.camera.getWorldDirection(lookScratch));
      else occluders.disable();
      if (local) for (const w of wholes) w.update(eye, local, fought, dt);
      if (shadows) {
        shadows.begin(eye);
        for (let i = 0; i < drawn.length; i++) {
          const body = drawn[i]!.character;
          if (body) shadows.add(body.footprint(footprint));
        }
        const dogs = wilds.values();
        for (let i = 0; i < dogs.length; i++) shadows.add(dogs[i]!.footprint(footprint, groundAt));
        combat?.addShades(shadows, footprint);
        shadows.end();
      }
      world?.update(eye);
      vegetation?.sway(dt, atmosphere?.look.sky.daylight);
      if (!trial) vegetation?.update(viewWedge());
      if (!trial) scenery?.update(eye);
      // The guide's marks, out of a fight (#397): a marked node in reach takes Use when nothing is faced.
      gathering?.update(
        eye,
        local,
        input.state.look.yaw,
        pings && !selectThreat(gameStore.getState()) ? pings.marked : undefined,
      );
      placeInteractPrompt(local);
      placeFoeMark(local);
      placeFoeArrows(local, dt);
      placeGrowlSign(local);
      // The whole local body on screen, for the down and wake cards to keep off (#397 follow-up).
      if (ownBodyWanted()) {
        const mine = gameStore.getState().localEntityId;
        const body = mine === null ? undefined : views.get(mine)?.character?.body;
        const box = body
          ? boneScreenBox(body, camera.camera, window.innerWidth, window.innerHeight)
          : null;
        const ground = body?.getWorldPosition(ownBodyFeet).y ?? 0;
        setOwnBodyOnScreen(box && { ...box, headUp: box.head === null ? null : box.head - ground });
      }
      if (dynres?.update(dt)) renderer.setDynamicScale(dynres.scale);
      if (lighting && atmosphere && fire && campfire) {
        const sim = simFire.look(time, atmosphere.look.fire.radius);
        fire.radius = sim ? sim.radius : atmosphere.look.fire.radius;
        if (sim) fire.strength = sim.strength;
        fire.embers = simFire.glow(time);
        const lightTime = steady ? 0 : time;
        lighting.upright = camera.portraitAmount;
        lighting.update(atmosphere.look, lightTime, camera.camera.position);
        campfire.update(lightTime, fire.level, renderer.three.getPixelRatio(), fire.embers);
        atmosphere.setFire(fire.position, fire.radius, fire.level);
      }
      // Last, so nothing aimed from the camera (the local beam) shakes with it.
      if (local && !shot) combat?.applyShake(camera.camera);
      stash?.update(gameStore.getState().stash);
      if (atmosphere) {
        // A phase change from the authority eases the sky, fog, light and ambience across.
        // Review captures (#34) can hold the look on one phase (`__FCH_PHASE__`, debug builds).
        const held = DEBUG_HANDLES
          ? (window as { __FCH_PHASE__?: Phase }).__FCH_PHASE__
          : undefined;
        skyFollow?.frame(gameStore.getState(), held);
        if (trial) {
          const { phase: authoritative, phaseClock, tick } = gameStore.getState();
          const phase = held ?? authoritative;
          // By the simulation's clock, so that everyone sees the same light. Held for a picture,
          // the phase stands still where the picture asks for it.
          if (held || !phaseClock) {
            const at = DEBUG_HANDLES
              ? (window as { __FCH_PHASE_SHARE__?: number }).__FCH_PHASE_SHARE__
              : undefined;
            trial.clock(phase, at ?? 0, Infinity);
          } else {
            const { startedAtMs, endsAtMs } = phaseClock;
            const passed = tick * TICK_MS - startedAtMs;
            const share = passed / Math.max(1, endsAtMs - startedAtMs);
            trial.clock(phaseClock.phase, share, passed / 1000);
          }
        }
        atmosphere.update(dt, focus ?? ORIGIN, camera.camera.position);
        trial?.clear(simFire.safe, dt);
        trial?.light(atmosphere.moon.key, atmosphere.moon.sky, atmosphere.look.sky.daylight, dt);
        // Behind a chair someone crouched or down is hidden long before their chest would be.
        const { entities, localEntityId } = gameStore.getState();
        const low =
          localEntityId !== null && entities[localEntityId]?.player?.downed
            ? 0.8
            : prevButtons & INPUT_BUTTON.CROUCH
              ? 0.5
              : 0;
        trial?.cull(camera.camera, walkedTo, cameraInput.foe, low);
        people?.shine(atmosphere.look.sky.daylight);
        for (const dog of wilds.values())
          if (dog instanceof CrewChihuahuaView) dog.light(atmosphere.look.sky.daylight);
        shafts?.update(atmosphere.look, camera.camera.position);
        // `?debug=gl&nopost` skips the post stack to bisect a broken frame (#191).
        if (glDebugFlags().nopost || postOff) renderer.render(scene, camera.camera);
        else atmosphere.render(dt);
      } else {
        renderer.render(scene, camera.camera);
      }
      // The first frame compiles the shaders, so after it the game is really running.
      // The other rings' bundles download once a frame is up (a no-op after the first call).
      scenery?.openDownloads();
      if (!firstFrameDrawn) {
        firstFrameDrawn = true;
        gameLoadMark('first-frame');
        // After the first frame's draws: the loading screen melts once the GPU has done them.
        caughtUp = new GpuCaughtUp(renderer.three.getContext() as WebGL2RenderingContext);
        caughtUp.start();
      }
      // From the melt on: the player sees little and can't act yet (#353).
      if (warmQueue && (inputOpen ||= hasGameLoadMark('input-open'))) {
        queueRecord = warmQueue.done;
        if (warmQueue.frame(lastFrameMs)) {
          warmQueue = null;
          gameLoadMark('pipelines-warm');
        }
      }
    },
    exit() {
      stopRedraws();
      stopRedraws = () => {};
      document.removeEventListener('visibilitychange', onVisible);
      warmQueue?.dispose();
      warmQueue = null;
      input?.dispose();
      setAttackWaiting(false);
      setCrouchHeld(false);
      input = null;
      viewStore.setState(INITIAL_VIEW_STATE);
    },
    unload() {
      stopResize();
      stopRestore();
      stopRestore = () => {};
      releaseTexturePixels();
      director?.unload();
      director = null;
      pings?.dispose();
      setCrosshairNdcY(0);
      setPromptBottom(null);
      setTagSpot(null);
      setUseWhere(null);
      setPlayerBox(null);
      setGuideView(null);
      setLightShown(false);
      setFoeMark(null);
      for (let place = 0; place < MOST_TOLD; place++) setFoeArrow(place, null);
      tagKind = null;
      pings = null;
      stopCombatEvents();
      stopCombatEvents = () => {};
      stopFireEvents();
      stopFireEvents = () => {};
      combat?.dispose();
      combat = null;
      fighters.clear();
      gores = null;
      closeGame();
      session = null;
      views.clear((view) => view.dispose());
      wilds.clear((view) => view.dispose());
      for (const h of held.values()) {
        h.flashlight.dispose();
        h.hand.dispose();
      }
      for (const h of handsWarm) h.dispose();
      handsWarm.length = 0;
      heldModels?.dispose();
      heldModels = null;
      for (const h of heldWarm) h.dispose();
      heldWarm.length = 0;
      held.clear();
      campfire?.dispose();
      campfire = null;
      shadows?.dispose();
      shadows = null;
      lighting?.dispose();
      lighting = null;
      fire = null;
      time = 0;
      prevButtons = 0;
      localFlashlight.reset();
      falter.reset();
      if (campfireMapsHeld) releaseCampfireMaps(assets);
      campfireMapsHeld = false;
      if (holdsAssets) {
        assets.release(LANTERN);
        assets.release(CAMP_STASH);
        releasePlayerRigs(assets);
        holdsAssets = false;
      }
      rigs = null;
      bodiesReady = false;
      if (stash) scene.remove(stash.root);
      stash = null;
      // Sites and bundles first: the terrain's dispose frees what its chunks still hold.
      scenery?.dispose();
      scenery = null;
      world?.dispose();
      world = null;
      if (cameraWorld) cameraCollider.detach(cameraWorld);
      cameraWorld?.dispose();
      cameraWorld = null;
      sightShapes = null;
      gathering?.dispose();
      if (marker) {
        marker.mesh.removeFromParent();
        marker.dispose();
        marker = null;
      }
      if (markedRing) {
        markedRing.mesh.removeFromParent();
        markedRing.dispose();
        markedRing = null;
      }
      downedRings?.dispose();
      downedRings = null;
      outlined.clear();
      gathering = null;
      resetInteractionState();
      resetCraftingState();
      resetChihuahuaState();
      resetEnemyState();
      vegetation?.dispose();
      vegetation = null;
      shafts?.dispose();
      shafts = null;
      people?.dispose();
      people = followPeople = null;
      trial?.dispose();
      trial = null;
      guardianBody = null;
      views.lift = null;
      canopyShade?.texture.dispose();
      canopyShade = null;
      if (forestMapsHeld) releaseForestMaps(assets);
      forestMapsHeld = false;
      atmosphere?.dispose();
      atmosphere = null;
      skyFollow = null;
      renderer.setDynamicScale(1);
      scene.clear();
    },
  };

  // A lost WebGL context must not break the load (#177). The load runs under a guard: its GPU
  // steps wait for the context to come back, and it fails with the normal load-error message if
  // the context does not. A failed load unloads what it built, so Play can try again.
  const loadSteps = game.load.bind(game);
  game.load = async (params) => {
    // End-to-end tests shorten the wait with `__FCH_CONTEXT_TIMEOUT_MS__`.
    const timeoutMs = DEBUG_HANDLES
      ? (window as { __FCH_CONTEXT_TIMEOUT_MS__?: number }).__FCH_CONTEXT_TIMEOUT_MS__
      : undefined;
    const guard = contextGuard(guardedContext(renderer.three), { timeoutMs });
    gpu = guard;
    // The texture pixels are freed after upload (ADR 0025). Listen for a restore from the start,
    // so the textures the impostor bakes upload during the load get their pixels back too.
    const canvas = renderer.domElement;
    impostorsLost = false;
    canvas.addEventListener('webglcontextrestored', onRestored);
    stopRestore = () => canvas.removeEventListener('webglcontextrestored', onRestored);
    try {
      await loadSteps(params);
    } catch (error) {
      game.unload();
      throw error;
    } finally {
      guard.dispose();
      if (gpu === guard) gpu = null;
    }
  };
  return game;
}

/** A target's middle, half way up it (for which way it lies: `offViewOf`). */
function middleOf(b: { x: number; y: number; z: number; height: number }): {
  x: number;
  y: number;
  z: number;
} {
  return { x: b.x, y: b.y + b.height / 2, z: b.z };
}
