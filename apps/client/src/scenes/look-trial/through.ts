import {
  AddEquation,
  type BufferGeometry,
  ConstantAlphaFactor,
  CustomBlending,
  EqualDepth,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LessEqualDepth,
  type Material,
  NormalBlending,
  OneFactor,
  OneMinusConstantAlphaFactor,
  OneMinusSrcAlphaFactor,
  SrcAlphaFactor,
  ZeroFactor,
} from 'three';
import { FOOT_SWAP } from './material';
import type { Scatter } from './scatter';

/** Over everything solid, the sky too (10), and under what is see-through by itself. */
const ORDER = 20;

const smooth = (t: number) => t * t * (3 - 2 * t);

/** A thing the camera looks through: where it stands, and how much of it is left (0..1). */
export interface Seen {
  x: number;
  z: number;
  keep: number;
}

/** One model drawn twice: only its depth, then its colour where that depth is. */
interface Part {
  depth: InstancedMesh;
  color: InstancedMesh;
  /** Its foot, which stays. */
  foot: InstancedMesh | null;
}
interface Ghost {
  parts: Part[];
  keep: number;
  used: boolean;
}

/**
 * A tree between the camera and the player fades as one thing: trunk, boughs and leaves alike.
 * The forest leaves it out (`ltOpen`), and here it is drawn once more by itself. Its depth goes
 * first, so nothing of it shows through itself; then its colour is mixed with the picture behind it
 * by one constant of the blend state. The shaders know nothing of it, so there is no program more.
 */
export class Through {
  readonly root = new Group();
  private readonly plants: Scatter;
  private readonly ghosts = new Map<string, Ghost>();
  /** Parts nobody uses now, by their geometry. */
  private readonly spare = new Map<BufferGeometry, Part[]>();

  constructor(plants: Scatter) {
    this.plants = plants;
    this.root.name = 'look-trial-through';
  }

  update(seen: readonly Seen[], eye: { x: number; z: number }): void {
    for (const g of this.ghosts.values()) g.used = false;
    // Whoever stands behind goes first, or the nearer one's depth would cut them out at once.
    const away = (s: Seen) => (s.x - eye.x) ** 2 + (s.z - eye.z) ** 2;
    [...seen]
      .sort((a, b) => away(b) - away(a))
      .forEach((s, i) => {
        const key = `${s.x},${s.z}`;
        let g = this.ghosts.get(key);
        if (!g) this.ghosts.set(key, (g = { parts: this.copy(s), keep: 1, used: true }));
        g.used = true;
        g.keep = s.keep;
        for (const { depth, color, foot } of g.parts) {
          if (foot) [foot.visible, foot.renderOrder] = [true, ORDER + 2 * i + 1.5];
          color.visible = s.keep > 0;
          depth.visible = true;
          // Gone, it writes nothing, but it still goes first: see `part`.
          depth.geometry.setDrawRange(0, s.keep > 0 ? Infinity : 0);
          depth.renderOrder = ORDER + 2 * i;
          color.renderOrder = ORDER + 2 * i + 1;
          // Light mixes, not what the eye makes of it: bright canvas shows through dark bark early.
          color.userData.keep = 1 - (1 - smooth(s.keep)) ** 1.4;
        }
      });
    for (const [key, g] of this.ghosts) {
      if (g.used) continue;
      for (const p of g.parts) {
        p.depth.visible = p.color.visible = false;
        if (p.foot) p.foot.visible = false;
        const { geometry } = p.color.userData as { geometry: BufferGeometry };
        this.spare.set(geometry, [...(this.spare.get(geometry) ?? []), p]);
      }
      this.ghosts.delete(key);
    }
  }

  private copy(s: Seen): Part[] {
    return this.plants.standing(s.x, s.z).map(({ geometry, material, matrix, color }) => {
      const part = this.spare.get(geometry)?.pop() ?? this.part(geometry, material);
      // Both list the same one.
      part.color.instanceMatrix.array.set(matrix);
      part.color.instanceMatrix.needsUpdate = true;
      part.color.instanceColor!.array.set(color);
      part.color.instanceColor!.needsUpdate = true;
      return part;
    });
  }

  private part(geometry: BufferGeometry, material: Material): Part {
    const shape = (swap: number) => {
      const own = geometry.clone();
      for (const [name, a] of Object.entries(geometry.attributes)) own.setAttribute(name, a);
      own.setIndex(geometry.getIndex());
      own.setAttribute('aSwap', new InstancedBufferAttribute(new Float32Array([swap]), 1));
      return own;
    };
    const m = whole(material);
    const mesh = (own: BufferGeometry) => {
      const o = new InstancedMesh(own, m, 1);
      o.instanceColor = new InstancedBufferAttribute(new Float32Array(3), 3);
      o.frustumCulled = false;
      o.receiveShadow = true;
      this.root.add(o);
      return o;
    };
    const own = shape(0);
    const [depth, color] = [mesh(own), mesh(own)];
    depth.instanceMatrix = color.instanceMatrix;
    depth.instanceColor = color.instanceColor;
    color.userData.geometry = geometry;
    // One material for all, set for each right before it draws. Its program is only ever chosen
    // with the first, which looks like any solid thing: so it is the forest's own.
    depth.onBeforeRender = () => {
      m.blending = NormalBlending;
      m.colorWrite = false;
      m.depthFunc = LessEqualDepth;
    };
    color.onBeforeRender = () => {
      m.blending = CustomBlending;
      m.blendSrc = ConstantAlphaFactor;
      m.blendDst = OneMinusConstantAlphaFactor;
      m.blendAlpha = color.userData.keep as number;
      m.colorWrite = true;
      m.depthFunc = EqualDepth;
    };
    const foot = material.userData.wood ? mesh(shape(FOOT_SWAP)) : null;
    if (foot) {
      [foot.instanceMatrix, foot.instanceColor] = [depth.instanceMatrix, depth.instanceColor];
      foot.onBeforeRender = () => {
        m.blending = CustomBlending;
        m.blendSrc = SrcAlphaFactor;
        m.blendDst = OneMinusSrcAlphaFactor;
        m.colorWrite = true;
        m.depthFunc = LessEqualDepth;
      };
    }
    return { depth, color, foot };
  }
}

const wholes = new WeakMap<Material, Material>();
/** The same material for what is not left out: it does not look at `ltOpen`. */
function whole(of: Material): Material {
  let m = wholes.get(of);
  if (!m) {
    m = (of.userData as { whole: () => Material }).whole();
    m.alphaToCoverage = of.alphaToCoverage;
    m.blendEquation = AddEquation;
    m.blendSrcAlpha = ZeroFactor;
    m.blendDstAlpha = OneFactor;
    wholes.set(of, m);
  }
  return m;
}
