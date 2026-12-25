import { createRng, type Rng } from '@fch/shared';
import {
  type BufferGeometry,
  type Camera,
  Color,
  type DirectionalLight,
  Group,
  type HemisphereLight,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_LOOK, type LookSettings } from '../../engine/look/look-settings';
import type { QualityPreset } from '../../engine/quality';
import { setDetailDistance } from './body';
import { type Figures, FigureSet, loadFigures } from './figures';
import { createGround } from './ground';
import {
  CAMP,
  CAMPSITE,
  CHAIRS,
  clearing,
  DARK_PLACES,
  darkness,
  groundHeight,
  rough,
  smooth,
  TOWER,
  TRAIL_LINE,
  trailDistance,
  worn,
} from './layout';
import { dappledDepth, trialMaterial } from './material';
import { TrialPlayer } from './player';
import {
  broadleaf,
  conifer,
  type Detail,
  fallen,
  fern,
  grass,
  hollow,
  type LeafColors,
  rosette,
  shrub,
  spike,
  stone,
  type TreeModel,
} from './plants';
import { type Caster, type Level, Scatter } from './scatter';
import { type Post, steer } from './steer';
import { chair, log, type SetPiece, tent, tower } from './set';
import { createSky } from './sky';
import {
  barkDetail,
  birchDetail,
  clothDetail,
  leafAtlas,
  rockDetail,
  plateDetail,
} from './textures';
import {
  boot,
  campLeavings,
  hanging,
  rag,
  stickman,
  leaveTraces,
  type Trace,
  type TraceKind,
  TRACES,
  watcher,
} from './traces';
import { SCRIPT, setScript, T } from './uniforms';

/**
 * Lush late summer: rich greens, warm where the sun lands and blue-green where it doesn't. A plant
 * that has turned is the exception (`turned`).
 */
const OAK: LeafColors = { dark: '#17443a', mid: '#41733f', light: '#9aac52' };
const LIME: LeafColors = { dark: '#25583c', mid: '#578546', light: '#a6b85c' };
const PINE: LeafColors = { dark: '#123f3a', mid: '#2f6a4e', light: '#86a05a' };
const FERN: LeafColors = { dark: '#1f5236', mid: '#55883e', light: '#a4b854' };
const BUSH: LeafColors = { dark: '#184a36', mid: '#3f7a3e', light: '#94ac4c' };
const HOSTA: LeafColors = { dark: '#15443a', mid: '#3c7450', light: '#93b46a' };

interface Placed {
  x: number;
  z: number;
  yaw: number;
  size: number;
  tint?: number;
}

/**
 * The look trial's scene (#315): replaces the terrain, forest, sites and sky of the real game when
 * `?look=trial` is on. Presentation only: the authority still walks its own (nearly flat) ground,
 * and `lift` says how much higher the sculpted ground is where a figure stands.
 */
export class LookTrial {
  readonly root = new Group();
  readonly player: TrialPlayer;
  private readonly plants: Scatter;
  private readonly textures: Texture[] = [];
  private readonly materials: Material[] = [];
  private readonly glass: MeshBasicMaterial;
  private readonly gaps: Material;
  /** The watchers' eyes: dull by day, cold at night. */
  private readonly eyes: MeshBasicMaterial;

  /** The sculpted player's shapes, to hand to the constructor. */
  static readonly loadPlayer = (): Promise<TrialPlayer> => TrialPlayer.load();

  static readonly loadFigures = loadFigures;
  private readonly figures: FigureSet;

  constructor(quality: QualityPreset, player: TrialPlayer, figures: Figures) {
    const { drawDistance, shadows, moonShadowExtent } = quality;
    this.plants = new Scatter(
      quality.level === 'LOW' ? 0.6 : 1,
      shadows ? moonShadowExtent + 10 : 0,
    );
    this.player = player;
    this.root.name = 'look-trial';
    this.root.add(this.plants.root);
    setScript(1);
    const ground = createGround();
    this.textures.push(...ground.textures);
    this.root.add(ground.mesh, createSky(drawDistance * 0.9));
    const atlas = leafAtlas();
    const [bark, birch, rock, cloth] = [barkDetail(), birchDetail(), rockDetail(), clothDetail()];
    this.textures.push(atlas, bark, birch, rock, cloth);
    const tone = new Color(1.5, 1.5, 1.5);
    const leaves = trialMaterial({ leaves: atlas, through: 0.7, wind: true, color: tone });
    const wood = trialMaterial({
      detail: bark,
      lay: 'uv',
      scale: 0.62,
      tone: 0.75,
      bump: 1.5,
      moss: '#6f9434',
      mossAmount: 0.55,
      opens: true,
    });
    const plates = plateDetail();
    this.textures.push(plates);
    const pine = trialMaterial({
      detail: plates,
      lay: 'uv',
      scale: 0.62,
      tone: 0.75,
      bump: 1.5,
      moss: '#6f9434',
      mossAmount: 0.55,
      opens: true,
    });
    this.materials.push(pine);
    const pale = trialMaterial({
      detail: birch,
      lay: 'uv',
      scale: 0.62,
      tone: 1,
      bump: 0.8,
      moss: '#7c9a3a',
      mossAmount: 0.3,
      opens: true,
    });
    const stones = trialMaterial({
      detail: rock,
      lay: 'bind',
      scale: 0.55,
      tone: 0.85,
      bump: 1.1,
      moss: '#75883a',
      mossAmount: 0.8,
    });
    const timber = trialMaterial({ detail: bark, lay: 'uv', scale: 0.8, tone: 0.45, bump: 0.7 });
    const canvas = trialMaterial({
      detail: cloth,
      lay: 'uv',
      scale: 2,
      tone: 0.8,
      bump: 0.5,
      through: 0.35,
      twoSided: true,
    });
    const black = trialMaterial({ color: '#000' });
    this.glass = new MeshBasicMaterial({ color: '#000', fog: false });
    this.gaps = dappledDepth(atlas);
    this.materials.push(this.gaps, leaves, wood, pale, stones, timber, canvas, black, this.glass);

    const hearth = trialMaterial({
      detail: rock,
      lay: 'bind',
      scale: 0.55,
      tone: 0.85,
      bump: 1.1,
      color: '#c3a795',
    });
    this.materials.push(hearth);
    for (const m of [wood, pale, pine]) m.alphaToCoverage = quality.msaaSamples > 0;
    this.forest(leaves, wood, pale, pine);
    // Everything people left is one material: timber, cloth and rope by their colours alone.
    const props = trialMaterial({
      detail: bark,
      lay: 'uv',
      scale: 0.8,
      tone: 0.45,
      bump: 0.6,
      twoSided: true,
    });
    this.eyes = new MeshBasicMaterial({ fog: false });
    this.materials.push(props, this.eyes);
    this.leave(props);
    this.undergrowth(leaves, stones, hearth);
    const put = (s: SetPiece, x: number, z: number, yaw: number, size = 1, sink = 0) => {
      const g = new Group();
      const add = (geo: BufferGeometry | undefined, m: Material, shadow = true) => {
        if (!geo) return;
        const mesh = new Mesh(geo, m);
        mesh.castShadow = shadow;
        mesh.receiveShadow = shadow;
        g.add(mesh);
      };
      add(s.wood, timber);
      add(s.cloth, canvas);
      add(s.black, black, false);
      add(s.glass, this.glass, false);
      g.position.set(x, groundHeight(x, z) - sink, z);
      g.rotation.y = yaw;
      g.scale.setScalar(size);
      this.root.add(g);
    };
    put(tower(), TOWER.x, TOWER.z, 0.12);
    // The hollowed campsite: everything neat, every chair turned to face the dark.
    put(tent(), CAMPSITE.x + 0.9, CAMPSITE.z - 1.4, -0.75, 1.12);
    // Four pale chairs in a perfect row, close by the trail, with their backs to it. One is taken.
    setDetailDistance(quality.level === 'LOW' ? 2.5 : 7);
    this.figures = new FigureSet(figures);
    this.materials.push(...this.figures.materials);
    this.root.add(this.figures.root);
    const gap = DARK_PLACES[1]!;
    const row = CHAIRS;
    const toDark = Math.atan2(gap[0] - row.x, gap[1] - row.z);
    for (let i = 0; i < 4; i++) {
      const k = (i - 1.5) * 1.02;
      const [x, z] = [row.x + Math.cos(toDark) * k, row.z - Math.sin(toDark) * k];
      put(chair('#cfc3a2'), x, z, toDark, 1.12);
      this.posts.push({ x, z, r: 0.4 });
      if (i === 1) this.figures.place('sitting', x, groundHeight(x, z), z, toDark, 1.12);
    }
    // One more stands where the trail bends, facing whoever comes; and one guardian keeps watch.
    this.figures.place('standing', -1.75, groundHeight(-1.75, -19.4) - 0.02, -19.4, 0.24, 1.1);
    this.figures.place('guardian', 0.62, groundHeight(0.62, -2.15) - 0.005, -2.15, 2.85, 1.12);
    // By the fire, where the picture opens on bare earth.
    for (const [geometry, x, z, yaw, size, r] of [
      [campLeavings(), 4.25, -2.3, 2.5, 1, 0.45],
      [boot(), 2.35, -4.3, 2.2, 1.1, 0],
    ] as const) {
      const mesh = new Mesh(geometry, props);
      mesh.position.set(x, groundHeight(x, z), z);
      mesh.rotation.y = yaw;
      mesh.scale.setScalar(size);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      if (r) this.posts.push({ x, z, r });
    }
    const seat = trialMaterial({ detail: bark, lay: 'uv', scale: 0.7, tone: 0.9, bump: 1.2 });
    this.materials.push(seat);
    for (const [x, z, yaw, len, r] of [
      [-2.5, 0.3, 1.45, 1.9, 0.21],
      [-0.7, -2.5, 0.35, 2.1, 0.23],
    ] as const) {
      const mesh = new Mesh(log(len, r, `log${x}`), seat);
      mesh.position.set(x, groundHeight(x, z) - 0.03, z);
      mesh.rotation.y = yaw;
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
    }
  }

  private scatter(
    material: Material,
    levels: readonly Level[],
    at: readonly Placed[],
    o: {
      sink?: number;
      tilt?: number;
      cell?: number;
      reach?: number;
      casters?: Caster[];
      castWithin?: number;
      from?: number;
    } = {},
  ): void {
    const matrices = new Float32Array(at.length * 16);
    const colors = new Float32Array(at.length * 3);
    const m = new Matrix4();
    const q = new Quaternion();
    const t = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const slope = new Vector3();
    at.forEach((p, i) => {
      const y = groundHeight(p.x, p.z);
      q.setFromAxisAngle(up, p.yaw);
      if (o.tilt) {
        const e = 0.4;
        slope
          .set(
            groundHeight(p.x - e, p.z) - groundHeight(p.x + e, p.z),
            2 * e,
            groundHeight(p.x, p.z - e) - groundHeight(p.x, p.z + e),
          )
          .normalize()
          .lerp(up, 1 - o.tilt)
          .normalize();
        q.premultiply(t.setFromUnitVectors(up, slope));
      }
      m.compose(
        new Vector3(p.x, y - (o.sink ?? 0) * p.size, p.z),
        q,
        new Vector3(p.size, p.size, p.size),
      ).toArray(matrices, i * 16);
      const k = p.tint ?? 0;
      colors.set([1 + k * 0.7, 1 + k * 0.25, 1 - k * 0.35], i * 3);
    });
    const { cell = 3, reach = 1.2, casters, castWithin, from } = o;
    this.plants.add({ material, levels, casters, castWithin, from, matrices, colors, cell, reach });
  }

  private forest(leaves: Material, wood: Material, pale: Material, pine: Material): void {
    const oakBark = ['#4b3a34', '#8a6a52', '#a98a68'] as const;
    const birchBark = ['#8b7f70', '#efe4cf', '#e6dcc4'] as const;
    const oaks = [0, 1, 2].map(
      (i) => (detail: Detail) =>
        broadleaf(
          {
            seed: `oak${i}`,
            height: 11.5 + i * 1.4,
            girth: 0.42 + i * 0.05,
            clear: 4.2 + i * 0.4,
            spread: 4.4,
            puffs: 11,
            bark: oakBark,
            colors: OAK,
            cardSize: 1.45,
            flare: 1.1,
          },
          detail,
        ),
    );
    const birches = [0, 1].map(
      (i) => (detail: Detail) =>
        broadleaf(
          {
            seed: `birch${i}`,
            height: 10 + i * 1.5,
            girth: 0.17,
            clear: 4.4,
            spread: 2.5,
            puffs: 9,
            lean: i ? -0.7 : 0.6,
            bark: birchBark,
            colors: LIME,
            cell: 'small',
            cardSize: 1.15,
            flare: 0.45,
          },
          detail,
        ),
    );
    // Full, old and gappy, young: a row of them is never one tree repeated.
    const pines = (
      [
        { height: 15.5, girth: 0.36, clear: 1.7, spread: 3.3, tiers: 24 },
        { height: 20, girth: 0.46, clear: 3.2, spread: 3.1, tiers: 25, gaps: 0.62 },
        { height: 8, girth: 0.17, clear: 0.45, spread: 2.05, tiers: 17 },
      ] as const
    ).map(
      (shape, i) => (detail: Detail) =>
        conifer({ seed: `pine${i}`, ...shape, bark: ['#4c3d38', '#86654f'], colors: PINE }, detail),
    );
    type Grow = (detail: Detail) => TreeModel;
    const kinds: { model: Grow; wood: Material; at: Placed[] }[] = [
      ...oaks.map((model) => ({ model, wood, at: [] as Placed[] })),
      ...birches.map((model) => ({ model, wood: pale, at: [] as Placed[] })),
      ...pines.map((model) => ({ model, wood: pine, at: [] as Placed[] })),
    ];
    const rng = createRng('look-trial/forest');
    const all: { x: number; z: number; r: number }[] = [];
    // One broadleaf in fifteen has turned; the rest differ a little, some cooler, some warmer.
    const turned = (may: boolean) =>
      may && rng.next() < 1 / 15 ? rng.float(0.8, 1.05) : rng.float(-0.3, 0.16);
    const plant = (kind: number, x: number, z: number, size = 1, yaw = rng.float(0, 6.28)) => {
      kinds[kind]!.at.push({ x, z, yaw, size, tint: turned(kind < 5) });
      all.push({ x, z, r: kind > 6 ? 1.7 : kind > 4 ? 2.6 : kind > 2 ? 2 : 3.4 });
    };
    // The trees that make the picture, by hand: a gateway, pale trunks for rhythm, dark flanks.
    plant(1, -5.4, -9.5, 1.05, 0.4);
    plant(3, -3.5, -15.6, 1, 2);
    plant(4, -4.7, -17.2, 0.95, 4);
    plant(0, 8.6, -9.4, 1, 1.1);
    plant(3, 9.9, -13.4, 0.92, 5);
    plant(2, 12.6, -15.5, 1.05, 2.2);
    plant(4, 5.6, -25.6, 1, 1);
    plant(5, -8.2, -19, 1, 0);
    plant(6, 11, -24.4, 1, 0);
    plant(0, -3.4, -27.5, 1.02, 3);
    plant(5, -6.4, -33, 1.1, 1);
    plant(1, 10.2, -33, 1.1, 1);
    plant(6, -4.6, -43, 0.95, 2);
    plant(5, 9.5, -42.5, 1.05, 2);
    plant(2, -10.5, -3.2, 1, 5);
    plant(5, 13.4, -3.5, 1, 5);
    let tries = 0;
    while (all.length < 460 && tries++ < 14000) {
      const x = rng.float(-62, 62);
      const z = rng.float(-112, 64);
      const dark = darkness(x, z);
      const far = Math.hypot(x, z + 10) > 45;
      const kind =
        dark > 0.25 || rough(x, z, 24) > 0.12
          ? rng.int(5, 7)
          : rng.next() < 0.3
            ? rng.int(3, 4)
            : rng.int(0, 2);
      const r = kind > 6 ? 1.7 : kind > 4 ? 2.6 : kind > 2 ? 2 : 3.6;
      if (trailDistance(x, z) < 3.4 + r * 0.55) continue;
      if (
        clearing(x, z, { ...CAMP, r: CAMP.r + 3 }, 1) > 0 ||
        clearing(x, z, { ...CAMPSITE, r: 5.6 }, 1) > 0
      )
        continue;
      if (Math.hypot(x - TOWER.x, z - TOWER.z) < 9) continue;
      // The way the eye goes, from behind the player to the tower, stays open.
      const open = Math.abs(x - (2.2 + (TOWER.x - 2.2) * (-z / 78)));
      if (z < -12 && z > TOWER.z + 4 && open < 3.6 + r * 0.7) continue;
      const gap = dark > 0.25 ? 0.62 : far ? 0.8 : 1.12;
      if (all.some((t) => Math.hypot(t.x - x, t.z - z) < (t.r + r) * gap)) continue;
      plant(kind, x, z, rng.float(0.82, 1.18));
    }
    for (const k of kinds) {
      const models = ([0, 1, 2] as const).map(k.model);
      const levels = (part: 'wood' | 'leaves') =>
        models.map((m, i) => ({ geometry: m[part], until: [13, 20, 400][i]! }));
      // A tree is its own cell: each changes model by itself.
      const o = { cell: 1, reach: 20 };
      const shade = models[0]!.shade();
      this.scatter(k.wood, levels('wood'), k.at, {
        ...o,
        casters: [{ geometry: models[1]!.wood, material: k.wood }],
      });
      this.scatter(leaves, levels('leaves'), k.at, {
        ...o,
        casters: [{ geometry: shade, material: leaves, depth: this.gaps }],
      });
    }
    // Every broad trunk near the way has opened, and all of them face it.
    const holes: Placed[] = [];
    for (const [i, k] of kinds.slice(0, 3).entries())
      for (const t of k.at) {
        if (trailDistance(t.x, t.z) > 13 && Math.hypot(t.x, t.z) > 16) continue;
        let near = 0;
        TRAIL_LINE.forEach((p, k) => {
          const best = TRAIL_LINE[near]!;
          if (Math.hypot(p.x - t.x, p.z - t.z) < Math.hypot(best.x - t.x, best.z - t.z)) near = k;
        });
        // Turned a little back along the way, to whoever is coming from the camp.
        const to = TRAIL_LINE[Math.max(0, near - 12)]!;
        const yaw = Math.atan2(to.x - t.x, to.z - t.z);
        const out = (0.42 + i * 0.05) * 1.02 * t.size;
        holes.push({
          x: t.x + Math.sin(yaw) * out,
          z: t.z + Math.cos(yaw) * out,
          yaw,
          size: t.size,
        });
      }
    this.scatter(wood, [{ geometry: hollow('hollow', ['#8a6a52', '#4b3a34']), until: 90 }], holes, {
      sink: -1.75,
    });
    kinds.forEach((k, i) => {
      const r = i < 3 ? 0.55 : i < 5 || i > 6 ? 0.2 : 0.42;
      for (const t of k.at) this.posts.push({ x: t.x, z: t.z, r: r * t.size });
    });
    // The whole foot of the tower: among its beams the camera sees nothing else.
    this.posts.push({ ...TOWER, r: 7.5 });
    this.trunks = all;
  }

  private trunks: { x: number; z: number; r: number }[] = [];
  private left: { x: number; z: number; clear: number }[] = [];
  private readonly lanterns: Vector3[] = [];

  /** What people left behind, and who stands far back in the dark places. */
  private leave(props: Material): void {
    const shapes = Object.fromEntries(
      Object.entries(TRACES).map(([k, make]) => [k, make()]),
    ) as Record<TraceKind, Trace>;
    const all = leaveTraces(this.trunks, TRAIL_LINE);
    for (const [kind, t] of Object.entries(shapes)) {
      const at = all.filter((o) => o.kind === kind).map((o) => ({ ...o, size: 1 }));
      this.scatter(props, [{ geometry: t.shape, until: 48 }], at, {
        cell: 1,
        reach: 3.6,
        castWithin: 20,
        casters: [{ geometry: t.shape, material: props }],
      });
      for (const { x, z, yaw } of at) {
        this.left.push({ x, z, clear: t.clear });
        this.posts.push({ x, z, r: t.solid });
        if (!t.lamp) continue;
        const [a, y, b] = t.lamp;
        this.lanterns.push(
          new Vector3(
            x + a * Math.cos(yaw) + b * Math.sin(yaw),
            groundHeight(x, z) + y,
            z - a * Math.sin(yaw) + b * Math.cos(yaw),
          ),
        );
      }
    }
    // From every broad tree that reaches over the trail.
    const hung: Placed[] = [];
    for (const t of this.trunks) {
      const d = trailDistance(t.x, t.z);
      if (t.r < 3 || d > 26) continue;
      const to = nearest(t.x, t.z);
      const out = Math.min(2.7, d - 0.4);
      const [x, z] = [t.x + ((to.x - t.x) / d) * out, t.z + ((to.z - t.z) / d) * out];
      if (hung.every((o) => Math.hypot(o.x - x, o.z - z) > 9))
        hung.push({ x, z, yaw: x * 7 + z, size: 1 });
    }
    const strung = hanging();
    this.scatter(props, [{ geometry: strung, until: 45 }], hung, {
      cell: 1,
      reach: 6.5,
      casters: [{ geometry: strung, material: props }],
    });
    // Among close trees there is no room for more, so things hang from the boughs: up to three
    // round a conifer, one on the rest, and more the further you stray. None over camp or trail.
    const tied: Placed[][] = [[], [], []];
    const rng = createRng('look-trial/tied');
    for (const t of this.trunks) {
      // Young trees are too short to hang anything from.
      if (t.r < 2 || trailDistance(t.x, t.z) > 26) continue;
      const boughs = t.r === 2.6;
      const turn = rng.float(0, 6.283);
      for (let side = 0; side < (boughs ? 3 : 1); side++) {
        const a = turn + side * 2.09 + rng.float(-0.4, 0.4);
        const out = boughs ? rng.float(3, 3.5) : rng.float(1.1, 1.8);
        const [x, z] = [t.x + Math.sin(a) * out, t.z + Math.cos(a) * out];
        if (rng.next() > 0.3 + 0.7 * smooth(3, 9, trailDistance(x, z))) continue;
        if (trailDistance(x, z) < 2.6 || clearing(x, z, { ...CAMP, r: CAMP.r + 1 }, 1) > 0)
          continue;
        // Two of sticks to every rag. Broad trees hang theirs from higher up.
        const kind = rng.next() < 0.2 ? 2 : boughs ? 0 : 1;
        tied[kind]!.push({ x, z, yaw: a, size: rng.float(0.88, 1.12) });
      }
    }
    [stickman(), stickman(5.2), rag(4)].forEach((geometry, i) =>
      this.scatter(props, [{ geometry, until: 24 }], tied[i]!, { cell: 1, reach: 5.4, from: 2.6 }),
    );
    // One at the near edge of every dark place, turned to the trail; gone within 13 m of you.
    const watchers = DARK_PLACES.map(([x, z, r]) => {
      const near = nearest(x, z);
      const d = Math.hypot(near.x - x, near.z - z);
      const yaw = Math.atan2(near.x - x, near.z - z);
      return {
        x: x + ((near.x - x) / d) * r * 0.5,
        z: z + ((near.z - z) / d) * r * 0.5,
        yaw,
        size: 1,
      };
    });
    const pair = mergeGeometries(
      [-1, 1].map((s) => new SphereGeometry(0.02, 8, 6).translate(0.05 + s * 0.045, 2.77, 0.115)),
    );
    const far = { cell: 1, reach: 3, from: 13 };
    this.scatter(props, [{ geometry: watcher(), until: 80 }], watchers, far);
    this.scatter(this.eyes, [{ geometry: pair, until: 80 }], watchers, far);
  }

  /** The nearest lanterns light what is round them. */
  private lamps(eye: Vector3): void {
    this.lanterns.sort((a, b) => a.distanceToSquared(eye) - b.distanceToSquared(eye));
    T.ltLamps.value.forEach((v, i) => {
      const at = this.lanterns[i];
      if (at) v.set(at.x, at.y, at.z, 1.9 * (1 - T.ltDay.value));
    });
  }

  private readonly posts: Post[] = [
    { x: CAMPSITE.x + 0.9, z: CAMPSITE.z - 1.4, r: 1.7 },
    { x: -1.75, z: -19.4, r: 0.3 },
  ];

  private undergrowth(leaves: Material, stones: Material, hearth: Material): void {
    const rng = createRng('look-trial/undergrowth');
    const nearTrunk = (x: number, z: number) => {
      let d = 99;
      for (const t of this.trunks) d = Math.min(d, Math.hypot(t.x - x, t.z - z));
      return d;
    };
    /** 0 right by something people left, 1 from its clear edge (times `k`) outwards. */
    const beside = (x: number, z: number, k = 1) => {
      let out = 1;
      for (const o of this.left)
        out = Math.min(
          out,
          smooth(o.clear * k * 0.8, o.clear * k * 1.15, Math.hypot(o.x - x, o.z - z)),
        );
      return out;
    };
    /** Keep a spot with chance `want(x, z)`, and only `gap` from its own kind. */
    const grow = (
      count: number,
      area: readonly [x0: number, x1: number, z0: number, z1: number],
      gap: number,
      size: readonly [number, number],
      want: (x: number, z: number, d: number, r: Rng) => number,
    ): Placed[] => {
      const out: Placed[] = [];
      const grid = new Map<string, Placed[]>();
      const cell = (v: number) => Math.floor(v / Math.max(gap, 0.2));
      for (let i = 0; i < count; i++) {
        const x = rng.float(area[0], area[1]);
        const z = rng.float(area[2], area[3]);
        const d = trailDistance(x, z);
        if (rng.next() >= Math.min(1, Math.max(0, want(x, z, d, rng)))) continue;
        let clash = false;
        for (let a = -1; a <= 1 && !clash; a++)
          for (let b = -1; b <= 1 && !clash; b++)
            for (const p of grid.get(`${cell(x) + a},${cell(z) + b}`) ?? [])
              if (Math.hypot(p.x - x, p.z - z) < gap) clash = true;
        if (clash) continue;
        const p = {
          x,
          z,
          yaw: rng.float(0, 6.28),
          size: rng.float(size[0], size[1]),
          tint: rng.float(-0.25, 0.14),
        };
        out.push(p);
        const key = `${cell(x)},${cell(z)}`;
        grid.set(key, [...(grid.get(key) ?? []), p]);
      }
      return out;
    };
    const drift = (x: number, z: number, s: number, o: number) =>
      smooth(0.05, 0.38, rough(x + o, z - o, s));
    const off = (x: number, z: number, d: number) => 1 - smooth(0.12, 0.5, worn(x, z, d));
    const split = (list: Placed[], n: number): Placed[][] => {
      const out: Placed[][] = Array.from({ length: n }, () => []);
      for (const p of list) out[rng.int(0, n - 1)]!.push(p);
      return out;
    };
    const near: [number, number, number, number] = [-16, 18, -64, 18];
    const wide: [number, number, number, number] = [-34, 34, -72, 34];

    // First, so that no grass comes up through a leaf.
    const hostas = grow(6000, near, 0.42, [0.55, 1.15], (x, z, d) => {
      const open = Math.max(
        clearing(x, z, { ...CAMP, r: CAMP.r - 1.5 }, 2),
        clearing(x, z, { ...CHAIRS, r: 2.6 }, 1),
      );
      return (
        off(x, z, d) *
        (1 - open) *
        smooth(1.5, 2.1, d) *
        drift(x, z, 2.7, 140) *
        0.55 *
        beside(x, z)
      );
    });
    const byCell = new Map<string, Placed[]>();
    for (const p of hostas) {
      const key = `${Math.round(p.x)},${Math.round(p.z)}`;
      byCell.set(key, [...(byCell.get(key) ?? []), p]);
    }
    const fromHosta = (x: number, z: number) => {
      for (let a = -1; a <= 1; a++)
        for (let b = -1; b <= 1; b++)
          for (const p of byCell.get(`${Math.round(x) + a},${Math.round(z) + b}`) ?? [])
            if (Math.hypot(p.x - x, p.z - z) < 0.62 * p.size) return 0;
      return 1;
    };

    // Grass: thick on the banks and in drifts, thinning to nothing at the trail's lip.
    const turf = grow(47000, near, 0.13, [0.7, 1.25], (x, z, d) => {
      const lip = Math.exp(-(((d - 1.75) / 0.7) ** 2));
      const camp = clearing(x, z, CAMP, 4);
      return (
        off(x, z, d) *
        (0.34 + 0.7 * drift(x, z, 3.1, 0) + 0.7 * lip) *
        (1 - 0.2 * camp) *
        (1 - 0.8 * darkness(x, z)) *
        (1 - clearing(x, z, CHAIRS, 1.2)) *
        (0.3 + 0.7 * beside(x, z, 0.6)) *
        fromHosta(x, z)
      );
    });
    const tufts = [0, 1, 2].map((i) =>
      (
        [
          [15, 1, 3, 7],
          [9, 1.6, 2, 14],
          [5, 2.6, 1, 30],
        ] as const
      ).map(([blades, wide, segments, until]) => ({
        geometry: grass(`turf${i}`, {
          blades,
          height: 0.34 + i * 0.09,
          width: 0.026 * wide,
          radius: 0.17,
          segments,
          root: '#294a30',
          tip: i === 1 ? '#b4bd5a' : '#8fab48',
        }),
        until,
      })),
    );
    split(turf, 3).forEach((at, i) => this.scatter(leaves, tufts[i]!, at, { tilt: 0.6 }));
    const farTurf = grow(14500, wide, 0.3, [0.8, 1.25], (x, z, d) =>
      x > near[0] && x < near[1] && z > near[2] && z < near[3]
        ? 0
        : off(x, z, d) * (0.35 + 0.65 * drift(x, z, 4, 0)) * (1 - darkness(x, z)),
    );
    const farGrass = (blades: number, width: number, segments: number) =>
      grass('far', {
        blades,
        height: 0.42,
        width,
        radius: 0.26,
        segments,
        root: '#294a30',
        tip: '#94aa4c',
      });
    this.scatter(
      leaves,
      [
        { geometry: farGrass(9, 0.036, 2), until: 16 },
        { geometry: farGrass(5, 0.09, 1), until: 60 },
      ],
      farTurf,
      { tilt: 0.6, cell: 5 },
    );

    // Ferns in banks of their own, under the trees and along the trail's shoulders.
    const ferns = grow(6500, wide, 0.5, [0.6, 1.25], (x, z, d) => {
      const shoulder = Math.exp(-(((d - 3) / 1.3) ** 2));
      const trunk = Math.exp(-((nearTrunk(x, z) / 1.7) ** 2));
      const open = Math.max(
        clearing(x, z, { ...CAMP, r: CAMP.r + 0.5 }, 3),
        clearing(x, z, CAMPSITE, 2),
        clearing(x, z, { ...CHAIRS, r: 2.6 }, 1),
      );
      return (
        off(x, z, d) *
        (1 - open) *
        smooth(1.7, 2.5, d) *
        beside(x, z, 0.8) *
        (drift(x, z, 4.6, 60) * (0.35 + 0.6 * shoulder) + 0.6 * trunk)
      );
    });
    split(ferns, 2).forEach((at, i) =>
      this.scatter(
        leaves,
        this.levels((d) => fern(`fern${i}`, 0.95, FERN, d), [9, 16, 60]),
        at,
        {
          tilt: 0.5,
          casters: [{ geometry: fern(`fern${i}`, 0.95, FERN, 1), material: leaves }],
          castWithin: 16,
        },
      ),
    );

    this.scatter(
      leaves,
      this.levels((d) => rosette('hosta', 0.52, HOSTA, [5, 3, 2][d]), [8, 16, 40]),
      hostas,
      {
        tilt: 0.7,
        casters: [{ geometry: rosette('hosta', 0.52, HOSTA, 2), material: leaves }],
        castWithin: 12,
      },
    );

    const bushes = grow(1900, wide, 1.7, [0.75, 1.5], (x, z, d) => {
      const open = Math.max(
        clearing(x, z, { ...CAMP, r: CAMP.r + 1.6 }, 2),
        clearing(x, z, { ...CAMPSITE, r: 5.4 }, 2),
      );
      return (1 - open) * smooth(3.1, 4.4, d) * drift(x, z, 6, 220) * 0.7 * beside(x, z, 1.3);
    });
    // One shrub in fifteen has turned.
    for (const p of bushes) if (rng.next() < 1 / 15) p.tint = rng.float(0.8, 1.05);
    split(bushes, 2).forEach((at, i) => {
      const bush = (d: Detail) =>
        shrub(`bush${i}`, 0.95, i ? LIME : BUSH, i ? 'small' : 'broad', d);
      this.scatter(leaves, this.levels(bush, [9, 15, 80]), at, {
        reach: 1.6,
        casters: [{ geometry: bush(2), material: leaves }],
      });
    });

    const flowers = grow(4400, near, 0.24, [0.75, 1.25], (x, z, d) => {
      const open = clearing(x, z, { ...CAMP, r: CAMP.r - 0.5 }, 2);
      return (
        off(x, z, d) *
        (1 - open) *
        smooth(1.6, 2.1, d) *
        smooth(0.3, 0.55, rough(x - 90, z + 33, 3.6)) *
        (1 - clearing(x, z, { ...CAMPSITE, r: 7 }, 2)) *
        0.5
      );
    });
    split(flowers, 2).forEach((at, i) =>
      this.scatter(
        leaves,
        this.levels(
          (d) => spike(`spike${i}`, i ? 0.8 : 1.05, i ? '#e9d9ef' : '#b56bb8', FERN, d),
          [9, 36],
        ),
        at,
      ),
    );

    // Stones bedded in the banks, small ones along the trail, a few big ones by hand.
    const boulder = (i: number, d: Detail) =>
      stone(`stone${i}`, 13, 0.86, '#a29b98', undefined, [7, 3, 1][d]);
    const rocks: Placed[] = [
      { x: -1.7, z: -7.4, yaw: 0.4, size: 0.62 },
      { x: -2.5, z: -8.1, yaw: 2.4, size: 0.36 },
      { x: 5.9, z: -9.6, yaw: 1.4, size: 0.8 },
      { x: 6.7, z: -9, yaw: 3.4, size: 0.4 },
      { x: -2.1, z: -20.5, yaw: 1, size: 1 },
      { x: 6.9, z: -28, yaw: 2, size: 0.7 },
      { x: 1.6, z: -33.4, yaw: 5, size: 1.1 },
      { x: 7.4, z: -36, yaw: 5, size: 1.2 },
      ...grow(
        700,
        wide,
        1.2,
        [0.14, 0.5],
        (x, z, d) =>
          (1 - clearing(x, z, CAMP, 3)) *
          smooth(1.3, 1.9, d) *
          (0.06 + 0.35 * Math.exp(-(((d - 1.9) / 0.6) ** 2))),
      ),
    ];
    const ring: Placed[] = [];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * 6.283 + rng.float(-0.1, 0.1);
      ring.push({
        x: Math.cos(a) * 0.78,
        z: Math.sin(a) * 0.78,
        yaw: rng.float(0, 6),
        size: rng.float(0.2, 0.28),
      });
    }
    const cobble = stone('hearth', 6, 0.86, '#a29b98', 0.82, 7);
    this.scatter(hearth, [{ geometry: cobble, until: 60 }], ring, {
      sink: 0.1,
      casters: [{ geometry: stone('hearth', 6, 0.86, '#a29b98', 0.82, 2), material: hearth }],
    });
    // Pebbles kicked to the trail's edges, and a few leaves down, thickest beside the way.
    const grit = grow(
      5200,
      near,
      0.09,
      [0.018, 0.062],
      (x, z, d) =>
        worn(x, z, d) *
        (0.05 + 0.6 * smooth(0.55, 1.4, d) + 0.5 * smooth(0.2, 0.6, rough(x, z, 1.3))),
    );
    this.scatter(
      hearth,
      this.levels((d) => stone('grit', 7, 0.7, '#b3a08c', 0.7, [2, 1][d]), [7, 20]),
      grit,
      { sink: 0.15 },
    );
    const FALLEN = ['#8f9a42', '#a8a04a', '#7b6a3a', '#6f7f3c', '#b98a3c'];
    const down = grow(1100, [-12, 14, -30, 16], 0.34, [0.85, 1.25], (x, z, d) => {
      const trunk = Math.exp(-((nearTrunk(x, z) / 3.4) ** 2));
      const fire = smooth(1.2, 2.6, Math.hypot(x, z));
      return (
        fire *
        (0.2 + 0.4 * smooth(0.1, 0.55, rough(x + 7, z, 2.1)) + 0.5 * trunk) *
        (0.35 + 0.65 * smooth(0.3, 1.5, d))
      );
    });
    split(down, 2).forEach((at, i) =>
      this.scatter(
        leaves,
        this.levels((d) => fallen(`fallen${i}`, 7 + i * 4, 0.36, FALLEN, d), [7, 26]),
        at,
        { tilt: 1 },
      ),
    );
    split(rocks, 3).forEach((at, i) =>
      this.scatter(
        stones,
        this.levels((d) => boulder(i, d), [9, 22, 80]),
        at,
        { sink: 0.22, casters: [{ geometry: boulder(i, 1), material: stones }] },
      ),
    );
  }

  private levels(make: (detail: Detail) => BufferGeometry, until: readonly number[]): Level[] {
    return until.map((m, d) => ({ geometry: make(d as Detail), until: m }));
  }

  /** Before the player's input is sent: round the trees, and not out of the forest. */
  steer(cmd: { moveX: number; moveY: number; yaw: number }, at: { x: number; z: number }): void {
    steer(cmd, at, this.posts);
  }

  /**
   * Where the beam points. The game aims it at the ground the crosshair is on, some 18 m ahead: here
   * a bank or a figure stands in the way long before, and took the light on its feet. This is the
   * same line of sight, 7 m ahead of the player, where a figure's chest is.
   */
  aimBeam(eye: Vector3, at: { x: number; z: number }, point: Vector3): void {
    const all = Math.hypot(point.x - eye.x, point.z - eye.z);
    const want = Math.hypot(at.x - eye.x, at.z - eye.z) + 7;
    if (all > want)
      point
        .sub(eye)
        .multiplyScalar(want / all)
        .add(eye);
    // The lamp hangs at the hip: a little higher, and it finds a face as well as a chest.
    point.y += 0.4;
  }

  /** Once a frame, after the camera has moved: draws only what it sees. */
  cull(camera: Camera): void {
    this.lamps(camera.position);
    this.plants.update(camera);
  }

  heightAt(x: number, z: number): number {
    return groundHeight(x, z);
  }

  /** Grade and exposure for this frame's daylight, over the game's own look (`Atmosphere.tune`). */
  tune = (look: LookSettings): void => {
    const d = look.sky.daylight;
    look.post.exposure = 1;
    look.post.vignette = 0.32 - 0.06 * d;
    look.post.grain = 0.035;
    look.post.bloomIntensity = 0.55;
    look.post.bloomThreshold = 0.95;
    look.moon.cloudShade = 0;
    look.day.shafts = 0;
    // By day the camp fire is a flame, not a lamp.
    look.fire.intensity = 14 - 10 * d;
    look.fire.kelvin = 2550;
    // The trial's trail is pale: the game's beam burns it white, and by day a torch barely shows.
    const f = look.flashlight;
    f.intensity = BEAM.intensity * (0.55 - 0.5 * d);
    f.upright.intensity = BEAM.upright * (0.55 - 0.5 * d);
    const g = look.post.grade;
    g.saturation = 1 - 0.14 * d;
    g.contrast = 1.05 + 0.03 * d;
    g.shadowTint = { r: -0.004 * d, g: 0.004, b: 0.012 };
    g.highlightTint = { r: 1.02, g: 1, b: 0.97 };
  };

  /** The sun or moon, and the light of the sky and the ground. After the atmosphere's own update. */
  light(key: DirectionalLight, sky: HemisphereLight, daylight: number, dt: number): void {
    setScript(daylight);
    this.figures.light(daylight);
    T.ltTime.value += dt;
    const mix = (a: string, b: string, out: Color) =>
      out.setStyle(b, SRGBColorSpace).lerp(scratch.setStyle(a, SRGBColorSpace), daylight);
    const { day, night } = SCRIPT;
    const n = (a: number, b: number) => b + (a - b) * daylight;
    mix(day.sun, night.sun, key.color);
    key.position.copy(key.target.position).addScaledVector(T.ltSunDir.value, 60);
    key.intensity = n(day.sunPower, night.sunPower);
    // By the fire, hard moon shadows would show as rust-red stains.
    key.shadow.intensity = n(1, 0.62);
    mix(day.sky, night.sky, sky.color);
    mix(day.bounce, night.bounce, sky.groundColor);
    sky.intensity = n(day.skyPower, night.skyPower);
    this.eyes.color.set('#c4d48a').multiplyScalar(0.55 + 2 * (1 - daylight));
    // One window at the top of the tower is lit, at night only.
    this.glass.color.setRGB(3.4, 1.75, 0.55).multiplyScalar(1 - daylight);
    if (daylight > 0.99) this.glass.color.set('#7f8d88'); // nobody home
  }

  dispose(): void {
    this.root.traverse((o) => (o as Mesh).geometry?.dispose());
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    this.player.dispose();
    this.root.removeFromParent();
  }
}
const nearest = (x: number, z: number) =>
  TRAIL_LINE.reduce((a, p) =>
    Math.hypot(p.x - x, p.z - z) < Math.hypot(a.x - x, a.z - z) ? p : a,
  );
const scratch = new Color();
const BEAM = {
  intensity: DEFAULT_LOOK.flashlight.intensity,
  upright: DEFAULT_LOOK.flashlight.upright.intensity,
};
