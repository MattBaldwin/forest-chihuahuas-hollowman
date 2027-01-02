import type { Phase } from '@fch/protocol';
import { createRng, type Rng } from '@fch/shared';
import type { WorldStamp } from '@fch/worldgen';
import {
  Box3,
  BufferAttribute,
  type BufferGeometry,
  type Camera,
  type PerspectiveCamera,
  Color,
  type DirectionalLight,
  Group,
  type HemisphereLight,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  InstancedBufferAttribute,
  type Texture,
  Vector3,
  type MeshStandardMaterial,
  InstancedMesh,
  type Object3D,
  type SpotLight,
  Sphere,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_LOOK, type LookSettings } from '../../engine/look/look-settings';
import type { QualityPreset } from '../../engine/quality';
import { setDetailDistance } from './body';
import { type Figures, FigureSet, loadFigures } from './figures';
import { amongst } from './footing';
import { Stalker } from './stalker';
import { lampMap } from './lamp-map';
import { airReach, landBeam, LitAir, lowestLook } from './beam';
import { Glances } from './glances';
import { type Ground, createGround, drawnHeight } from './ground';
import {
  CAMP,
  CABIN_AT,
  CAMPSITE,
  CHAIRS,
  clearing,
  offBox,
  closing,
  STAIRS,
  STANDING,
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
import { dappledDepth, glowMaterial, trialMaterial } from './material';
import { Soles, TrialPlayer } from './player';
import type { CameraCollider } from '../../camera/camera-collider';
import {
  type Block,
  GroundCollider,
  Rise,
  type Going,
  HEAD_HIGH,
  LOOKS_OVER,
  type Mound,
  moundOf,
  Shoulder,
  STAND_OFF,
  COMES_IN,
} from './boom';
import { type Hold, Openings, type Shape, shapeOf } from './openings';
import {
  broadleaf,
  clover,
  conifer,
  type Detail,
  fallen,
  fern,
  grass,
  hollow,
  isSolid,
  type LeafColors,
  roots,
  rosette,
  shrub,
  spike,
  stone,
  type TreeDetail,
  type TreeModel,
  twigs,
} from './plants';
import {
  farTrees,
  goldenDusk,
  nearFirst,
  opaqueGrass,
  overShoulder,
  plainNear,
  unshadedCover,
} from './flag';
import { hangings, type Perch, ROPES } from './hang';
import { bodiesOf, CABIN, solids } from './building';
import { furnish } from './furnish';
import { houseMaterial } from './house-look';
import { Cutaway } from './cutaway';
import { grove, thinned, type Tree, GIRTH, YOUNG } from './grove';
import { Spots } from './near';
import { type Footprint, Footprints, footprint, TALL } from './footprints';
import { boulder, pebble, ROCK_SINK } from './rocks';
import { keepSafe, type Safe } from './safe-ground';
import { LAST, type Caster, type Level, Scatter, triangles } from './scatter';
import { type Edge, edgeOf, TRUNK } from './edge';
import { type DrawnAs, stampOf } from './stamp';
import type { Standing } from './solids';
import place from './stamp.json';
import { pastEdge, type Post, type Slab, steer, WOOD } from './steer';
import { BEHIND, CANVAS, chair, log, type SetPiece, tent, tower, windfall } from './set';
import { createSky } from './sky';
import { type Painted, painting } from './textures';
import { atOnce, inParts, type Parts } from './parts';
import {
  boot,
  campLeavings,
  clearOfHoles,
  hanging,
  rag,
  stickman,
  breadth,
  type Left,
  leaveTraces,
  leftBoots,
  OWNERS,
  type Trace,
  type TraceKind,
  TRACES,
  watcher,
  watchers,
  GONE,
} from './traces';
import { copyMoment, moment } from './moment';
import { evening, torchlight } from './script';
import { dims, plain, Twilight } from './twilight';
import { setMoment, T } from './uniforms';
import { PLAYABLE_BUILD } from '../../net/playable-build';
import type { SightShapes } from '../foe-sight';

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
  /** Drawn out by this much one way and in the other, so that a bank of plants is not one of them. */
  wide?: number;
  /** From its foot to that of the trunk it steps behind (m); in the middle how thick that is. */
  trunk?: [number, number, number];
}

/** How far detail reaches on the Low preset, against 1 on the others. */
const LOW_DETAIL = 0.42;
/** What people made keeps its finest model out to here (m), on Low and otherwise. */
const KEEP = { low: 6, high: 12 } as const;
/** Ground with nothing growing within this of it is bare (m). */
const BARE = 0.24;
/** And what covers the ground, out to here (m): the player's feet are 4 m from the camera. */
const FEET = { low: 4, high: 8 } as const;

/** What can be gathered or searched here, which plants keep clear of: metres. */
const FOUND = [
  ...place.nodes.map((n) => ({ x: n.x, z: n.z, r: 0.62 * n.size })),
  ...place.sites.flatMap((s) => s.parts.map((p) => ({ x: p.x, z: p.z, r: 0.42 }))),
];

/** What the forest's things are made of. */
type Surface =
  | 'leaves'
  | 'wood'
  | 'pale'
  | 'pine'
  | 'stones'
  | 'hearth'
  | 'timber'
  | 'canvas'
  | 'black'
  | 'pane'
  | 'props'
  | 'seat';

/**
 * How long a tree takes from one model to the next (s). In half a second its crown changed shape
 * before one's eyes: all of its leaves came and went within five pictures.
 */
const TREE_TAKES = 1.5;

/**
 * One piece as one untinted instance: the scatter draws these materials instanced, and a plain mesh
 * of one would link a shader program of its own. White leaves its colour as it is.
 */
function instanced(geometry: BufferGeometry, material: Material): InstancedMesh {
  const mesh = new InstancedMesh(geometry, material, 1);
  mesh.setColorAt(0, UNTINTED);
  // Culled as one thing: an instanced mesh with no sphere of its own is never left out.
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * The look trial's scene (#315): replaces the terrain, forest, sites and sky of the real game when
 * `?look=trial` is on. Presentation only: the authority still walks its own (nearly flat) ground,
 * and `lift` says how much higher the sculpted ground is where a figure stands.
 */
/** What one sees through one gap of the closed edge after the other: mostly just trees. */
const SEEN: readonly (TraceKind | null)[] = [
  'lanternPost',
  null,
  'greenTent',
  'lanternPost',
  null,
  'loneChair',
];

/** How much steeper the camera looks down in a room (rad). */
const LOWER = (5 * Math.PI) / 180;

export class LookTrial {
  readonly root = new Group();
  readonly player: TrialPlayer;
  private readonly plants: Scatter;
  private readonly textures: Texture[] = [];
  private readonly materials: Material[] = [];
  private readonly glass: MeshBasicMaterial;
  /** Candles behind glass, at night only. */
  private readonly flames: MeshBasicMaterial;
  private readonly gaps: Material;
  /** Where trees end, before the preset's scale (m). */
  private readonly farthest: number;
  private readonly air: LitAir | null = null;
  private readonly lurker: Material;

  /** The sculpted player's shapes, to hand to the constructor. */
  static readonly loadPlayer = (): Promise<TrialPlayer> => TrialPlayer.load();

  static readonly loadFigures = loadFigures;
  private readonly figures: FigureSet;
  private stalker!: Stalker;
  private readonly shadows: boolean;
  private readonly keep: number;
  private readonly feet: number;
  private readonly detail: number;
  /** How far off a lantern shows (m). */
  private readonly sight: number;
  /** With `&grass=opaque`: which material solid plants trade for which. */
  private readonly ground: Object3D;
  private readonly opaque: { from: Material; to: Material } | null = null;
  /** With `&cover=unshaded` (#412): ground cover's own leaves, with no shadow lookups. */
  private readonly cover: Material | null = null;

  /** What is still to be put up: all of it, until the constructor or `build` has run it. */
  private readonly rest: Parts;

  /** Like the constructor, but it lets the browser draw every so often: it takes seconds. */
  static async build(
    quality: QualityPreset,
    player: TrialPlayer,
    figures: Figures,
    pause: () => Promise<void>,
  ): Promise<LookTrial> {
    const painted = await inParts(painting(), pause);
    const trial = new LookTrial(quality, player, figures, painted, true);
    await pause();
    await inParts(trial.rest, pause);
    return trial;
  }

  /** `later`: whoever makes it runs `rest`. */
  constructor(
    quality: QualityPreset,
    player: TrialPlayer,
    figures: Figures,
    painted: Painted = atOnce(painting()),
    later = false,
  ) {
    const { drawDistance, shadows, moonShadowExtent } = quality;
    amongst(this.posts, this.slabs);
    // On Low the far treelines (`sky.ts`) stand in for trees past about 63 m.
    this.detail = quality.level === 'LOW' ? LOW_DETAIL : 1;
    this.sight = quality.level === 'LOW' ? 60 : 90;
    this.farthest = quality.level === 'LOW' ? 63 / LOW_DETAIL : 400;
    this.shadows = shadows;
    this.keep = quality.level === 'LOW' ? KEEP.low : KEEP.high;
    this.feet = quality.level === 'LOW' ? FEET.low : FEET.high;
    this.plants = new Scatter(
      this.detail,
      shadows ? moonShadowExtent + 10 : 0,
      quality.level === 'LOW' ? 275_000 : 695_000,
      quality.level === 'LOW' ? 11_000 : 16_000,
      T.ltSunDir.value,
    );
    T.ltShade.value = moonShadowExtent + 10;
    this.player = player;
    this.root.name = 'look-trial';
    this.root.add(this.plants.root);
    // Low has no shader program to spare: it keeps the game's own cone.
    if (quality.level !== 'LOW') {
      this.air = new LitAir();
      this.root.add(this.air.mesh);
      this.materials.push(this.air.mesh.material);
    }
    setMoment(plain(1, this.moment));
    this.textures.push(...Object.values(painted));
    const ground = createGround(painted);
    this.ground = ground.mesh;
    T.ltHearth.value.set(0, drawnHeight(0, 0) + 0.8, 0);
    this.drawNearFirst(nearFirst());
    this.root.add(ground.mesh, createSky(drawDistance * 0.9));
    const { leaves: atlas, bark, birch, rock, plates } = painted;
    const tone = new Color(1.5, 1.5, 1.5);
    const leaves = trialMaterial({ leaves: atlas, through: 0.7, wind: true, color: tone });
    if (opaqueGrass()) {
      const solid = trialMaterial({
        leaves: atlas,
        solid: true,
        through: 0.7,
        wind: true,
        color: tone,
      });
      this.materials.push(solid);
      this.opaque = { from: leaves, to: solid };
    }
    if (unshadedCover()) {
      this.cover = trialMaterial({
        leaves: atlas,
        through: 0.7,
        wind: true,
        color: tone,
        unshaded: true,
      });
      this.materials.push(this.cover);
    }
    const wood = trialMaterial({
      detail: bark,
      lay: 'uv',
      scale: 0.62,
      tone: 0.75,
      bump: 1.5,
      moss: '#56712f',
      mossAmount: 0.32,
      opens: true,
    });
    const pine = trialMaterial({
      detail: plates,
      lay: 'uv',
      scale: 0.62,
      tone: 0.75,
      bump: 1.5,
      moss: '#56712f',
      mossAmount: 0.32,
      opens: true,
    });
    this.materials.push(pine);
    const pale = trialMaterial({
      detail: birch,
      lay: 'uv',
      nightly: 0.55,
      scale: 0.62,
      tone: 1,
      bump: 0.8,
      moss: '#7c9a3a',
      mossAmount: 0.3,
      opens: true,
    });
    const stones = trialMaterial({
      soft: 0.6,
      detail: rock,
      lay: 'bind',
      scale: 0.55,
      tone: 0.85,
      bump: 1.1,
      moss: '#66803a',
      mossAmount: 0.92,
      mossEdge: true,
    });
    const timber = trialMaterial({
      detail: bark,
      lay: 'uv',
      scale: 0.8,
      tone: 0.45,
      bump: 0.7,
      melts: true,
    });
    const canvas = trialMaterial({
      cloth: true,
      lay: 'uv',
      through: 0.35,
      twoSided: true,
      melts: true,
    });
    // As timber: nothing shows on black, and it needs no shader program of its own.
    const black = trialMaterial({ color: '#000', detail: bark, lay: 'uv', melts: true });
    this.glass = glowMaterial({ color: '#000' });
    this.flames = glowMaterial();
    // The tower's window never goes: plain, the same colour, and one shader program less.
    const pane = new MeshBasicMaterial({ fog: false });
    pane.color = this.glass.color;
    for (const m of [this.glass, this.flames])
      m.alphaToCoverage = quality.msaaSamples > 0 && !plainNear();
    this.gaps = dappledDepth(atlas);
    this.materials.push(
      this.gaps,
      leaves,
      wood,
      pale,
      stones,
      timber,
      canvas,
      black,
      this.glass,
      this.flames,
      pane,
    );

    const hearth = trialMaterial({
      detail: rock,
      lay: 'bind',
      scale: 0.55,
      tone: 0.85,
      bump: 1.1,
      color: '#c3a795',
    });
    this.materials.push(hearth);
    // The same surfaces for what can be gathered and searched, so it needs no shader of its own.
    this.bare = (color) =>
      trialMaterial({
        detail: rock,
        lay: 'bind',
        scale: 0.55,
        tone: 0.85,
        bump: 1.1,
        color,
        ducks: true,
      });
    this.cards = (map) => {
      const m = trialMaterial({ leaves: map, through: 0.7, wind: true, color: tone, thin: 2.4 });
      m.alphaToCoverage = leaves.alphaToCoverage;
      return m;
    };
    for (const m of [leaves, wood, pale, pine, timber, canvas])
      m.alphaToCoverage = quality.msaaSamples > 0 && !plainNear();
    if (this.cover) this.cover.alphaToCoverage = leaves.alphaToCoverage;
    // Everything people left is one material: timber, cloth and rope by their colours alone.
    const props = trialMaterial({
      detail: bark,
      lay: 'uv',
      scale: 0.8,
      tone: 0.45,
      bump: 0.6,
      twoSided: true,
      melts: true,
      cloth: 'marked',
    });
    props.alphaToCoverage = quality.msaaSamples > 0 && !plainNear();
    this.lurker = trialMaterial({ lurks: true });
    this.lurker.alphaToCoverage = quality.msaaSamples > 0;
    this.materials.push(props, this.lurker);
    const seat = trialMaterial({
      detail: bark,
      lay: 'uv',
      scale: 0.7,
      tone: 0.9,
      bump: 1.2,
      melts: true,
      edge: 2.8,
    });
    this.materials.push(seat);
    setDetailDistance(quality.level === 'LOW' ? 2.5 : 7);
    // For whoever asks what a mesh is made of.
    const named = { leaves, wood, pale, pine, stones, hearth, timber, canvas, black, props, seat };
    for (const [name, m] of Object.entries(named)) m.name = `trial-${name}`;
    this.figures = new FigureSet(figures);
    this.materials.push(...this.figures.materials);
    this.rest = this.raise(
      { leaves, wood, pale, pine, stones, hearth, timber, canvas, black, pane, props, seat },
      ground,
    );
    if (!later) atOnce(this.rest);
  }

  /** Puts up the forest and all that stands in it. */
  private *raise(m: Record<Surface, Material>, ground: Ground): Parts {
    const { leaves, wood, pale, pine, stones, hearth, timber, canvas, black, pane, props, seat } =
      m;
    yield* this.forest(leaves, wood, pale, pine);
    const put = (
      s: SetPiece,
      x: number,
      z: number,
      yaw: number,
      size = 1,
      span = 0,
      taken = false,
      /** The same piece in few triangles, for its shadow and from further than 14 m. */
      far?: SetPiece,
      /** What casts its shadow, if not `far`. */
      caster = far,
    ) => {
      const g = new Group();
      const fitted = [s.wood, s.cloth, far?.wood, far?.cloth];
      if (caster !== far) fitted.push(caster?.wood, caster?.cloth);
      if (span) for (const k of fitted) if (k) settle(k, { x, z, yaw, size }, span);
      // The tower is too big to vanish: it melts where the camera touches it.
      // Nor does a chair with someone in it: they would be left sitting on air.
      // Marked before the scatter gets them: it draws copies of what a shape has by then.
      if (!s.glass && !taken)
        this.hold(
          { x, z, yaw, size },
          whole([...fitted, s.black], s.cloth, size),
          shapeOf(
            [s.wood, s.cloth].filter((g) => g !== undefined),
            0.3,
          ),
        );
      // All of it goes through the scatter, single pieces too: drawn both ways, timber and canvas
      // would each need two shader programs.
      for (const [geometry, plain, dark, m] of [
        [s.wood, far?.wood, caster?.wood, timber],
        [s.cloth, far?.cloth, caster?.cloth, canvas],
      ] as const) {
        if (!geometry) continue;
        geometry.computeBoundingSphere();
        const ball = geometry.boundingSphere!;
        const reach = ball.radius + ball.center.length();
        const last = plain ?? geometry;
        // What does not go as a whole (see below) still throws a shadow without the gaps of leaves.
        const shade = s.glass || taken ? solid(last.clone()) : (dark ?? last);
        this.scatter(
          m,
          plain
            ? [
                { geometry, until: 14 },
                { geometry: last, until: 400 },
              ]
            : [{ geometry, until: 400 }],
          [{ x, z, yaw, size }],
          {
            cell: reach,
            reach,
            keep: this.keep,
            casters: [
              { geometry: shade, material: m, depth: this.gaps, ...(far && { behind: BEHIND }) },
            ],
          },
        );
      }
      if (s.black) g.add(instanced(s.black, black));
      if (s.glass) g.add(new Mesh(s.glass, pane));
      g.position.set(x, drawnHeight(x, z), z);
      g.rotation.y = yaw;
      g.scale.setScalar(size);
      this.root.add(g);
      this.stand([s.wood, s.cloth], { x, z, yaw, size });
    };
    yield;
    put(tower(), TOWER.x, TOWER.z, 0.12);
    yield;
    // The hollowed campsite: everything neat, every chair turned to face the dark.
    const plainTent = tent(undefined, undefined, undefined, true);
    const shadeTent = tent(undefined, undefined, undefined, 'shadow');
    put(tent(), CAMPSITE.x + 0.9, CAMPSITE.z - 1.4, -0.75, 1.12, 2, false, plainTent, shadeTent);
    // Four pale chairs in a perfect row, close by the trail, with their backs to it. One is taken.
    this.root.add(this.figures.root);
    const gap = DARK_PLACES[1]!;
    const row = CHAIRS;
    const toDark = Math.atan2(gap[0] - row.x, gap[1] - row.z);
    for (let i = 0; i < 4; i++) {
      const k = (i - 1.5) * 1.02;
      const [x, z] = [row.x + Math.cos(toDark) * k, row.z - Math.sin(toDark) * k];
      put(chair(CANVAS, i === 1), x, z, toDark, 1.12, 0.4, i === 1);
      this.posts.push({ x, z, r: 0.4, h: 1, shaped: true });
      if (i === 1) this.figures.place('sitting', x, groundHeight(x, z), z, toDark, 1.12);
      // In the playable build (#393) the live Hollowed are the threat: a staged one reads as one
      // more enemy, so the staged figures stay out.
      if (i === 1 && PLAYABLE_BUILD) this.figures.root.children.at(-1)!.visible = false;
    }
    // One more stands where the trail bends, facing whoever comes; and one guardian keeps watch.
    this.figures.place('standing', STANDING.x, 0, STANDING.z, 0.24, 1.1);
    this.stalker = new Stalker(this.figures.root.children.at(-1)!, STANDING, null);
    if (PLAYABLE_BUILD) this.figures.root.children.at(-1)!.visible = false;
    this.figures.place('guardian', 0.62, groundHeight(0.62, -2.15) - 0.005, -2.15, 0.45);
    // In the playable build the dog at the fire is a real crew member (#481): a placed one that
    // only blinks would look alive and not be.
    if (PLAYABLE_BUILD) this.figures.root.children.at(-1)!.visible = false;
    // By the fire, where the picture opens on bare earth.
    for (const [geometry, x, z, yaw, fallen, r] of [
      [campLeavings(), 4.25, -2.3, 2.5, 0, 0.45],
      // On its side: upright, a flashlight stands a second boot of shadow up behind it.
      [boot(), 2.45, -4.3, 1.1, 1.42, 0],
    ] as const) {
      this.hold({ x, z, yaw, size: 1 }, whole([geometry]), shapeOf([geometry], 0.3));
      const mesh = instanced(geometry, props);
      mesh.position.set(x, drawnHeight(x, z) + (fallen ? 0.055 : 0), z);
      mesh.rotation.set(0, yaw, fallen);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = this.gaps;
      this.root.add(mesh);
      // What stops a player lies as it is drawn: a boot that stood up lifted them half a leg.
      const lies = geometry
        .clone()
        .rotateZ(fallen)
        .translate(0, mesh.position.y - drawnHeight(x, z), 0);
      this.stand([geometry], { x, z, yaw, size: 1 }, [lies]);
      if (r) this.posts.push({ x, z, r, h: 0.5, shaped: true });
    }
    for (const [x, z, yaw, len, r] of [
      [-2.5, 0.3, 1.45, 1.9, 0.21],
      [-0.7, -2.5, 0.35, 2.1, 0.23],
    ] as const) {
      // Whole and solid: it neither melts at the lens nor lets light through its shadow.
      const mesh = instanced(solid(log(len, r, `log${x}`)), seat);
      mesh.customDepthMaterial = this.gaps;
      mesh.position.set(x, drawnHeight(x, z) - 0.03, z);
      mesh.rotation.y = yaw;
      mesh.castShadow = mesh.receiveShadow = true;
      // Its end is cut square: in a flashlight's beam the shadow was a black box beside the fire.
      const { count } = mesh.geometry.getIndex()!;
      mesh.onBeforeShadow = (_r, _o, _camera, from) =>
        mesh.geometry.setDrawRange(
          0,
          (from as { isPerspectiveCamera?: boolean }).isPerspectiveCamera ? 0 : count,
        );
      mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, count);
      this.root.add(mesh);
      const bedded = mesh.geometry.clone().translate(0, mesh.position.y - drawnHeight(x, z), 0);
      this.stand([mesh.geometry], { x, z, yaw, size: 1 }, [bedded]);
      this.slabs.push({ x, z, yaw, w: len / 2, d: r, h: 2 * r, shaped: true });
    }
    yield* this.leave(props);
    yield;
    this.house();
    yield;
    this.hang(props);
    // Ground cover: its own leaves, with no shadow lookups, behind a switch (#412).
    const cover = this.cover ?? leaves;
    yield;
    // Last, round everything that stands.
    yield* this.undergrowth(cover, stones, hearth, wood);
    yield;
    ground.press((x, z) => Math.min(this.footprints.gap(x, z), this.fromRock(x, z)));
  }

  /** The cabin to go into (#485). */
  private house(): void {
    const { x, z, yaw } = CABIN_AT;
    const bodies = solids(CABIN);
    const { solids: all, parts, rests } = furnish(CABIN, bodies);
    const { material, goesOn } = houseMaterial(CABIN, rests);
    material.name = 'trial-house';
    this.textures.push(rests.map);
    this.materials.push(material);
    const mesh = new InstancedMesh(mergeGeometries(parts), material, 1);
    mesh.setColorAt(0, UNTINTED);
    mesh.boundingSphere = new Sphere(new Vector3(), 12);
    mesh.position.set(x, drawnHeight(x, z), z);
    mesh.rotation.y = yaw;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.customDepthMaterial = this.gaps;
    this.root.add(mesh);
    this.stand(parts.slice(0, bodies.length), { x, z, yaw, size: 1 });
    this.shaped.at(-1)!.pieces = bodiesOf(CABIN, all);
    const at = { x, y: drawnHeight(x, z), z, yaw };
    const cutaway = new Cutaway(CABIN, all, parts, mesh, at);
    cutaway.goesOn = goesOn;
    this.cutaways.push(cutaway);
    this.slabs.push({ x, z, yaw, w: 5.95, d: 5.2, h: 4.5, shaped: true, hollow: true });
  }

  /** Keeps plants out from under a shape people put down. `lies`: that shape as it lies there. */
  private stand(
    shapes: readonly (BufferGeometry | undefined)[],
    at: Placed,
    lies: readonly (BufferGeometry | undefined)[] = shapes,
  ): void {
    this.shaped.push({ shapes: lies.filter((g) => g !== undefined), at: [at] });
    const f = footprint(shapes.filter((g) => g !== undefined));
    this.footprints.add(f, at.x, at.z, at.yaw, at.size);
    this.standing.add(
      footprint(
        shapes.filter((g) => g !== undefined),
        TALL,
      ),
      at.x,
      at.z,
      at.yaw,
      at.size,
    );
  }

  /** What throws the shadow of something solid. */
  private plain(geometry: BufferGeometry, material: Material): Caster {
    return { geometry: solid(geometry), material, depth: this.gaps };
  }

  /** What throws the shadow of a low plant: its leaves, without the gaps between a crown's. */
  private low(geometry: BufferGeometry, material: Material): Caster {
    return { geometry: solid(geometry, -1), material, depth: this.gaps };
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
      takes?: number;
      keep?: number;
      /** Too low to hide anything: it grows closer round what can be gathered. */
      flat?: boolean;
      /** It covers the ground: the last few metres before the camera are never squeezed. */
      cover?: boolean;
      /** Fewer of those metres, for what looks the same from there in its second model. */
      floor?: number;
      second?: number;
      stays?: boolean;
    } = {},
  ): void {
    const { flat = false } = o;
    if (this.growing)
      at = at.filter((p) =>
        FOUND.every((f) => Math.hypot(f.x - p.x, f.z - p.z) > f.r * (flat ? 0.5 : 1)),
      );
    const matrices = new Float32Array(at.length * 16);
    const colors = new Float32Array(at.length * 3);
    const m = new Matrix4();
    const q = new Quaternion();
    const t = new Quaternion();
    const up = new Vector3(0, 1, 0);
    const slope = new Vector3();
    at.forEach((p, i) => {
      const y = drawnHeight(p.x, p.z);
      q.setFromAxisAngle(up, p.yaw);
      if (o.tilt) {
        leaning(p.x, p.z, o.tilt, slope);
        q.premultiply(t.setFromUnitVectors(up, slope));
      }
      m.compose(
        new Vector3(p.x, y - (o.sink ?? 0) * p.size, p.z),
        q,
        new Vector3(p.size * (p.wide ?? 1), p.size, p.size / (p.wide ?? 1)),
      ).toArray(matrices, i * 16);
      const k = p.tint ?? 0;
      colors.set(p.trunk ?? [1 + k * 0.7, 1 + k * 0.25, 1 - k * 0.35], i * 3);
    });
    const { sink: _sink, tilt: _tilt, flat: _flat, cover, cell = 3, reach = 1.2, ...rest } = o;
    const floor = cover ? Math.min(this.feet, levels[0]!.until, o.floor ?? Infinity) : undefined;
    const { opaque } = this;
    if (opaque && material === opaque.from)
      levels = levels.map((l) => (isSolid(l.geometry) ? { ...l, material: opaque.to } : l));
    this.plants.add({ material, levels, matrices, colors, cell, reach, ...rest, floor });
  }

  /** Draws what is close first and the ground last. May change at any time, for speed tests. */
  drawNearFirst(on: boolean): void {
    this.plants.drawNearFirst(on);
    this.ground.renderOrder = on ? LAST : 0;
  }

  private *forest(leaves: Material, wood: Material, pale: Material, pine: Material): Parts {
    const oakBark = ['#4b3a34', '#8a6a52', '#a98a68'] as const;
    const birchBark = ['#4d5138', '#aaa594', '#9d9988'] as const;
    const oaks = [0, 1, 2].map(
      (i) => (detail: TreeDetail) =>
        broadleaf(
          {
            seed: `oak${i}`,
            height: 11.5 + i * 1.4,
            girth: GIRTH[i]!,
            clear: 4.2 + i * 0.4,
            spread: 4.4,
            puffs: 11,
            bark: oakBark,
            colors: OAK,
            cardSize: 1.2,
            flare: 1.1,
          },
          detail,
        ),
    );
    const birches = [0, 1].map(
      (i) => (detail: TreeDetail) =>
        broadleaf(
          {
            seed: `birch${i}`,
            height: 10 + i * 1.5,
            girth: GIRTH[3 + i]!,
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
    // Full, old and gappy, young: a row of them is never one tree repeated. The young ones are low
    // enough to be seen over: at eye level a broad one is a wall.
    const pines = (
      [
        { height: 15.5, girth: GIRTH[5], clear: 1.7, spread: 3.3, tiers: 24 },
        { height: 20, girth: GIRTH[6], clear: 3.2, spread: 3.1, tiers: 25, gaps: 0.5 },
        { height: 3.1, girth: GIRTH[7], clear: 0.25, spread: 1.05, tiers: 11 },
      ] as const
    ).map(
      (shape, i) => (detail: TreeDetail) =>
        conifer({ seed: `pine${i}`, ...shape, bark: ['#4c3d38', '#86654f'], colors: PINE }, detail),
    );
    type Grow = (detail: TreeDetail) => TreeModel;
    const kinds: { model: Grow; wood: Material; at: Tree[] }[] = [
      ...oaks.map((model) => ({ model, wood, at: [] as Tree[] })),
      ...birches.map((model) => ({ model, wood: pale, at: [] as Tree[] })),
      ...pines.map((model) => ({ model, wood: pine, at: [] as Tree[] })),
    ];
    this.grown = grove();
    // The way out of this wood is overgrown; the tower's foot closes the rest, and nothing lies
    // before it: the way leads up to its stairs, and to what was left there.
    this.rim = edgeOf(WOOD, (x, z) => Math.hypot(x - TOWER.x, z - TOWER.z) < 8.6, 'look-trial');
    // Nor where the cabin stands (#485). Last, so that all else stays where it was without it.
    const all = thinned(this.grown).filter(
      (t) => offBox(CABIN_AT, 5.5, 4.75, t) > 1.3 + GIRTH[t.kind]! * t.size,
    );
    for (const f of this.rim.firs)
      if (all.every((t) => Math.hypot(t.x - f.x, t.z - f.z) > 1.6))
        all.push({ ...f, tint: f.tint ?? 0, kind: 7, r: 1.7 });
    for (const t of all) kinds[t.kind]!.at.push(t);
    const stand = (t: Placed & { kind: number }) => {
      const { x, z, size } = t;
      const [stem, high] = [GIRTH[t.kind]! * size, YOUNG[t.kind]! * size];
      if (high === Infinity) this.openings.tree(x, z, stem);
      else this.openings.young(x, z, drawnHeight(x, z), 1.2 * size, high, stem, THICK * size);
    };
    for (const t of all) if (t.kind < 5) stand(t);
    const plant = (k: (typeof kinds)[number]) => {
      const models = (farTrees() ? ([0, 1, 2, 3] as const) : ([0, 1, 2] as const)).map(k.model);
      this.perches.push(models[0]!.perches);
      const levels = (part: 'wood' | 'leaves') =>
        models.map((m, i) => ({
          geometry: m[part],
          until: i === models.length - 1 ? this.farthest : [13, 20, 40][i]!,
          firm: i === 2 && models.length > 3,
          // What it saves is saved, and not spent on finer ground elsewhere.
          counts: i === 3 ? models[2]![part] : undefined,
        }));
      // A tree is its own cell: each changes model by itself.
      const o = { cell: 1, reach: 20, takes: TREE_TAKES };
      const shade = models[0]!.shade();
      // Leaves turn; bark does not.
      const trunks = k.at.map((t) => ({ ...t, tint: Math.min(0.1, t.tint ?? 0) }));
      this.scatter(k.wood, levels('wood'), trunks, {
        ...o,
        casters: [
          {
            geometry: solid(models[2]!.trunk ?? models[2]!.wood),
            material: k.wood,
            depth: this.gaps,
          },
        ],
      });
      this.scatter(leaves, levels('leaves'), k.at, {
        ...o,
        casters: [{ geometry: shade, material: leaves, depth: this.gaps }],
      });
    };
    const last = kinds.length - 1;
    for (const k of kinds.slice(0, 5)) {
      yield;
      plant(k);
    }
    // The firs wait until it is known what people left. One whose low boughs would hang before that,
    // as seen from the way, is an old one bare to over head height: no thinner a trunk, and lower.
    this.firs = function* (this: LookTrial, left: readonly Left[]): Parts {
      const broad = left.filter((o) => breadth(o.kind) > 0);
      const looks = lanes(broad);
      const same = GIRTH[5] / GIRTH[6];
      for (const t of kinds[5]!.at)
        if (looks.some((o, i) => o(t).gap < 1.9 * t.size + 0.35 * breadth(broad[i]!.kind))) {
          t.kind = 6;
          t.size *= same;
        }
      const both = [...kinds[5]!.at, ...kinds[6]!.at];
      for (const kind of [5, 6]) {
        const k = kinds[kind]!;
        k.at = both.filter((t) => t.kind === kind);
        for (const t of k.at) stand({ ...t, kind });
        yield;
        plant(k);
      }
      yield;
      // Beside a tent a young one stays small enough not to push its needles through the cloth.
      const k = kinds[last]!;
      k.at = k.at.flatMap((t) => {
        const room = this.standing.gap(t.x, t.z);
        const size = room < 1.25 * t.size ? Math.min(t.size, room / 1.1) : t.size;
        return size < 0.45 ? [] : [{ ...t, size }];
      });
      for (const t of k.at) {
        stand({ ...t, kind: last });
        this.posts.push({ x: t.x, z: t.z, r: THICK * t.size, h: 7 * t.size });
      }
      plant(k);
    }.bind(this);
    // The wood goes on behind its closed edge, where nobody comes: plain models without shadows.
    for (const [i, k] of kinds.entries()) {
      const at = this.beyondHedge(this.rim.beyond).filter(
        (t) => t.kind === i && all.every((o) => Math.hypot(o.x - t.x, o.z - t.z) > 3),
      );
      if (!at.length) continue;
      const plain = k.model(3);
      for (const [m, geometry] of [
        [k.wood, plain.wood],
        [leaves, plain.leaves],
      ] as const)
        this.scatter(m, [{ geometry, until: this.farthest }], at, { cell: 4, reach: 20 });
    }
    // Where a tree stands close to the way, its roots cross it.
    const over: Placed[] = [];
    const root = createRng('look-trial/roots');
    for (const t of all) {
      const at = TRAIL_LINE.reduce((a, p) =>
        Math.hypot(p.x - t.x, p.z - t.z) < Math.hypot(a.x - t.x, a.z - t.z) ? p : a,
      );
      if (Math.hypot(at.x - t.x, at.z - t.z) > 6.2 || closing(at.x, at.z) < 0.25) continue;
      if (over.some((o) => Math.hypot(o.x - at.x, o.z - at.z) < 2.6)) continue;
      const yaw = Math.atan2(-(at.z - t.z), at.x - t.x) + root.float(-0.35, 0.35);
      over.push({ x: at.x, z: at.z, yaw, size: root.float(0.85, 1.25) });
    }
    this.scatter(wood, [{ geometry: roots('roots', ['#4a3a32', '#8a6f58']), until: 45 }], over, {
      cell: 1,
      reach: 2.2,
    });
    // Here and there a broad trunk near the way has opened, and all of those face it.
    const holes = this.holes;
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
        const out = GIRTH[i]! * 1.02 * t.size;
        // Now and then, not every one: two in one view and neither is a find.
        if (holes.some((h) => Math.hypot(h.x - t.x, h.z - t.z) < 27)) continue;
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
    kinds.slice(0, last).forEach((k, i) => {
      const r = i < 3 ? 0.55 : i < 5 ? 0.2 : 0.42;
      for (const t of k.at)
        this.posts.push({
          x: t.x,
          z: t.z,
          r: r * t.size,
          h: 7 * t.size,
          bark: GIRTH[i]! * t.size,
        });
    });
    // The whole foot of the tower: among its beams the camera sees nothing else.
    this.posts.push({ ...TOWER, r: 7.5, h: 14 });
    this.trunks = all;
  }

  /** Low has no room for all of it: every other one, and the thicket still closes the view. */
  private beyondHedge<T>(all: readonly T[]): readonly T[] {
    return this.feet === FEET.low ? all.filter((_, i) => i % 2 === 0) : all;
  }

  /** Every tree the grove was laid out with; `trunks` are those that stand (`thinned`). */
  private grown: Tree[] = [];
  private rim!: Edge;
  private readonly mounds: Mound[] = [];
  private readonly cutaways: Cutaway[] = [];
  /** Whether the walls of a building are between two spots: what is there is not marked through them. */
  walled(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
    return this.cutaways.some((c) => c.parts(a, b));
  }
  private readonly glances = new Glances();
  private readonly openings = new Openings();
  private hold(
    at: Placed,
    hold: Hold,
    shape: Shape,
    head?: readonly [number, number, number],
  ): void {
    const y = drawnHeight(at.x, at.z);
    // Tents and huts: what would hide a player from the waist up. No rock is that high.
    // Over a tent the camera looks; it only goes in a fight, where the camera does not rise.
    if (!isBig(at.size, hold)) this.openings.prop(at, y, hold, head, shape);
    else {
      if (hold[1] * at.size < LOOKS_OVER) {
        this.mounds.push(moundOf(at, y, hold));
        this.openings.tent(at, y, hold);
      } else this.openings.big(at, y, hold, shape);
    }
    if (hold[1] * at.size > 0.8 && Math.min(hold[0], hold[2]) * at.size > 0.5) {
      const off = isBig(at.size, hold) && hold[1] * at.size > HEAD_HIGH ? STAND_OFF : 0;
      this.slabs.push({
        ...at,
        w: hold[0] * at.size + off,
        d: hold[2] * at.size + off,
        h: hold[1] * at.size,
        shaped: true,
      });
    }
  }
  /** What nobody walks through, besides `posts`: tents, huts and logs. */
  private readonly slabs: Slab[] = [];
  private trunks: readonly Tree[] = [];
  private firs: (left: readonly Left[]) => Parts = function* () {};
  /** By kind of tree. */
  private readonly perches: Perch[][] = [];
  /** What people left, seen from above: near the ground for plants, all of it for what hangs. */
  private readonly footprints = new Footprints();
  private readonly standing = new Footprints();
  private bedded: readonly Placed[] = [];
  /** Slight posts, which stand in the grass and not on a trodden spot. */
  private readonly slight: { x: number; z: number; r: number }[] = [];
  private left: { x: number; z: number; clear: number }[] = [];
  /** Where trunks have opened. */
  private readonly holes: Placed[] = [];
  private readonly lanterns: { x: number; y: number; z: number; power?: number }[] = [];

  /** What people left behind, and who stands far back in the dark places. */
  private *leave(props: Material): Parts {
    const shapes = Object.fromEntries(
      Object.entries(TRACES).map(([k, make]) => [k, make()]),
    ) as Record<TraceKind, Trace>;
    const outlines = Object.fromEntries(
      Object.entries(shapes).map(([k, t]) => [k, footprint([t.plan ?? t.shape], TALL)]),
    ) as Record<TraceKind, Footprint>;
    const all = leaveTraces(this.grown, TRAIL_LINE, undefined, this.standing, outlines);
    // In some of the gaps of the closed edge there is one thing to look at, out of reach.
    this.rim.gaps.forEach(({ x, z, nx, nz }, i) => {
      const kind = SEEN[i % SEEN.length];
      if (!kind || this.trunks.some((t) => Math.hypot(t.x - x, t.z - z) < 2.4)) return;
      all.push({ kind, x, z, yaw: Math.atan2(-nx, -nz) + 0.5 * Math.sin(i * 2.3) });
    });
    yield* this.firs(all);
    const beside = new Set<string>();
    for (const { kind, x, z, yaw } of [...all])
      for (const [other, a, b] of shapes[kind].with ?? []) {
        beside.add(other);
        all.push({
          kind: other as TraceKind,
          x: x + a * Math.cos(yaw) + b * Math.sin(yaw),
          z: z - a * Math.sin(yaw) + b * Math.cos(yaw),
          yaw,
        });
      }
    for (const [kind, t] of Object.entries(shapes)) {
      yield;
      const hold = whole([t.shape, t.far, t.shade, t.glass, t.flame, t.spark], t.body ?? t.shape);
      const at = all
        .filter((o) => o.kind === kind)
        .map((o) => ({
          ...o,
          yaw: t.lamp && t.swings ? clearOfHoles(o, t.lamp, this.holes, TRAIL_LINE) : o.yaw,
          size: 1,
          tint: 0.32 * Math.sin(o.x * 7.1 + o.z * 3.7),
        }));
      const shape = shapeOf([t.body ?? t.shape], isBig(1, hold) ? 0.5 : 0.3);
      for (const o of at) this.hold(o, hold, shape, t.lamp);
      // What lies along the ground is fitted to it, spot by spot.
      const fit = (g: BufferGeometry, o: Placed) => (t.lies ? settle(g.clone(), o, t.lies) : g);
      const sets = t.lies ? at.map((o) => [o]) : [at];
      // What is alight shows from further off, and what carries the light has to as well.
      const last = this.gone(t.flame || t.glass ? this.sight : 48);
      for (const set of sets) {
        if (!set.length) continue;
        const near = fit(t.shape, set[0]!);
        this.shaped.push({ shapes: [near], at: set });
        const far = t.far ? fit(t.far, set[0]!) : near;
        const shade = t.shade ? fit(t.shade, set[0]!) : far;
        this.scatter(
          props,
          t.far
            ? [
                { geometry: near, until: 10 },
                // Its outline and colours are all one can tell of a tent from here.
                ...(t.behind ? [{ geometry: far, until: 28, firm: true }] : []),
                { geometry: t.behind ? shade : far, until: last },
              ]
            : [{ geometry: near, until: last }],
          set,
          {
            cell: 1,
            reach: 3.6,
            keep: this.keep,
            casters: [
              {
                geometry: shade,
                material: props,
                depth: this.gaps,
                ...(t.behind && { behind: t.behind }),
              },
            ],
          },
        );
      }
      for (const [glow, round, m] of [
        [t.flame, t.spark, this.flames],
        [t.glass, undefined, this.glass],
      ] as const)
        for (const set of glow ? sets : []) {
          if (!set.length) continue;
          const levels = [{ geometry: fit(glow!, set[0]!), until: round ? 22 : last }];
          if (round) levels.push({ geometry: fit(round, set[0]!), until: last });
          this.scatter(m, levels, set, { cell: 1, reach: 3.6 });
        }
      // Grass grows up to a post, through the soil round its foot.
      const f = footprint([t.body && !t.lies ? t.body : (t.plan ?? t.shape)]);
      for (const { x, z, yaw } of at) {
        // What comes with something else stands on the ground that one keeps clear.
        if (!beside.has(kind)) {
          this.footprints.add(f, x, z, yaw);
          this.left.push({ x, z, clear: t.clear });
          this.posts.push({ x, z, r: t.solid, h: hold[1], shaped: true });
        }
        for (const [a, b] of t.feet ?? [])
          this.slight.push({
            x: x + a * Math.cos(yaw) + b * Math.sin(yaw),
            z: z - a * Math.sin(yaw) + b * Math.cos(yaw),
            r: 0.05,
          });
        if (!t.lamp) continue;
        const [a, y, b] = t.lamp;
        this.lanterns.push(
          new Vector3(
            x + a * Math.cos(yaw) + b * Math.sin(yaw),
            drawnHeight(x, z) + y,
            z - a * Math.sin(yaw) + b * Math.cos(yaw),
          ),
        );
      }
    }
    yield;
    this.vigil(props);
    yield;
    const waiting = watchers(TRAIL_LINE, this.grown).map((o) => ({ ...o, size: 1 }));
    const far = { cell: 1, reach: 3, from: GONE, takes: 0.7 };
    // Not in the playable build (#393): there the live Hollowed are what waits in the dark.
    if (!PLAYABLE_BUILD)
      this.scatter(this.lurker, [{ geometry: watcher(), until: 80 }], waiting, far);
  }

  /**
   * Where a thing stops being drawn, `m` metres away on every preset: on Low the scatter shortens
   * all distances, and a tent would come out of nothing on open grass.
   */
  private gone(m: number): number {
    return m / this.detail;
  }

  /** What hangs from the trees, once everything stands: each tied to a branch (`hangings`). */
  private hang(props: Material): void {
    const at = hangings(this.grown, this.perches, (x, z) => this.standing.gap(x, z));
    const strung = solid(hanging());
    const strungFar = solid(hanging(undefined, undefined, true));
    const tree = (o: Placed) => {
      const off = (t: Tree) => Math.hypot(t.x - o.x, t.z - o.z);
      const t = this.trunks.reduce((a, b) => (off(b) < off(a) ? b : a));
      return { x: t.x, z: t.z, r: GIRTH[t.kind]! * t.size };
    };
    for (const o of at.over) this.openings.hung(o, 1.9, tree(o));
    for (const o of [...at.low, ...at.high, ...at.rag]) this.openings.hung(o, 2.6, tree(o));
    this.scatter(
      props,
      [
        { geometry: strung, until: 14 },
        { geometry: strungFar, until: this.gone(45) },
      ],
      at.over,
      {
        cell: 1,
        reach: 6.5,
        keep: this.keep,
        casters: [{ geometry: strungFar, material: props, depth: this.gaps }],
      },
    );
    for (const [geometry, far, set] of [
      [stickman(ROPES.low), stickman(ROPES.low, true), at.low],
      [stickman(ROPES.high), stickman(ROPES.high, true), at.high],
      [rag(ROPES.rag), null, at.rag],
    ] as const)
      this.scatter(
        props,
        far
          ? [
              { geometry: solid(geometry), until: 11 },
              { geometry: solid(far), until: this.gone(24) },
            ]
          : [{ geometry: solid(geometry), until: this.gone(24) }],
        set,
        { cell: 1, reach: 6.4, keep: this.keep },
      );
  }

  /**
   * At the foot of the tower's stairs, everyone who went up took off their boots first: a pair for
   * each owner, all different, toes to the steps, and a few candles that somebody still lights.
   * They are one shape, so all of them cost no more draws than one pair.
   */
  private vigil(props: Material): void {
    const rng = createRng('look-trial/vigil');
    const n = OWNERS.length;
    // Loosely round the steps, clear of the way up them, as people leave them: never in a row.
    const at = OWNERS.map((_, i) => {
      const a = ((i + 0.5) / n - 0.5) * 2.6 - 0.25 + rng.float(-0.1, 0.1);
      const r = (i % 2 ? 2.75 : 1.95) + rng.float(-0.2, 0.2);
      const [x, z] = [STAIRS.x + Math.sin(a) * r, STAIRS.z + Math.cos(a) * r];
      return { x, z, yaw: Math.atan2(STAIRS.x - x, STAIRS.z - z) + rng.float(-0.45, 0.45) };
    });
    const foot = drawnHeight(STAIRS.x, STAIRS.z);
    /** Every owner's part, each on the ground where it stands. */
    const all = (of: (who: (typeof OWNERS)[number]) => BufferGeometry | undefined) =>
      mergeGeometries(
        OWNERS.flatMap((who, i) => {
          const { x, z, yaw } = at[i]!;
          const g = of(who);
          const y = drawnHeight(x, z) - foot;
          return g ? [g.rotateY(yaw).translate(x - STAIRS.x, y, z - STAIRS.z)] : [];
        }),
      )!;
    OWNERS.forEach((who, i) => {
      const f = footprint([leftBoots(who).shape]);
      const { x, z, yaw } = at[i]!;
      for (const taken of [this.footprints, this.standing]) taken.add(f, x, z, yaw, 1);
    });
    const here = [{ ...STAIRS, yaw: 0, size: 1 }];
    const far = all((who) => leftBoots(who, true).shape);
    this.scatter(
      props,
      [
        { geometry: all((who) => leftBoots(who).shape), until: 9 },
        { geometry: far, until: this.gone(36) },
      ],
      here,
      { cell: 1, reach: 3.4, casters: [this.plain(far.clone(), props)] },
    );
    // From the trail a flame is a pixel wide: from there it is a small round glow.
    this.scatter(
      this.flames,
      [
        { geometry: all((who) => leftBoots(who).flame), until: 9 },
        { geometry: all((who) => leftBoots(who).glow), until: 120 },
      ],
      here,
      { cell: 4, reach: 3.4 },
    );
    // Each candle lights the ground round itself, and the boots beside it; two close together give
    // one light, for the ground takes no more than three at any place.
    const lit: { x: number; z: number; n: number }[] = [];
    OWNERS.forEach((who, i) => {
      if (!who.candle) return;
      const { x, z, yaw } = at[i]!;
      const [cx, cz] = [x + 0.3 * Math.cos(yaw), z - 0.3 * Math.sin(yaw)];
      const by = lit.find((l) => Math.hypot(l.x / l.n - cx, l.z / l.n - cz) < 1.8);
      if (by) Object.assign(by, { x: by.x + cx, z: by.z + cz, n: by.n + 1 });
      else lit.push({ x: cx, z: cz, n: 1 });
    });
    for (const { x, z, n } of lit) {
      const [cx, cz] = [x / n, z / n];
      this.lanterns.push({ x: cx, y: drawnHeight(cx, cz) + 0.34, z: cz, power: CANDLE * n ** 0.5 });
    }
    const { map, area } = lampMap(this.lanterns);
    this.textures.push(map);
    T.ltLampMap.value = map;
    T.ltLampArea.value.copy(area);
  }

  /** Metres from the side of the nearest boulder, under 0 inside it. */
  private fromRock(x: number, z: number): number {
    let d = 9;
    for (const k of this.bedded) {
      const most = d + 0.82 * k.size;
      if (Math.abs(k.x - x) < most && Math.abs(k.z - z) < most)
        d = Math.min(d, Math.hypot(k.x - x, k.z - z) - 0.82 * k.size);
    }
    return d;
  }

  /** What has a shape of its own to stop at or step on, for the stamp. */
  private readonly shaped: Standing[] = [];
  private readonly posts: Post[] = [
    { x: CAMPSITE.x + 0.9, z: CAMPSITE.z - 1.4, r: 1.7, h: 1.6, shaped: true },
    { ...STANDING, r: 0.3, h: 1.8 },
    // The ring of stones round the fire: as wide as the rules' own (`campfire.camp`).
    { x: 0, z: 0, r: 0.9, h: 0.5 },
  ];

  /** While what grows is laid out: it leaves room for what can be gathered or searched. */
  private growing = false;
  private *undergrowth(
    leaves: Material,
    stones: Material,
    hearth: Material,
    bark: Material,
  ): Parts {
    this.growing = true;
    const { rim } = this;
    this.slabs.push(...rim.walls);
    yield;
    this.scatter(
      bark,
      this.levels((d) => windfall(TRUNK.length, TRUNK.radius, 'trunk', d > 0), [12, 80]),
      rim.trunks,
      { tilt: 1, sink: 0.06, reach: 3.2, cell: 4 },
    );
    const main = createRng('look-trial/undergrowth');
    const rng = main;
    const nearTrunk = (x: number, z: number) => {
      let d = 99;
      for (const t of this.grown)
        if (Math.abs(t.x - x) < d && Math.abs(t.z - z) < d)
          d = Math.min(d, Math.hypot(t.x - x, t.z - z));
      return d;
    };
    /** 0 right by something people left, 1 from its clear edge (times `k`) outwards. */
    const beside = (x: number, z: number, k = 1) => {
      let out = 1;
      for (const o of this.left) {
        const most = o.clear * k * 1.15;
        if (Math.abs(o.x - x) < most && Math.abs(o.z - z) < most)
          out = Math.min(out, smooth(o.clear * k * 0.8, most, Math.hypot(o.x - x, o.z - z)));
      }
      return out;
    };
    /** Keep a spot with chance `want(x, z)`, and only `gap` from its own kind. */
    const grow = function* (
      count: number,
      area: readonly [x0: number, x1: number, z0: number, z1: number],
      gap: number,
      size: readonly [number, number],
      want: (x: number, z: number, d: number, r: Rng) => number,
      rng = main,
      /** Asked first, for it is cheap: how far off the way is takes longest. */
      here: (x: number, z: number) => boolean = () => true,
    ): Parts<Placed[]> {
      const out: Placed[] = [];
      const taken = new Spots(Math.max(gap, 0.2));
      for (let i = 0; i < count; i++) {
        if (i % 4096 === 4095) yield;
        const x = rng.float(area[0], area[1]);
        const z = rng.float(area[2], area[3]);
        if (!here(x, z)) continue;
        // Everything that keeps off the way comes in where it has closed.
        const d = trailDistance(x, z) + closing(x, z);
        if (rng.next() >= Math.min(1, Math.max(0, want(x, z, d, rng)))) continue;
        if (taken.within(x, z, gap)) continue;
        const p = {
          x,
          z,
          yaw: rng.float(0, 6.28),
          size: rng.float(size[0], size[1]),
          tint: rng.float(-0.25, 0.14),
        };
        out.push(p);
        taken.add(p);
      }
      return out;
    };
    const drift = (x: number, z: number, s: number, o: number) =>
      smooth(0.05, 0.38, rough(x + o, z - o, s));
    const off = (x: number, z: number, d: number) => 1 - smooth(0.12, 0.5, worn(x, z, d));
    const split = (list: Placed[], n: number, by = rng): Placed[][] => {
      const out: Placed[][] = Array.from({ length: n }, () => []);
      for (const p of list) out[by.int(0, n - 1)]!.push(p);
      return out;
    };
    // Over the crest and round the tower's foot, or the hilltop is a bald lawn.
    const near: [number, number, number, number] = [-22, 24, -80, 28];
    const wide: [number, number, number, number] = [-34, 34, -96, 34];

    // Beside and behind that (#393). All of it from its own rolls, so nothing above stands elsewhere
    // for it, and into the same lists, so it takes no draws of its own.
    /** The flanks of the wood that can be walked in: the same cover as along the way. */
    const flanks = (['west', 'east'] as const).map((side) => ({
      side,
      area: (side === 'west'
        ? [-WOOD.rx - 1.5, near[0], WOOD.z - WOOD.rz, near[3]]
        : [near[1], WOOD.rx + 1.5, WOOD.z - WOOD.rz, near[3]]) as typeof near,
    }));
    type Want = (x: number, z: number, d: number) => number;
    const beyond = function* (
      name: string,
      perSquareMetre: number,
      gap: number,
      size: readonly [number, number],
      want: Want,
    ): Parts<Placed[]> {
      const out: Placed[] = [];
      for (const { side, area } of flanks) {
        const count = perSquareMetre * (area[1] - area[0]) * (area[3] - area[2]);
        const rng = createRng(`look-trial/${side}/${name}`);
        out.push(
          ...(yield* grow(count, area, gap, size, want, rng, (x, z) => pastEdge(x, z) < 1.2)),
        );
        yield;
      }
      return out;
    };
    /** Every `n`th of them to each model. */
    const deal = (list: Placed[], n: number, i: number) => list.filter((_, k) => k % n === i);

    // Boulders bedded in the banks, small ones along the trail, a few big ones by hand.
    const stony = createRng('look-trial/boulders');
    const rocks: Placed[] = [
      { x: -1.7, z: -7.4, yaw: 0.4, size: 0.62 },
      { x: -2.5, z: -8.1, yaw: 2.4, size: 0.36 },
      { x: 5.9, z: -9.6, yaw: 1.4, size: 0.8 },
      { x: 6.7, z: -9, yaw: 3.4, size: 0.4 },
      { x: -2.1, z: -20.5, yaw: 1, size: 1 },
      { x: 6.9, z: -28, yaw: 2, size: 0.7 },
      { x: 1.6, z: -33.4, yaw: 5, size: 1.1 },
      { x: 7.4, z: -36, yaw: 5, size: 1.2 },
      ...(yield* grow(
        850,
        wide,
        1.2,
        [0.14, 0.5],
        (x, z, d) =>
          (1 - clearing(x, z, CAMP, 3)) *
          smooth(1.3, 1.9, d) *
          (0.06 + 0.35 * Math.exp(-(((d - 1.9) / 0.6) ** 2))),
        stony,
      )),
    ];
    // Nothing anyone put up stands in a stone.
    this.bedded = rocks.filter(
      (k) =>
        this.footprints.gap(k.x, k.z) > k.size + 0.15 &&
        this.posts.every((o) => Math.hypot(o.x - k.x, o.z - k.z) > o.r + k.size + 0.25),
    );
    for (const k of this.bedded)
      if (k.size > 0.45)
        this.posts.push({ x: k.x, z: k.z, r: 0.7 * k.size, h: 0.75 * k.size, shaped: true });
    yield;
    const open = (x: number, z: number) => Math.min(this.fromRock(x, z), this.footprints.gap(x, z));
    /** Drops what would reach into a stone or anything people left, `reach` m wide at size 1. */
    const outside = (list: Placed[], reach: number) =>
      list.filter((p) => open(p.x, p.z) > reach * p.size);

    yield;
    // First, so that no grass comes up through a leaf.
    const wantHosta: Want = (x, z, d) => {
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
        beside(x, z, 0.6)
      );
    };
    const hostas = outside(yield* grow(8900, near, 0.42, [0.55, 1.15], wantHosta), 0.45);
    const sideHostas = outside(yield* beyond('hostas', 1.2, 0.42, [0.55, 1.15], wantHosta), 0.45);
    const broad = new Spots(1, hostas);
    const sideBroad = new Spots(1, sideHostas);
    const fromHosta = (x: number, z: number, r = 0.62) => {
      // Asked by what grows on the flanks alone, or a leaf there would move what stands beside it.
      const flank = x < near[0] || x > near[1];
      return broad.within(x, z, r, true) || (flank && sideBroad.within(x, z, r, true)) ? 0 : 1;
    };

    const edge = (gap: number) => (gap < 0.05 ? 0 : 1 + 1.6 * smooth(0.5, 0.15, gap));
    yield;
    // Grass: thick on the banks and in drifts, thinning to nothing at the trail's lip.
    const wantGrass: Want = (x, z, d) => {
      const grows = off(x, z, d);
      if (!grows) return 0;
      const lip = Math.exp(-(((d - 1.75) / 0.7) ** 2));
      const camp = clearing(x, z, CAMP, 4);
      return (
        grows *
        (0.58 +
          0.52 * drift(x, z, 3.1, 0) +
          0.7 * lip +
          // Nobody has walked round these in weeks.
          0.5 * smooth(1.9, 0.4, this.footprints.gap(x, z))) *
        (1 - 0.2 * camp) *
        (1 - 0.5 * darkness(x, z)) *
        (1 - clearing(x, z, CHAIRS, 1.2)) *
        fromHosta(x, z) *
        // Longer and thicker where no foot or blade gets at it: round stones and along walls.
        edge(open(x, z))
      );
    };
    const blades = yield* grow(83000, near, 0.13, [0.7, 1.25], wantGrass);
    const turf = blades.map((p) => ({
      ...p,
      size: p.size * (this.footprints.gap(p.x, p.z) < 0.45 ? 0.72 : 1),
    }));
    const tufts = [0, 1, 2].map((i) =>
      (
        [
          [15, 1, 3, 7],
          [8, 1.7, 2, 12],
          // Low has no room for more than four, so there they are broader.
          this.feet === FEET.low ? [4, 3.1, 1, 24] : [5, 2.3, 1, 24],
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
    // Round the foot of every trunk it stands thick: nothing grows out of the ground with a cut edge.
    const feet = createRng('look-trial/feet');
    for (const t of [
      ...this.trunks.map((t) => ({ x: t.x, z: t.z, r: GIRTH[t.kind]! * t.size, least: 0.05 })),
      ...this.slight.map((f) => ({ ...f, least: 0 })),
      ...(this.feet === FEET.low ? [] : this.bedded).map((k) => ({
        x: k.x,
        z: k.z,
        r: 0.5 * k.size,
        least: 0,
      })),
    ]) {
      const { r, least } = t;
      if (least && (r < 0.12 || pastEdge(t.x, t.z) > 6)) continue;
      const n = Math.round(5 + 14 * r);
      for (let i = 0; i < n; i++) {
        const a = ((i + feet.float(0, 0.8)) / n) * 2 * Math.PI;
        const out = r * feet.float(1.45, 2.4) + 0.05;
        const p = { x: t.x + Math.cos(a) * out, z: t.z + Math.sin(a) * out };
        if (trailDistance(p.x, p.z) < 1.5 || this.footprints.gap(p.x, p.z) < least) continue;
        turf.push({ ...p, yaw: a, size: feet.float(0.7, 1.2) });
      }
    }
    // Trodden down where so many stopped, or what they left there would be lost in it. Only now, or
    // every plant laid out after the grass would come to stand elsewhere.
    const steps = createRng('look-trial/steps');
    const stands = (p: Placed) =>
      steps.next() >= 0.9 * clearing(p.x, p.z, { ...STAIRS, r: 2.6 }, 1.2);
    yield;
    const thick = split(turf, 3).map((at) => at.filter(stands));
    yield;
    const strewn = yield* grow(19000, wide, 0.3, [0.8, 1.25], (x, z, d) =>
      x > near[0] && x < near[1] && z > near[2] && z < near[3]
        ? 0
        : off(x, z, d) *
          (0.35 + 0.65 * drift(x, z, 4, 0)) *
          (1 - darkness(x, z)) *
          (open(x, z) < 0.15 ? 0 : 1),
    );
    // Where the way leaves the wood it closes, but as long as it shows as earth none stands on it.
    const farTurf = strewn.filter((p) => worn(p.x, p.z) < 0.6);
    yield;
    // The flanks have the far grass already: the near kind comes up between it.
    const tufted = new Spots(0.3, farTurf);
    const sideTurf = yield* beyond('grass', 13, 0.14, [0.7, 1.25], (x, z, d) =>
      tufted.within(x, z, 0.12) ? 0 : wantGrass(x, z, d),
    );
    thick.forEach((at, i) =>
      this.scatter(leaves, tufts[i]!, [...at, ...deal(sideTurf, 3, i)], {
        tilt: 0.6,
        cover: true,
      }),
    );
    yield;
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
    yield;
    this.scatter(
      leaves,
      [
        { geometry: farGrass(9, 0.036, 2), until: 14 },
        // Curved still, or each blade would stand there by itself as a wedge.
        ...(this.feet === FEET.low
          ? [{ geometry: farGrass(4, 0.105, 1), until: 46 }]
          : [
              { geometry: farGrass(6, 0.05, 2), until: 26 },
              { geometry: farGrass(5, 0.075, 1), until: 46 },
            ]),
      ],
      farTurf,
      { tilt: 0.6, cell: 5, cover: true },
    );

    yield;
    // Ferns in banks of their own, under the trees and along the trail's shoulders.
    const wantFern: Want = (x, z, d) => {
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
        beside(x, z, 0.55) *
        smooth(0.55, 0.95, nearTrunk(x, z)) *
        // Where it is dark they are the floor.
        (drift(x, z, 4.6, 60) * (0.35 + 0.6 * shoulder) + 0.6 * trunk + 0.16 * darkness(x, z))
      );
    };
    const ferns = yield* grow(7950, wide, 0.5, [0.6, 1.25], wantFern);
    yield;
    // None through the legs of the one who waits at the bend.
    const clearOfHim = outside(ferns, 0.8).filter(
      (p) => Math.hypot(p.x - STANDING.x, p.z - STANDING.z) > 0.3 + 0.95 * p.size,
    );
    split(clearOfHim, 2).forEach((at, i) =>
      this.scatter(
        leaves,
        this.levels((d) => fern(`fern${i}`, 0.95, FERN, d), [9, 16, 60]),
        at,
        {
          tilt: 0.5,
          cover: true,
          casters: [this.low(fern(`fern${i}`, 0.95, FERN, 2), leaves)],
          castWithin: 10,
          // Plainer yet, its leaves are single blades: a star.
          second: this.feet === FEET.low ? 6 : 14,
          floor: 7,
          stays: true,
        },
      ),
    );

    yield;
    this.scatter(
      leaves,
      this.levels((d) => rosette('hosta', 0.52, HOSTA, [9, 4, 2][d], d === 2), [8, 16, 40]),
      [...hostas, ...sideHostas].map((p) => ({
        ...p,
        tint: 0.34 * Math.sin(p.x * 5.3 + p.z * 8.9),
        wide: 1 + 0.2 * Math.sin(p.x * 9.7 - p.z * 4.1),
      })),
      {
        tilt: 0.7,
        cover: true,
        floor: 4.5,
        stays: true,
        casters: [this.low(rosette('hosta', 0.52, HOSTA, 2, true), leaves)],
        castWithin: 10,
      },
    );

    yield;
    const wantBush: Want = (x, z, d) => {
      const open = Math.max(
        clearing(x, z, { ...CAMP, r: CAMP.r + 1.6 }, 2),
        clearing(x, z, { ...CAMPSITE, r: 5.4 }, 2),
      );
      return (1 - open) * smooth(3.1, 4.4, d) * drift(x, z, 6, 220) * 0.7 * beside(x, z, 0.8);
    };
    const bushes = yield* grow(2300, wide, 1.7, [0.75, 1.5], wantBush);
    // None between something people left and whoever comes to it from the way: washing on a line
    // was hidden to the knee.
    const looks = lanes(this.left);
    const seen = (b: Placed) =>
      looks.every((o) => {
        const { ahead, aside } = o(b);
        return ahead < 0 || ahead > LANE || aside > 0.7 + 0.9 * b.size;
      });
    // One shrub in fifteen has turned.
    for (const p of bushes) if (rng.next() < 1 / 15) p.tint = rng.float(0.8, 1.05);
    yield;
    // Over the hedge the far trunks show: each has a shrub at its foot, and none grows by itself.
    const feetOf = createRng('look-trial/far-feet');
    const outerBushes: Placed[] = [];
    for (const t of this.trunks) {
      const past = pastEdge(t.x, t.z);
      if (past < 9 || t.kind === 7) continue;
      const yaw = feetOf.float(0, 6.28);
      const away = GIRTH[t.kind]! * t.size + feetOf.float(0.5, 1.1);
      const at = { x: t.x + Math.cos(yaw) * away, z: t.z + Math.sin(yaw) * away };
      const [size, tint] = [feetOf.float(1, 1.7), feetOf.float(-0.3, 0)];
      if (worn(at.x, at.z) <= 0.4) outerBushes.push({ ...at, yaw, size, tint });
    }
    split(outside(bushes, 1.05), 2).forEach((some, i) => {
      const at = [
        ...some.filter(seen),
        ...rim.bushes.filter((_, k) => k % 2 === i),
        ...deal(outerBushes, 2, i),
      ];
      const bush = (d: Detail) =>
        shrub(`bush${i}`, 0.95, i ? LIME : BUSH, i ? 'small' : 'broad', d);
      this.scatter(leaves, this.levels(bush, [9, 15, 80]), at, {
        reach: 1.6,
        casters: [this.low(bush(2), leaves)],
      });
    });

    // The hedge is never nearer than its fallen trunks let anyone: plain models, and no shadow, as
    // it only falls where nobody sees it.
    split(rim.hedge, 2).forEach((at, i) => {
      const bush = (d: Detail) =>
        shrub(`bush${i}`, 0.95, i ? LIME : BUSH, i ? 'small' : 'broad', d);
      const levels = [
        { geometry: bush(1), until: 9 },
        { geometry: bush(2), until: 80 },
      ];
      this.scatter(leaves, levels, at, { reach: 2.4 });
    });
    const thicket = shrub('bush0', 0.95, BUSH, 'broad', 2);
    this.scatter(leaves, [{ geometry: thicket, until: 80 }], this.beyondHedge(rim.thickets), {
      reach: 3.2,
    });
    const low = (d: Detail) => fern('fern0', 0.95, FERN, d);
    const plain = [
      { geometry: low(1), until: 14 },
      { geometry: low(2), until: 60 },
    ];
    this.scatter(leaves, plain, rim.ferns, { tilt: 0.5, reach: 1.6 });

    yield;
    const flowers = yield* grow(7700, near, 0.24, [0.75, 1.25], (x, z, d) => {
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
    yield;
    split(outside(flowers, 0.18), 2).forEach((at, i) =>
      this.scatter(
        leaves,
        this.levels(
          (d) => spike(`spike${i}`, i ? 0.8 : 1.05, i ? '#8d76bd' : '#a85a9c', FERN, d),
          [8, 30],
        ),
        at,
        { cover: true, floor: 4.5 },
      ),
    );

    yield;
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
    const cobble = stone('hearth', 6, 0.86, '#a29b98', 0.82, 4);
    yield;
    this.scatter(hearth, [{ geometry: cobble, until: 60 }], ring, {
      sink: 0.1,
      casters: [this.plain(stone('hearth', 6, 0.86, '#a29b98', 0.82, 2), hearth)],
    });
    yield;
    // Pebbles kicked to the trail's edges, and a few leaves down, thickest beside the way.
    const grit = yield* grow(
      5200,
      near,
      0.09,
      [0.018, 0.062],
      (x, z, d) =>
        worn(x, z, d) *
        (0.12 + 0.6 * smooth(0.55, 1.4, d) + 0.5 * smooth(0.2, 0.6, rough(x, z, 1.3))),
    );
    yield;
    this.scatter(
      hearth,
      this.levels((d) => stone('grit', 7, 0.7, '#b3a08c', 0.7, [2, 1][d]), [7, 20]),
      grit,
      { sink: 0.15, cover: true },
    );
    const FALLEN = ['#8f9a42', '#a8a04a', '#7b6a3a', '#6f7f3c', '#b98a3c'];
    yield;
    const down = yield* grow(3900, [-12, 14, -80, 16], 0.34, [0.85, 1.25], (x, z, d) => {
      const trunk = Math.exp(-((nearTrunk(x, z) / 3.4) ** 2));
      const fire = smooth(1.2, 2.6, Math.hypot(x, z));
      return (
        fire *
        (0.3 + 0.4 * smooth(0.1, 0.55, rough(x + 7, z, 2.1)) + 0.5 * trunk) *
        (0.5 + 0.5 * smooth(0.3, 1.5, d))
      );
    });
    yield;
    split(outside(down, 0.1), 2).forEach((at, i) =>
      this.scatter(
        leaves,
        this.levels((d) => fallen(`fallen${i}`, 7 + i * 4, 0.36, FALLEN, d), [4.5, 26]),
        at,
        { tilt: 1, cover: true },
      ),
    );
    yield;
    // A few fist-sized stones, half in the earth of the way.
    const cobbles = outside(
      yield* grow(1300, near, 0.7, [0.045, 0.085], (x, z, d) => {
        const fire = smooth(1.6, 2.4, Math.hypot(x, z));
        return fire * worn(x, z, d) * (0.1 + 0.5 * smooth(0.4, 1.3, d));
      }),
      1,
    );
    const scree: Placed[] = [];
    // Pieces that have come off the bigger stones lie round them.
    for (const k of this.bedded) {
      if (k.size < 0.45) continue;
      const n = stony.int(4, 7);
      for (let i = 0; i < n; i++) {
        const a = stony.float(0, 6.283);
        const out = k.size * stony.float(0.9, 1.25) + 0.05;
        scree.push({
          x: k.x + Math.cos(a) * out,
          z: k.z + Math.sin(a) * out,
          yaw: stony.float(0, 6.28),
          size: stony.float(0.07, 0.2) * (0.6 + 0.4 * k.size),
        });
      }
    }
    yield;
    this.scatter(
      stones,
      this.levels((d) => pebble('cobble', d), [4, 9, 20]),
      // Clear of what people put down, over its whole height: under the belly of a log a stone
      // looks like a patch on its side.
      this.standing.clear([...cobbles, ...scree], 0.2),
      // Deeper than the big ones: with less than half in the ground a small stone just lies there.
      { sink: 0.4, cover: true },
    );

    yield;
    // What covers the floor between the tufts: clover in drifts, and dead twigs under the trees.
    const wantClover: Want = (x, z, d) => {
      const drifts = smooth(-0.05, 0.3, rough(x + 70, z - 20, 2.3));
      return off(x, z, d) * (0.34 + 0.6 * drifts) * (1 - 0.3 * darkness(x, z)) * fromHosta(x, z);
    };
    const patches = yield* grow(17800, near, 0.32, [0.75, 1.4], wantClover);
    const sidePatches = yield* beyond('clover', 3.3, 0.32, [0.75, 1.4], wantClover);
    // And wherever no tuft or clover came up within reach, right up to broad leaves and to things to
    // pick up: seen from close by, the ground between was bare green paint.
    const grown = new Spots(BARE, [...turf, ...patches]);
    const bare = (x: number, z: number) => !grown.within(x, z, BARE);
    yield;
    const between = outside(
      yield* grow(
        // Low has no triangles to spare for it.
        this.feet === FEET.low ? 0 : 70000,
        near,
        0.4,
        [0.9, 1.5],
        (x, z, d) => (bare(x, z) && fromHosta(x, z, 0.3) ? off(x, z, d) : 0),
        createRng('look-trial/between'),
      ),
      0.2,
    );
    yield;
    // Only close by, and in the simple models: further off the grass in front hides the ground.
    if (this.feet !== FEET.low) {
      const there = new Spots(BARE, [...farTurf, ...sideTurf, ...sidePatches]);
      between.push(
        ...outside(
          yield* beyond('between', 13, 0.4, [0.9, 1.5], (x, z, d) =>
            !there.within(x, z, BARE) && fromHosta(x, z, 0.3) ? off(x, z, d) : 0,
          ),
          0.2,
        ),
      );
      yield;
    }
    this.scatter(
      leaves,
      [
        { geometry: clover('clover0', 1), until: 4.5 },
        { geometry: clover('clover0', 2), until: 9 },
      ],
      between,
      { tilt: 0.9, cover: true, flat: true },
    );
    yield;
    split(outside(patches, 0.2), 2).forEach((some, i) =>
      this.scatter(
        leaves,
        this.levels((d) => clover(`clover${i}`, d), [4, 8, 12]),
        [...some, ...deal(outside(sidePatches, 0.2), 2, i)],
        {
          tilt: 0.9,
          cover: true,
        },
      ),
    );
    yield;
    const wantTwigs: Want = (x, z, d) => {
      const trunk = Math.exp(-((nearTrunk(x, z) / 2.6) ** 2));
      return (0.1 + 0.8 * trunk + 0.3 * darkness(x, z)) * (0.25 + 0.75 * smooth(0.4, 1.5, d));
    };
    const dropped = yield* grow(4700, near, 0.5, [0.7, 1.4], wantTwigs);
    const sideTwigs = yield* beyond('twigs', 0.95, 0.5, [0.7, 1.4], wantTwigs);
    yield;
    split(outside(dropped, 0.3), 2).forEach((at, i) =>
      this.scatter(
        hearth,
        this.levels((d) => twigs(`twigs${i}`, d), [4, 9, 16]),
        [...at, ...deal(outside(sideTwigs, 0.3), 2, i)],
        { tilt: 1, cover: true },
      ),
    );
    yield;
    // By their own rolls: one stops at its shape, and that is the same on every device.
    split([...this.bedded], 4, stony).forEach((at, i) => {
      const lean = (o: Placed) => leaning(o.x, o.z, ROCK_TILT, new Vector3());
      const lying = at.map((o) => ({ ...o, lean: lean(o) }));
      this.shaped.push({ shapes: [boulder(`rock${i}`, 1)], at: lying, sink: ROCK_SINK });
      this.scatter(
        stones,
        this.levels((d) => boulder(`rock${i}`, d), [15, 28, 80]),
        [...at, ...rim.stones.filter((_, k) => k % 4 === i)],
        // Set to the slope, or the side downhill hangs out of the bank.
        {
          sink: ROCK_SINK,
          tilt: ROCK_TILT,
          casters: [this.plain(boulder(`rock${i}`, 1), stones)],
        },
      );
    });
  }

  private levels(make: (detail: Detail) => BufferGeometry, until: readonly number[]): Level[] {
    return until.map((m, d) => ({ geometry: make(d as Detail), until: m }));
  }

  /**
   * The camera's collider, which then keeps above the trial's ground and tents. Ask once `stamped`
   * is known.
   */
  /**
   * What can hide a foe from the camera (#397 blind review: the enemy diamond on a lantern's
   * roof, its enemy behind it): the lanterns' heads, the trunks the camera keeps off, the tents
   * and huts. Candles are too small to hide anyone.
   */
  sightShapes(): SightShapes {
    return {
      balls: this.lanterns
        .filter((l) => l.power === undefined)
        .map((l) => ({ x: l.x, y: l.y, z: l.z, r: LANTERN_HEAD })),
      columns: [
        ...this.trunks
          .map((t) => ({ x: t.x, z: t.z, r: GIRTH[t.kind]! * t.size }))
          .filter((t) => t.r > 0.12),
        ...this.slabs.filter((b) => b.h > BIG_HIGH && !b.hollow).flatMap(columnsOf),
      ],
    };
  }

  boom(world: CameraCollider): CameraCollider {
    return new GroundCollider(
      this.stamped ? null : world,
      drawnHeight,
      undefined,
      this.mounds,
      (x, z) => this.cutaways.some((c) => c.holds(x, z)),
    );
  }

  /** The trunks that count for the shoulder. */
  private stems(): Block[] {
    // A young tree hides nobody: its needles part (`ltBough`), and its stem is a wrist thick.
    return this.trunks
      .map((t) => ({ x: t.x, z: t.z, r: GIRTH[t.kind]! * t.size }))
      .filter((t) => t.r > 0.12);
  }

  private barks: Block[] | null = null;
  private over: Shoulder | null = null;
  /**
   * The shoulder the camera looks over, `own` unless a trunk is in the way: 1 right, -1 left. With
   * `calm` false (a fight is on, which has its own camera) it goes back to `own` and stays there.
   */
  shoulder(
    who: { x: number; z: number },
    yaw: number,
    own: 1 | -1,
    rig: { shoulder: number; distance: number; shoulderRate: number },
    going: Going,
  ): number {
    this.calm = going.calm ?? true;
    if (!overShoulder()) return own;
    this.over ??= new Shoulder(this.stems());
    return this.over.side(who, yaw, own, T.ltTime.value, rig, going);
  }

  private calm = true;
  /** How far the camera has settled to being in a room (0 to 1), and when it was asked last. */
  private indoors = 0;
  private asked = Number.NEGATIVE_INFINITY;
  private riser: Rise | null = null;
  /**
   * How much steeper than `pitch` the camera looks down (rad), to see the player over a tent behind
   * them, and in a room to see less of its ceiling and more of its floor. Not while they aim or
   * fight.
   */
  rise(
    who: { x: number; y: number; z: number },
    yaw: number,
    pitch: number,
    side: number,
    rig: {
      shoulder: number;
      distance: number;
      aimDistance: number;
      pivotHeight: number;
      viewPitch: number;
    },
    aiming: boolean,
  ): number {
    const passed = T.ltTime.value - this.asked;
    this.asked = T.ltTime.value;
    const room = !aiming && this.cutaways.some((c) => c.holds(who.x, who.z)) ? 1 : 0;
    const step = passed >= 0 && passed < 0.5 ? passed / COMES_IN : 1;
    this.indoors += Math.max(-step, Math.min(step, room - this.indoors));
    Soles.indoors = this.indoors;
    const lower = LOWER * this.indoors * this.indoors * (3 - 2 * this.indoors);
    if (!overShoulder()) return lower;
    this.riser ??= new Rise(this.mounds, drawnHeight);
    const [down, aside] = [-(pitch + rig.viewPitch), side * rig.shoulder];
    const boom = {
      pivotHeight: rig.pivotHeight,
      distance: aiming ? rig.aimDistance : rig.distance,
    };
    const over = this.riser.over(who, yaw, down, T.ltTime.value, boom, aside, this.calm && !aiming);
    return Math.max(lower, over);
  }

  /** `eye` and `dir` as they would be without that. */
  unrisen(
    eye: Vector3,
    dir: Vector3,
    who: { x: number; y: number; z: number },
    yaw: number,
    rig: { pivotHeight: number },
  ): void {
    this.riser?.without(eye, dir, who, yaw, rig);
  }

  private readonly bare: (color: Color) => Material;
  private readonly cards: (map: Texture) => Material;
  /** Draws the game's own gatherables and containers with this place's surfaces. */
  found(root: Object3D): void {
    const by = new Map<Material, Material>();
    const dress = (m: Material): Material => {
      const old = m as MeshStandardMaterial;
      let mine = by.get(m);
      if (!mine) {
        mine =
          old.alphaTest > 0 && old.map
            ? this.cards(old.map)
            : this.bare(old.color.clone().multiplyScalar(m.name === 'node-stone' ? 0.3 : 0.55));
        mine.name = `trial:${m.name}`;
        this.materials.push(mine);
        by.set(m, mine);
      }
      return mine;
    };
    root.traverse((o) => {
      const mesh = o as InstancedMesh;
      if (!mesh.isInstancedMesh) return;
      mesh.material = Array.isArray(mesh.material)
        ? mesh.material.map(dress)
        : dress(mesh.material);
      // As the scatter draws: with a colour each, which is part of a program's key.
      const n = mesh.instanceMatrix.count;
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    });
  }

  /** What stands in it with a shape of its own, as drawn: what `stamp` takes the shapes from. */
  asDrawn(): readonly Standing[] {
    return this.shaped;
  }

  /** This place as data, for the world the simulation runs in (`stamp.json` is this, written down). */
  stamp(drawnAs: DrawnAs): WorldStamp {
    return stampOf(this.posts, this.slabs, this.shaped, drawnAs, 'look-trial');
  }

  /** The world the simulation runs in holds this place: its own bodies stop the player. */
  stamped = false;

  /** Before the player's input is sent: round the trees, and not out of the forest. */
  steer(cmd: { moveX: number; moveY: number; yaw: number }, at: { x: number; z: number }): void {
    if (!this.stamped) steer(cmd, at, this.posts, this.slabs);
  }

  /** The lowest the player may look (radians): what is sent, drawn and lit all follow from it. */
  readonly lowestLook = lowestLook;

  /**
   * Where the beam points. The game aims it at the ground the crosshair is on, some 18 m ahead: here
   * a bank or a figure stands in the way long before, and took the light on its feet. This is the
   * same line of sight, 7 m ahead of the player, where a figure's chest is.
   */
  aimBeam(
    eye: Vector3,
    at: { x: number; y: number; z: number },
    point: Vector3,
    portrait: number,
  ): void {
    landBeam(eye, at, point, portrait);
  }

  /** The viewer's own flashlight, once aimed: from its lens along `aim` to `point`. */
  shine(lens: Vector3, aim: Vector3, point: Vector3, level: number): void {
    // Tents and huts as well: the air's glow went in at a door and came out through the roof.
    this.barks ??= [
      ...this.stems(),
      ...this.slabs.filter((b) => b.h > BIG_HIGH && !b.hollow).flatMap(columnsOf),
    ];
    const reach = airReach(lens, aim, lens.distanceTo(point), this.barks);
    this.air?.update(lens, aim, reach, level * AIR * torchlight(T.ltDay.value));
  }

  /**
   * Once a frame, after the camera has moved: draws only what it sees. `foe`: whom the player fights;
   * no lamp, sign or washing stands before them either. `lower`: how far the player's chest is
   * below where it is when they stand (m).
   */
  cull(
    camera: Camera,
    player: { x: number; z: number } | null = null,
    foe: { x: number; z: number } | null = null,
    lower = 0,
  ): void {
    this.openings.lower = lower;
    this.openings.still = !this.calm;
    this.air?.seen(camera.position);
    if (!PLAYABLE_BUILD) this.stalker.update(T.ltDay.value, camera, T.ltSunDir.value);
    const { x, z } = camera.position;
    // A camera placed elsewhere, for a picture, looks past nobody: its line goes straight down.
    const follows = !!player && Math.hypot(player.x - x, player.z - z) < 8;
    if (follows) T.ltWho.value.set(player.x, drawnHeight(player.x, player.z) + 1.1, player.z);
    else T.ltWho.value.set(x, -1e6, z);
    for (const c of this.cutaways) c.update(camera, follows ? T.ltWho.value : null, T.ltTime.value);
    this.glances.update(
      T.ltTime.value,
      camera.position,
      T.ltWho.value,
      follows,
      T.ltGazes.value,
      T.ltWhos.value,
    );
    if (!plainNear())
      this.openings.update(
        camera.position,
        T.ltTime.value,
        T.ltOpen.value,
        follows ? T.ltWho.value : undefined,
        halfAcross(camera),
        foe && follows ? scratchFoe.set(foe.x, drawnHeight(foe.x, foe.z) + 1.1, foe.z) : null,
      );
    if (T.ltTime.value > this.counted + 1 || T.ltTime.value < this.counted) {
      this.counted = T.ltTime.value;
      this.plants.others = this.others(camera.position);
    }
    this.plants.update(camera, T.ltTime.value);
  }
  private counted = Infinity;

  /**
   * What the ground, the props too big to scatter, and all bodies take: the plants get the rest.
   * Returns what is drawn wherever one looks, and hands `plants` what is only drawn when in view.
   */
  private others(eye: Vector3): number {
    let scene: Object3D = this.root;
    while (scene.parent) scene = scene.parent;
    this.plants.apart = [];
    this.plants.lamp = false;
    let sum = 0;
    const visit = (o: Object3D) => {
      if (!o.visible || o === this.plants.root) return;
      const { geometry, isInstancedMesh, count } = o as InstancedMesh;
      const light = o as SpotLight;
      // A lamp that is out draws no shadows (`scene-lighting`): nothing then counts for it. A fire's
      // shadows, six pictures of them, are of people only: no plant is in them.
      if (light.isSpotLight && light.castShadow && light.shadow.autoUpdate)
        this.plants.lamp = this.shadows;
      if ((o as Mesh).isMesh && geometry && o.layers.mask) {
        const n = isInstancedMesh ? count : 1;
        const all = triangles(geometry);
        // A body carries its shadow's shape in its own index, past what the picture draws.
        const own = Math.min(all, geometry.drawRange.count / 3);
        const cost = own * n;
        const shadow = (geometry.userData.full ? all - own : own) * n;
        if (!geometry.boundingSphere) geometry.computeBoundingSphere();
        // Many of a kind in one mesh are left out together, if anything has said how far they reach.
        const group = isInstancedMesh ? (o as InstancedMesh).boundingSphere : null;
        const sphere = (group ?? geometry.boundingSphere!).clone().applyMatrix4(o.matrixWorld);
        // Limbs reach out of the shape a body was made in.
        if (!group) sphere.radius *= 1.3;
        const culled = o.frustumCulled && (!isInstancedMesh || !!group);
        if (culled) this.plants.apart.push({ sphere, cost });
        else sum += cost;
        const reached = !culled || sphere.distanceToPoint(eye) < T.ltShade.value;
        if (o.castShadow && this.shadows && reached) sum += shadow;
      }
      for (const child of o.children) visit(child);
    };
    visit(scene);
    return sum;
  }

  heightAt(x: number, z: number): number {
    return drawnHeight(x, z);
  }

  /** What is underfoot there: the ground as drawn, or a building's floor. */
  floorAt(x: number, z: number): number {
    for (const c of this.cutaways) if (c.holds(x, z)) return c.floor;
    return drawnHeight(x, z);
  }

  /** The light being drawn, and what makes it pass through dusk and dawn, where that is on. */
  private readonly moment = moment({ at: 0, day: 1 });
  private readonly twilight = goldenDusk() ? new Twilight() : null;
  /** Before the atmosphere's update: `share` (0..1) of `phase` is over, `seconds` after it began. */
  clock(phase: Phase, share: number, seconds: number): void {
    if (this.twilight) copyMoment(this.twilight.at(phase, share, seconds), this.moment);
  }

  /** Grade and exposure for this frame's daylight, over the game's own look (`Atmosphere.tune`). */
  tune = (look: LookSettings): void => {
    if (this.twilight) look.sky.daylight = this.moment.day;
    const d = look.sky.daylight;
    look.post.exposure = 1;
    look.post.vignette = 0.32 - 0.06 * d;
    look.post.grain = 0.035;
    look.post.bloomIntensity = 0.55;
    look.post.bloomThreshold = 0.95;
    look.moon.cloudShade = 0;
    look.day.shafts = 0;
    // By day the camp fire is a flame, not a lamp.
    const lit = evening(d);
    look.fire.intensity = 4 + 6 * lit;
    look.fire.kelvin = 2550;
    // The trial's trail is pale: the game's beam burns it white. By day a torch gives
    // nothing: however little, it is a white disc on canvas at arm's length.
    const f = look.flashlight;
    const torch = torchlight(d);
    f.intensity = BEAM.intensity * 0.55 * torch;
    // Upright the target fills the picture's height: a wider beam lights the ground before and
    // behind it, where its shadow falls, instead of a patch that stops at its feet.
    f.upright.intensity = BEAM.upright * 0.8 * torch;
    f.upright.angleDeg = f.angleDeg = 32;
    // The beam shows in the damp air at night.
    f.beam = this.air ? 0 : 0.1 + 2.4 * torch;
    const g = look.post.grade;
    // In steps too small to see: each new grade bakes a table.
    const s = Math.round(d * 32) / 32;
    g.saturation = 1 - 0.14 * s;
    g.contrast = 1.05 + 0.03 * s;
    g.shadowTint = { r: -0.004 * s, g: 0.004, b: 0.012 };
    g.highlightTint = { r: 1.02, g: 1, b: 0.97 };
  };

  /** The sun or moon, and the light of the sky and the ground. After the atmosphere's own update. */
  /** The ground the fire keeps safe now, as the simulation tells it: the mist gives way there. */
  clear(safe: Safe | null, dt: number): void {
    keepSafe(T.ltSafe.value, safe, dt);
  }

  light(key: DirectionalLight, sky: HemisphereLight, daylight: number, dt: number): void {
    const m = this.moment;
    if (!this.twilight) plain(daylight, m);
    setMoment(m);
    this.figures.light(daylight);
    T.ltTime.value += dt;
    key.color.copy(m.sun);
    key.position.copy(key.target.position).addScaledVector(T.ltSunDir.value, SUN_AWAY);
    const view = key.shadow.camera;
    if (view.far !== SUN_AWAY + 60) {
      // As much slack in metres as over the game's own, shorter range.
      key.shadow.bias = -0.095 / (SUN_AWAY + 60);
      view.far = SUN_AWAY + 60;
      view.updateProjectionMatrix();
    }
    key.intensity = m.sunPower;
    // By the fire, hard moon shadows would show as rust-red stains.
    key.shadow.intensity = 0.62 + 0.38 * daylight;
    sky.color.copy(m.sky);
    sky.groundColor.copy(m.bounce);
    sky.intensity = m.skyPower;
    // By day the watchers are shades without eyes.
    const seen = dims(daylight, 0.65, 0.45);
    T.ltEyes.value.set('#c4d48a').multiplyScalar((0.55 + 2 * (1 - daylight)) * seen);
    this.flames.visible = daylight < 0.95;
    const lit = evening(daylight);
    this.flames.color.setRGB(3.4, 1.75, 0.55).multiplyScalar(lit);
    // One window at the top of the tower is lit, at night only.
    this.glass.color.setRGB(3.4, 1.75, 0.55).multiplyScalar(lit);
    // Nobody home: dull glass, the last of the day to go.
    this.glass.color.lerp(scratch.set('#48575a'), 1 - dims(daylight, 1, 0.94));
  }

  dispose(): void {
    amongst();
    this.root.traverse((o) => (o as Mesh).geometry?.dispose());
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
    this.player.dispose();
    this.root.removeFromParent();
  }
}
/** A lantern's head as a ball that hides what is behind it, metres (agent's choice, #397). */
const LANTERN_HEAD = 0.3;

/** A candle's light, against a lantern's. */
const CANDLE = 0.22;
const scratch = new Color();
const scratchFoe = new Vector3();
/** Half of what the picture shows across (rad); as if held sideways if it is no such camera. */
function halfAcross(camera: Camera): number | undefined {
  const { fov, aspect } = camera as Partial<PerspectiveCamera>;
  return fov && aspect ? Math.atan(aspect * Math.tan((fov * Math.PI) / 360)) : undefined;
}
/** So far off (m), the light's view holds every tree whose shadow comes near, to its top. */
const SUN_AWAY = 110;

/** A tent or hut: it would hide a player from the waist up. */
const isBig = (size: number, hold: Hold) =>
  hold[1] * size > 1.15 && Math.min(hold[0], hold[2]) * size > 0.6;
/** Marks what throws its whole shadow even while it is gone (`dappledDepth`). */
const STAYS_SHADY = 2;
/** Marks parts of one thing to go as a whole near the camera, and returns its box (`Openings`). */
function whole(
  parts: readonly (BufferGeometry | undefined)[],
  body?: BufferGeometry,
  size = 1,
): Hold {
  const box = new Box3();
  const shapes = parts.filter((g) => g !== undefined);
  // Its body alone where it has one: guy ropes reach metres past a tent.
  for (const g of body ? [body] : shapes) {
    g.computeBoundingBox();
    box.union(g.boundingBox!);
  }
  const half = (a: number, z: number) => Math.max(Math.abs(a), Math.abs(z));
  const hold: Hold = [half(box.min.x, box.max.x), box.max.y, half(box.min.z, box.max.z)];
  // A tent only goes for the camera: its shade stays on the grass.
  const tent = isBig(size, hold) && hold[1] * size < LOOKS_OVER;
  for (const g of shapes) solid(g, tent ? STAYS_SHADY : 1);
  return hold;
}
/** Marks a shape to go as a whole, and to throw a shadow without gaps (-1: with a leaf's own). */
function solid(g: BufferGeometry, mark = 1): BufferGeometry {
  const n = g.getAttribute('position').count;
  return g.setAttribute('aHold', new BufferAttribute(new Float32Array(n).fill(mark), 1));
}
/** As thick as this (m, by its size) a young tree stops somebody: its boughs count. */
const THICK = 0.2;
/** How far a stone goes with the slope it lies on. */
const ROCK_TILT = 0.8;
/** Where the top points of what goes with the slope by a share of `much`. */
const leaning = (x: number, z: number, much: number, out: Vector3) =>
  lie(x, z, 0.4, out)
    .lerp(UPRIGHT, 1 - much)
    .normalize();
const UPRIGHT = new Vector3(0, 1, 0);
/** Straight up from the ground at (x, z), taken over `e` metres either way. */
function lie(x: number, z: number, e: number, out: Vector3): Vector3 {
  return out
    .set(
      groundHeight(x - e, z) - groundHeight(x + e, z),
      2 * e,
      groundHeight(x, z - e) - groundHeight(x, z + e),
    )
    .normalize();
}
/** As far as this (m) in front of what people left, nothing hides it from the way. */
const LANE = 4.5;
/** For each of `left`: how far ahead of it, towards the way, a point lies, and how far aside. */
function lanes(left: readonly { x: number; z: number }[]) {
  return left.map((o) => {
    const off = (p: { x: number; z: number }) => Math.hypot(p.x - o.x, p.z - o.z);
    const p = TRAIL_LINE.reduce((a, b) => (off(b) < off(a) ? b : a));
    const [u, v] = [(p.x - o.x) / off(p), (p.z - o.z) / off(p)];
    return (at: { x: number; z: number }) => {
      const [x, z] = [at.x - o.x, at.z - o.z];
      const ahead = x * u + z * v;
      const aside = Math.abs(x * v - z * u);
      /** To the nearest point of its first 2.5 m, where a bough would lie right across the thing. */
      const gap = Math.hypot(aside, ahead - Math.min(2.5, Math.max(0, ahead)));
      return { ahead, aside, gap };
    };
  });
}

/**
 * Fits a shape to the ground where it stands: its foot follows every rise and dip, and higher up
 * it only leans with the slope over `span` metres, so that cloth and poles stay true.
 */
function settle(g: BufferGeometry, at: Placed, span: number): BufferGeometry {
  const p = g.getAttribute('position');
  const n = lie(at.x, at.z, span, new Vector3());
  const [cos, sin] = [Math.cos(at.yaw) * at.size, Math.sin(at.yaw) * at.size];
  const foot = drawnHeight(at.x, at.z);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const [dx, dz] = [x * cos + z * sin, z * cos - x * sin];
    const slope = -(n.x * dx + n.z * dz) / n.y;
    const rise = drawnHeight(at.x + dx, at.z + dz) - foot;
    p.setY(i, y + (slope + (rise - slope) * Math.exp(-2.5 * Math.max(0, y))) / at.size);
  }
  return g;
}
/** How much the lit air in the beam shows at night. */
const AIR = 0.035;
const BEAM = {
  intensity: DEFAULT_LOOK.flashlight.intensity,
  upright: DEFAULT_LOOK.flashlight.upright.intensity,
};

/** As tall as `isBig` takes a tent or hut to be (m). */
const BIG_HIGH = 1.15;

/**
 * A tent or hut as upright columns, for what hides a foe from the camera (#397): a row along its
 * length, as main's `rowOf` made them. The playable keeps them as slabs (#412), widened by
 * `STAND_OFF` when they stand higher than a head.
 */
export function columnsOf(b: Slab): { x: number; z: number; r: number; top: number }[] {
  const off = b.h > HEAD_HIGH ? STAND_OFF : 0;
  const [w, d] = [b.w - off, b.d - off];
  const r = Math.min(w, d) * (b.h > HEAD_HIGH ? 0.5 : 1);
  const line = (half: number) => {
    const n = Math.max(0, Math.ceil((half - r) / (r * 0.8)));
    return Array.from({ length: 2 * n + 1 }, (_, i) => (n ? ((half - r) * (i - n)) / n : 0));
  };
  const [cos, sin] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  const top = drawnHeight(b.x, b.z) + b.h;
  return line(w).flatMap((a) =>
    line(d).map((c) => ({ x: b.x + a * cos + c * sin, z: b.z - a * sin + c * cos, r, top })),
  );
}

/** An instance's tint that changes nothing (`instanceColor` multiplies the vertex colour). */
const UNTINTED = new Color(1, 1, 1);
