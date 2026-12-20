import {
  CanvasTexture,
  Color,
  Group,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  type Texture,
  type Vector3,
} from 'three';
import { createRng } from '@fch/shared';
import { PALETTE } from '../palette';

function puffTexture(size = 128): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

interface Puff {
  sprite: Sprite;
  angle: number;
  radius: number;
  height: number;
  drift: number;
  phase: number;
}

/**
 * Low, cold mist that pools around a creature with a `presence` (#137): a few soft sprites in
 * the moonlit fog colour, drifting slowly round it. Purely visual; the strength comes from the
 * presence content through `@fch/sim`.
 */
export class PresenceMist {
  readonly root = new Group();
  private readonly puffs: Puff[] = [];
  private readonly color = new Color();

  constructor(count = 14, seed = 'presence-mist') {
    const rng = createRng(seed);
    const tex = puffTexture();
    for (let i = 0; i < count; i++) {
      const material = new SpriteMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        fog: false,
        opacity: 0,
      });
      const sprite = new Sprite(material);
      const size = rng.float(1.6, 3);
      sprite.scale.set(size * 1.5, size * 0.45, 1);
      this.root.add(sprite);
      this.puffs.push({
        sprite,
        angle: rng.float(0, Math.PI * 2),
        radius: rng.float(0.3, 2.6),
        height: rng.float(0.1, 0.7),
        drift: rng.float(0.03, 0.09) * (rng.next() < 0.5 ? -1 : 1),
        phase: rng.float(0, Math.PI * 2),
      });
    }
  }

  /**
   * Centre the mist on `center` (ground level under the creature). `strength` 0..1 scales its
   * opacity; `brightness` is the look's moonlit fog brightness.
   */
  update(center: Vector3, strength: number, brightness: number, time: number): void {
    this.color.set(PALETTE.fog).multiplyScalar(Math.min(1, brightness * 2.2));
    for (const p of this.puffs) {
      const a = p.angle + p.drift * time;
      p.sprite.position.set(
        center.x + Math.cos(a) * p.radius,
        center.y + p.height + 0.08 * Math.sin(time * 0.4 + p.phase),
        center.z + Math.sin(a) * p.radius,
      );
      const m = p.sprite.material;
      m.color.copy(this.color);
      m.opacity = strength * (0.1 + 0.04 * Math.sin(time * 0.3 + p.phase));
    }
    this.root.visible = strength > 0;
  }
}
