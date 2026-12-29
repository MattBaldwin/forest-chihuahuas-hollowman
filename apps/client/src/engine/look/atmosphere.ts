import { type Camera, type Object3D, type Scene, Vector3, type WebGLRenderer } from 'three';
import type { QualityPreset } from '../quality';
import { HeightFog } from './height-fog';
import { Moonlight } from './lights';
import { cloneLook, DEFAULT_LOOK, type LookSettings } from './look-settings';
import { NightSky } from './night-sky';
import { PostPipeline } from './post-pipeline';
import {
  type AirBand,
  emptyAirSample,
  mixSkyPhase,
  moonShadowStrength,
  phaseAmbience,
  type PhaseAmbience,
  resolveLook,
  SKY_PHASE_LOOKS,
  type SkyPhase,
  ZoneAir,
} from './zone-atmosphere';

/** Seconds a change of time of night takes to settle in the sky. */
const PHASE_EASE_SECONDS = 8;

export interface AtmosphereOptions {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: Camera;
  quality: QualityPreset;
  /** Zone atmosphere content with each ring's outer radius. */
  zones: readonly AirBand[];
  /** Distance from camp after the rings' boundary wobble (worldgen `RingMap.ringRadius`). */
  ringRadius: (x: number, z: number) => number;
  /** The signed-off look-dev values to build on (default `DEFAULT_LOOK`). */
  base?: LookSettings;
}

/**
 * The night around the player: height fog, cold moonlight with shadows, the sky, and the post
 * stack, set up for a quality preset and tuned each frame by the zone the player stands in and
 * the time of night. Presentation only; fire position and strength come in from outside
 * (`setFire`), so the campfire and lights issue (#28) drives them from the camp's state.
 */
export class Atmosphere {
  readonly fog: HeightFog;
  readonly moon: Moonlight;
  readonly sky: NightSky;
  readonly post: PostPipeline;
  /** The look this frame (base + zone + time of night). Read-only for callers. */
  readonly look: LookSettings;
  /**
   * Each phase's share of the ambience this frame, eased exactly as the sky is, so the spatial
   * audio system (#75) crossfades its phase beds in step with the light. Read-only for callers.
   */
  readonly ambience: PhaseAmbience = { DAY: 0, DUSK: 0, NIGHT: 1, DAWN: 0 };
  /** Last word on the look each frame, for a scene that brings its own (the look trial, #315). */
  tune: ((look: LookSettings) => void) | null = null;
  private readonly base: LookSettings;
  private readonly air: ZoneAir;
  private readonly ringRadius: (x: number, z: number) => number;
  private readonly firePosition = new Vector3();
  private fireRadius: number;
  private fireStrength = 1;
  private phaseFrom: SkyPhase = 'NIGHT';
  private phaseTo: SkyPhase = 'NIGHT';
  private phaseT = 1;
  /** Per-frame scratch (the frame allocates nothing). */
  private readonly phaseNow = mixSkyPhase(SKY_PHASE_LOOKS.NIGHT, SKY_PHASE_LOOKS.NIGHT, 1);
  private readonly airNow = emptyAirSample();

  constructor(options: AtmosphereOptions) {
    const { renderer, scene, camera, quality } = options;
    this.base = options.base ?? DEFAULT_LOOK;
    this.look = cloneLook(this.base);
    this.air = new ZoneAir(options.zones);
    this.ringRadius = options.ringRadius;
    this.fireRadius = this.base.fire.radius;

    this.fog = new HeightFog(scene);
    this.moon = new Moonlight(quality.shadowMapSize, quality.shadows);
    configureMoonShadow(this.moon, quality);
    this.moon.addTo(scene);
    this.sky = new NightSky(quality.drawDistance * 0.9);
    scene.add(this.sky.mesh);
    this.post = new PostPipeline(renderer, scene, camera, quality);
  }

  /** Where the fire is, its light radius and its output now (0..1). */
  setFire(position: { x: number; y: number; z: number }, radius: number, strength = 1): void {
    this.firePosition.set(position.x, position.y, position.z);
    this.fireRadius = radius;
    this.fireStrength = strength;
  }

  /** The phase the sky is showing or easing towards. */
  get phase(): SkyPhase {
    return this.phaseTo;
  }

  /** Ease the sky towards a time of day or night (`immediate` jumps there). */
  setPhase(phase: SkyPhase, immediate = false): void {
    if (immediate) {
      this.phaseFrom = this.phaseTo = phase;
      this.phaseT = 1;
      return;
    }
    if (phase === this.phaseTo) return;
    this.phaseFrom = this.phaseT >= 0.5 ? this.phaseTo : this.phaseFrom;
    this.phaseTo = phase;
    this.phaseT = 0;
  }

  /**
   * Keep the ease no further behind than the authoritative clock: `secondsIntoPhase` is sim time
   * since the current phase began. A client that stalled, runs slowly or joined mid-phase
   * reaches the same sky as everyone else instead of easing from where its frames left off.
   */
  catchUp(secondsIntoPhase: number): void {
    if (!(secondsIntoPhase > 0)) return;
    this.phaseT = Math.max(this.phaseT, Math.min(1, secondsIntoPhase / PHASE_EASE_SECONDS));
  }

  /** Patch materials under `root` for the height fog (call for anything added to the scene). */
  applyTo(root: Object3D): void {
    this.fog.applyTo(root);
  }

  setSize(width: number, height: number): void {
    this.post.setSize(width, height);
  }

  /**
   * Retune for this frame. `focus` is the player (zone air and the moon's shadow box follow
   * them); `cameraPosition` keeps the sky dome centred on the view.
   */
  update(dt: number, focus: { x: number; z: number }, cameraPosition: Vector3): void {
    this.phaseT = Math.min(1, this.phaseT + dt / PHASE_EASE_SECONDS);
    const phase = mixSkyPhase(
      SKY_PHASE_LOOKS[this.phaseFrom],
      SKY_PHASE_LOOKS[this.phaseTo],
      this.phaseT,
      this.phaseNow,
    );
    phaseAmbience(this.phaseFrom, this.phaseTo, this.phaseT, this.ambience);
    const air = this.air.at(this.ringRadius(focus.x, focus.z), this.airNow);
    const look = resolveLook(this.base, air, phase, this.look);
    this.tune?.(look);

    this.sky.update(look, dt, cameraPosition);
    this.moon.update(look, this.sky.moonCover);
    this.moon.follow(focus.x, focus.z);
    const fromFire = Math.hypot(focus.x - this.firePosition.x, focus.z - this.firePosition.z);
    this.moon.key.shadow.intensity = moonShadowStrength(fromFire, this.fireRadius);
    this.fog.update(look, this.firePosition, this.fireRadius, this.fireStrength);
    this.fog.farColor(cameraPosition, this.sky.farColor);
    this.post.update(look, dt);
  }

  render(dt: number): void {
    this.post.render(dt);
  }

  dispose(): void {
    this.sky.dispose();
    this.post.dispose();
    this.moon.key.shadow.map?.dispose();
  }
}

/** Size the moonlight's shadow box for a preset (it follows the player). */
export function configureMoonShadow(moon: Moonlight, quality: QualityPreset): void {
  const cam = moon.key.shadow.camera;
  const e = quality.moonShadowExtent;
  cam.left = cam.bottom = -e;
  cam.right = cam.top = e;
  cam.far = 60 + e * 2;
  cam.updateProjectionMatrix();
}
