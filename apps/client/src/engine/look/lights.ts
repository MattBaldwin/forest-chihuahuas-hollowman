import { Color, DirectionalLight, HemisphereLight, type Object3D, SRGBColorSpace } from 'three';
import { kelvinToRgb, PALETTE } from '../palette';
import type { LookSettings } from './look-settings';
import { MOON_DIRECTION } from './night-sky';

function kelvinColor(kelvin: number, target = new Color()): Color {
  const { r, g, b } = kelvinToRgb(kelvin);
  return target.setRGB(r, g, b, SRGBColorSpace);
}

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
    kelvinColor(look.moon.kelvin, this.key.color);
    this.key.intensity = look.moon.intensity * (1 - look.moon.cloudShade * moonCover);
    this.sky.color.set(PALETTE.moonlight);
    this.sky.groundColor.set(PALETTE.night);
    this.sky.intensity = look.moon.skyIntensity;
  }
}

// The campfire, flashlights, torches and lanterns live in `../lighting/` (#28): a fixed light
// pool under a per-preset budget.
