import {
  CanvasTexture,
  Color,
  DirectionalLight,
  HemisphereLight,
  type Object3D,
  PointLight,
  SRGBColorSpace,
  SpotLight,
  type Texture,
} from 'three';
import { createRng } from '@fch/shared';
import { kelvinToRgb, PALETTE } from '../palette';
import { createFlicker } from './flicker';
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

/** A campfire light (~1900 K) with two-frequency flicker and shadows. */
export class FireLight {
  readonly light = new PointLight();
  private readonly flicker: (t: number) => number;
  /** Current flicker multiplier (for emissive meshes that should pulse with it). */
  level = 1;

  constructor(seed: string, shadowMapSize: number, shadows: boolean) {
    this.flicker = createFlicker(seed);
    this.light.castShadow = shadows;
    this.light.shadow.mapSize.set(shadowMapSize / 2, shadowMapSize / 2);
    this.light.shadow.bias = -0.002;
    this.light.shadow.normalBias = 0.05;
    this.light.shadow.camera.near = 0.2;
    this.light.decay = 2;
  }

  update(look: LookSettings, timeSeconds: number): void {
    const f = look.fire;
    this.level = 1 + (this.flicker(timeSeconds) - 1) * f.flicker;
    kelvinColor(f.kelvin, this.light.color);
    this.light.intensity = f.intensity * this.level;
    this.light.distance = f.radius * 2.2;
    this.light.shadow.camera.far = f.radius * 2.2;
  }
}

/** A procedural flashlight cookie: hot centre, soft rim, faint rings and smudges. */
export function createFlashlightCookie(size = 256, seed = 'cookie'): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.25, '#f2f2f2');
  g.addColorStop(0.42, '#b8b8b8');
  g.addColorStop(0.5, '#d0d0d0'); // reflector ring
  g.addColorStop(0.62, '#6a6a6a');
  g.addColorStop(0.85, '#1c1c1c');
  g.addColorStop(1, '#000000');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(c, c, c, 0, Math.PI * 2);
  ctx.fill();
  const rng = createRng(seed);
  ctx.globalCompositeOperation = 'multiply';
  for (let i = 0; i < 14; i++) {
    const r = rng.float(size * 0.05, size * 0.18);
    const s = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    s.addColorStop(0, `rgba(120,120,120,${rng.float(0.2, 0.5).toFixed(2)})`);
    s.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(c + rng.float(-c * 0.6, c * 0.6), c + rng.float(-c * 0.6, c * 0.6));
    ctx.fillStyle = s;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** The player's flashlight: a narrow shadowed spot with a cookie texture. */
export class Flashlight {
  readonly light = new SpotLight();
  on = true;

  constructor(cookie: Texture, shadowMapSize: number) {
    this.light.map = cookie;
    // A spot light projects its map through the shadow matrix, so it always casts.
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(shadowMapSize / 2, shadowMapSize / 2);
    this.light.shadow.bias = -0.0005;
    this.light.shadow.camera.near = 0.3;
    this.light.penumbra = 0.35;
    this.light.decay = 1.6;
    kelvinColor(5200, this.light.color);
  }

  addTo(parent: Object3D): void {
    parent.add(this.light, this.light.target);
  }

  update(look: LookSettings): void {
    const f = look.flashlight;
    this.light.visible = this.on;
    this.light.intensity = f.intensity;
    this.light.angle = (f.angleDeg * Math.PI) / 180;
    this.light.distance = f.range;
  }
}
