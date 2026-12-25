import { Color, DirectionalLight, HemisphereLight, type Object3D, SRGBColorSpace } from 'three';
import { kelvinToRgb, PALETTE } from '../palette';
import type { LookSettings } from './look-settings';
import { MOON_DIRECTION } from './night-sky';

function kelvinColor(kelvin: number, target = new Color()): Color {
  const { r, g, b } = kelvinToRgb(kelvin);
  return target.setRGB(r, g, b, SRGBColorSpace);
}

const SKY_NIGHT = new Color(PALETTE.moonlight);
/** Open sky seen through leaves. */
const SKY_DAY = new Color('#c3d3cc');
/** How dark the moon's shadows are (the sun's are full strength). */
const MOON_SHADOW = 0.5;
const SUN = new Color();
const GROUND_NIGHT = new Color(PALETTE.night);
/** Sunlight bounced off moss and leaves. */
const GROUND_DAY = new Color('#5c5a34');

/**
 * Cold moonlight: a directional key at ~8000 K from the moon's direction plus a faint
 * moon-coloured sky term so shadows are not pure black. There is no neutral fill (two-light
 * rule). Near the camp the fire overpowers it, so its shadows read strongest out in the dark;
 * a cloud over the moon dims it.
 */
export class Moonlight {
  readonly key = new DirectionalLight();
  readonly sky = new HemisphereLight();

  constructor(shadowMapSize: number, shadows: boolean) {
    this.follow(0, 0);
    this.key.castShadow = shadows;
    this.key.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    const cam = this.key.shadow.camera;
    cam.left = cam.bottom = -30;
    cam.right = cam.top = 30;
    cam.near = 1;
    cam.far = 120;
    this.key.shadow.bias = -0.0008;
    this.key.shadow.normalBias = 0.04;
  }

  addTo(parent: Object3D): void {
    parent.add(this.key, this.key.target, this.sky);
  }

  /** Keep the shadow frustum centred on `x, z` (the player). */
  follow(x: number, z: number): void {
    this.key.position.set(x, 0, z).addScaledVector(MOON_DIRECTION, 60);
    this.key.target.position.set(x, 0, z);
  }

  /** `moonCover` (0..1) is how much cloud is over the moon right now. */
  update(look: LookSettings, moonCover = 0): void {
    const d = Math.min(Math.max(look.sky.daylight, 0), 1);
    const { sunColor } = look.day;
    kelvinColor(look.moon.kelvin, this.key.color).lerp(
      SUN.setRGB(sunColor.r, sunColor.g, sunColor.b, SRGBColorSpace),
      d,
    );
    this.key.intensity = look.moon.intensity * (1 - look.moon.cloudShade * moonCover);
    // A full canopy lets a little moonlight filter through, or the forest floor is lost at night.
    this.key.shadow.intensity = MOON_SHADOW + (1 - MOON_SHADOW) * d;
    // By day the sky term is blue sky over a green floor, not moonlight over black.
    this.sky.color.copy(SKY_NIGHT).lerp(SKY_DAY, d);
    this.sky.groundColor.copy(GROUND_NIGHT).lerp(GROUND_DAY, d);
    this.sky.intensity = look.moon.skyIntensity;
  }
}

// The campfire, flashlights, torches and lanterns live in `../lighting/` (#28): a fixed light
// pool under a per-preset budget.
