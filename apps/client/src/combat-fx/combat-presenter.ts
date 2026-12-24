/**
 * Combat presentation (#40): turns the authority's combat events into what the player sees and
 * feels. It never decides an outcome: damage, blocks, parries and defeats come from the sim
 * (`ENTITY_DAMAGED`, `ATTACK_PARRIED`, `ATTACK_STARTED`, `ENTITY_DEFEATED`), and the fighters'
 * combat actions (attack, block, dodge, stagger, defeated) animate from the snapshot.
 *
 * Every gore decision goes through `resolveGoreTreatment` with the fighter's own rules: a
 * player's `gore-policy` (by age band) or a creature's `gore-profile`. Nothing here reads an age
 * band or a content id; it shows exactly the treatment it is given.
 *
 * Everything drawn is pooled and allocated at load: particles (blood, sparks, embers), ground
 * decals (splats, pools), wound caps and a few severed pieces. `warmUpExtras` shows the game's
 * shader warm-up one of everything (faded bodies and severed pieces included), so no program
 * compiles mid-play.
 */
import type { EntityId, HitLocation, SimEvent } from '@fch/protocol';
import {
  AdditiveBlending,
  type Bone,
  type Camera,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  SphereGeometry,
  Vector2,
  Vector3,
} from 'three';
import type { CharacterView } from '../characters/character-view';
import type { CharacterRig } from '../characters/rigs';
import { DecalPool } from './decals';
import { dropTexture, mistTexture, splatTextures, woundNormalTexture } from './fx-textures';
import {
  type BodyTreatment,
  type GoreEvent,
  type GoreRules,
  type GoreSettings,
  hitSeverity,
  resolveGoreTreatment,
} from './gore-treatment';
import { impactFeel, type ImpactSettings, SHAKE_SECONDS, shakeOffset } from './impact-feel';
import { ParticlePool } from './particles';
import { buildSeveredPiece, findBone } from './severed-parts';

/** A fighter's gore rules and colours (from its policy or profile). */
export interface FighterGore {
  readonly rules: GoreRules;
  readonly bloodColor: string;
  readonly woundColor: string;
}

/** What the presenter needs of a drawn fighter. */
export interface PresentedFighter {
  /** Placed at the fighter's position each frame. */
  readonly root: Object3D;
  readonly character: CharacterView | null;
  readonly rig: CharacterRig | null;
  readonly gore: FighterGore;
  readonly healthMax: number;
  /** The authority shows it down (`DEFEATED`); when it is up again its treatment is undone. */
  readonly defeated: boolean;
}

export interface CombatPresenterOptions {
  /** The drawn fighter for an entity, or null when it is not drawn. */
  fighter(id: EntityId): PresentedFighter | null;
  /** The local player's entity. */
  localId(): EntityId | undefined;
  /** Terrain height (NaN before the world loads). */
  groundAt(x: number, z: number): number;
  settings(): GoreSettings & ImpactSettings;
  /** Give new objects the scene's look (its fog), as everything else in the world has. */
  applyLook?: (root: Object3D) => void;
  /** Where the local player's cut-away overlay goes (none in tests). */
  overlayParent?: HTMLElement | null;
  /** Randomness for spread (presentation only; the sim's RNG is never used here). */
  random?: () => number;
}

/** Agent's choice, tuned by eye. */
const FADE_DELAY = 0.5;
const FADE_SECONDS = 1.1;
/** A faded (downed) body stays faintly visible: it can still be revived. */
const FADE_FLOOR = 0.22;
const CUT_AWAY_HOLD = 1.4;
const SPURT_SECONDS = 1.3;
const MAX_PIECES = 8;
const PIECE_LIFE = 40;
const DROP_SPEED = 3.2;
const GROUND_DARKEN = 0.32;
/**
 * A wound's spray: a short cone (half-angle, rad) glancing off the struck surface, droplets that live
 * at most `DROP_LIFE` s (a quick, readable impact, not a shower), and a mist puff at the wound.
 */
const SPRAY_CONE = 0.42;
/**
 * The cone's axis: this much on along the blow, this much swept sideways round the body, this
 * much up. It leaves from the struck surface's flank (`FLANK` m towards the sweep), so it clears
 * the body's outline at once instead of crossing it.
 */
const GLANCE_ON = 0.8;
const GLANCE_SIDE = 0.4;
const GLANCE_UP = 0.35;
const FLANK = 0.1;
const DROP_LIFE = 0.35;
const MIST_LIFE = 0.3;
/** Droplets in the air: a little greyer than the profile's colour, so they never read pink. */
const AIR_DESATURATE = 0.3;
/** At most this many droplets of a spray leave a mark on the ground. */
const MAX_DROP_DECALS = 3;
/**
 * How far in front of the hit bone the body's surface is (m), at scale 1: blood starts on the
 * skin facing the blow, not inside the body or in the air before it.
 */
const SURFACE_DEPTH: Readonly<Record<HitLocation, number>> = {
  HEAD: 0.09,
  TORSO: 0.12,
  LEGS: 0.07,
};

interface BodyState {
  treatment: BodyTreatment;
  t: number;
}

interface Piece {
  group: Group;
  v: Vector3;
  spin: Vector3;
  age: number;
  resting: boolean;
}

interface Spurt {
  id: EntityId;
  bone: Bone;
  color: Color;
  t: number;
}

const scratch = new Vector3();
const scratch2 = new Vector3();
const dir = new Vector3();
const coneAxis = new Vector3();
const coneSide = new Vector3();
const coneUp = new Vector3();
const drop = new Vector3();

export class CombatPresenter {
  readonly root = new Group();
  private readonly options: CombatPresenterOptions;
  private readonly random: () => number;
  private readonly blood: ParticlePool;
  private readonly mist: ParticlePool;
  /** Blood sprays shown so far (tests and captures: droplets are gone within `DROP_LIFE`). */
  private sprays = 0;
  /** Sprays shown per fighter, so a review capture can wait for one fighter's blood. */
  private readonly bled = new Map<EntityId, number>();
  private readonly sparks: ParticlePool;
  private readonly decals: DecalPool;
  private readonly capGeometry = new SphereGeometry(1, 12, 8);
  private readonly capNormal = woundNormalTexture();
  private readonly capMaterials = new Map<string, MeshStandardMaterial>();
  private readonly colors = new Map<string, Color>();
  private readonly ownMaterials: Material[] = [];
  private readonly bodies = new Map<EntityId, BodyState>();
  private readonly caps = new Map<EntityId, Mesh[]>();
  private readonly pieces: Piece[] = [];
  private readonly spurts: Spurt[] = [];
  private readonly sparkColor = new Color('#ffcf7a');
  private readonly emberColor = new Color('#ff7a2f');
  private shakeT = SHAKE_SECONDS;
  private shakeStrength = 0;
  private readonly shake = { yaw: 0, pitch: 0, roll: 0 };
  private overlay: HTMLDivElement | null = null;
  private overlayT = -1;

  constructor(options: CombatPresenterOptions) {
    this.options = options;
    this.random = options.random ?? Math.random;
    const dropMap = dropTexture();
    // Blood in the air: unlit and outside the exposure, so a droplet shows the profile's dark red
    // as it is. Lit, the night's grey sky reflection on a speck that small outweighs its colour
    // (it reads as ash), and exposed for the night, it sinks into a black shirt.
    const bloodMaterial = new MeshBasicMaterial({
      map: dropMap,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    // The mist off a wound: the same program (same map flags), thinner.
    const mistMaterial = new MeshBasicMaterial({
      map: mistTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.5,
    });
    // Sparks and embers: their own light.
    const sparkMaterial = new MeshBasicMaterial({
      map: dropMap,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
    const splat = splatTextures();
    // Wet: a soft sheen and the rim's relief. Glossier, the moon's highlight washes it pale.
    const decalMaterial = new MeshStandardMaterial({
      map: splat.map,
      normalMap: splat.normalMap,
      normalScale: new Vector2(0.35, 0.35),
      transparent: true,
      depthWrite: false,
      roughness: 0.8,
      metalness: 0,
      // A flat pool at a grazing angle otherwise mirrors the pale fog and sky and reads as milk.
      envMapIntensity: 0.2,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.ownMaterials.push(bloodMaterial, mistMaterial, sparkMaterial, decalMaterial);
    this.decals = new DecalPool(decalMaterial, {
      capacity: 48,
      groundAt: options.groundAt,
      lifeSeconds: 45,
    });
    this.blood = new ParticlePool(bloodMaterial, {
      capacity: 384,
      gravity: 9.8,
      drag: 0.55,
      fade: 'SHRINK',
      groundAt: options.groundAt,
    });
    this.mist = new ParticlePool(mistMaterial, {
      capacity: 32,
      gravity: 0.4,
      drag: 0.02,
      fade: 'PUFF',
    });
    this.sparks = new ParticlePool(sparkMaterial, {
      capacity: 160,
      gravity: 6,
      drag: 0.3,
      fade: 'DIM',
      groundAt: options.groundAt,
      bounce: 0.35,
    });
    this.root.name = 'combat-fx';
    this.blood.mesh.name = 'blood';
    this.mist.mesh.name = 'blood-mist';
    this.root.add(this.decals.mesh, this.mist.mesh, this.blood.mesh, this.sparks.mesh);
    if (options.overlayParent) {
      const div = document.createElement('div');
      div.dataset.testid = 'cut-away';
      div.setAttribute('aria-hidden', 'true');
      Object.assign(div.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        background: 'radial-gradient(ellipse at center, rgba(5,6,8,0.55), rgba(5,6,8,0.97))',
        opacity: '0',
      } satisfies Partial<CSSStyleDeclaration>);
      options.overlayParent.appendChild(div);
      this.overlay = div;
    }
  }

  /** Live particle and decal counts (tests, the e2e check). */
  get stats(): {
    blood: number;
    sprays: number;
    sparks: number;
    decals: number;
    pieces: number;
  } {
    return {
      blood: this.blood.count,
      sprays: this.sprays,
      sparks: this.sparks.count,
      decals: this.decals.count,
      pieces: this.pieces.length,
    };
  }

  /** How many times `id` has bled (tests and review captures). */
  bledCount(id: EntityId): number {
    return this.bled.get(id) ?? 0;
  }

  /** Present a batch of the authority's events. */
  handle(events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'ENTITY_DAMAGED':
          this.damaged(e);
          break;
        case 'ATTACK_PARRIED':
          this.parried(e.entityId, e.sourceId);
          break;
        case 'ATTACK_STARTED':
          this.options
            .fighter(e.entityId)
            ?.character?.setActionLength(e.windupMs + e.activeMs + e.recoveryMs);
          break;
        case 'ENTITY_DEFEATED':
          this.down(e.entityId, { kind: 'DOWNED' });
          break;
        default:
          break;
      }
    }
  }

  private damaged(e: Extract<SimEvent, { type: 'ENTITY_DAMAGED' }>): void {
    const target = this.options.fighter(e.entityId);
    if (!target) return;
    const attacker = e.sourceId === null ? null : this.options.fighter(e.sourceId);
    const settings = this.options.settings();
    const event: GoreEvent = {
      kind: 'HIT',
      damage: e.amount,
      healthMax: target.healthMax,
      hitLocation: e.hitLocation ?? 'TORSO',
      damageType: e.damageType ?? 'PHYSICAL',
      blocked: e.blocked === true,
      lethal: e.health !== undefined && e.health <= 0,
    };
    const t = resolveGoreTreatment(target.gore.rules, settings, event);
    const at = this.hitPoint(target, event.hitLocation, attacker);
    this.blowDirection(target, attacker, dir);
    const severity = hitSeverity(e.amount, target.healthMax);
    if (t.sparks > 0) this.burst(this.sparks, at, dir, t.sparks, this.sparkColor, 4.5, 0.012);
    if (t.embers > 0) this.burst(this.sparks, at, dir, t.embers, this.emberColor, 2.2, 0.02);
    if (t.spray > 0) {
      this.spray(at, dir, t.spray, t.splat, target.gore.bloodColor, severity);
      this.bled.set(e.entityId, (this.bled.get(e.entityId) ?? 0) + 1);
    }
    if (t.sever) this.sever(e.entityId, target, t.sever, attacker);
    if (!event.blocked && t.sever === null && e.health !== undefined && e.health > 0) {
      target.character?.flinch();
    }
    const local = this.options.localId();
    const feel = impactFeel(
      {
        damage: e.amount,
        healthMax: target.healthMax,
        blocked: event.blocked,
        parried: false,
        local: e.entityId === local ? 'VICTIM' : e.sourceId === local ? 'ATTACKER' : 'NONE',
      },
      settings,
    );
    this.feel(feel.hitStopMs, feel.shake, target, attacker);
  }

  private parried(defenderId: EntityId, attackerId: EntityId): void {
    const defender = this.options.fighter(defenderId);
    if (!defender) return;
    const attacker = this.options.fighter(attackerId);
    const at = this.hitPoint(defender, 'TORSO', attacker, true);
    this.blowDirection(defender, attacker, dir).negate();
    this.burst(this.sparks, at, dir, 26, this.sparkColor, 5.5, 0.012);
    const local = this.options.localId();
    const feel = impactFeel(
      {
        damage: 0,
        healthMax: defender.healthMax,
        blocked: false,
        parried: true,
        local:
          defenderId === local ? 'ATTACKER' : attackerId === local ? 'VICTIM' : ('NONE' as const),
      },
      this.options.settings(),
    );
    this.feel(feel.hitStopMs, feel.shake, defender, attacker);
  }

  private feel(
    hitStopMs: number,
    shake: number,
    a: PresentedFighter,
    b: PresentedFighter | null,
  ): void {
    if (hitStopMs > 0) {
      a.character?.hitStop(hitStopMs);
      b?.character?.hitStop(hitStopMs);
    }
    if (shake > 0 && (this.shakeT >= SHAKE_SECONDS || shake >= this.shakeStrength)) {
      this.shakeT = 0;
      this.shakeStrength = shake;
    }
  }

  /** A fighter went down (or died): its body treatment, by its rules. */
  private down(id: EntityId, event: GoreEvent): void {
    const fighter = this.options.fighter(id);
    if (!fighter) return;
    const t = resolveGoreTreatment(fighter.gore.rules, this.options.settings(), event);
    this.bodies.set(id, { treatment: t.body, t: 0 });
    if (t.pool > 0) {
      const p = fighter.root.position;
      // The pool spreads from under the body once it has fallen.
      this.decals.add(p.x, p.z, t.pool, this.groundColor(fighter.gore.bloodColor), 0, 2.4, 0.9);
    }
    if (t.body === 'CUT_AWAY' && id === this.options.localId() && this.overlay) this.overlayT = 0;
  }

  /** Where on the target a blow lands (world space, into a shared scratch vector). */
  private hitPoint(
    target: PresentedFighter,
    location: HitLocation,
    attacker: PresentedFighter | null,
    guard = false,
  ): Vector3 {
    const bone = target.rig?.hitBones?.[location];
    const at =
      bone && target.character?.boneWorldPosition(bone, scratch2)
        ? scratch2
        : scratch2.copy(target.root.position).setY(target.root.position.y + 1.2);
    // On the skin facing the blow; a guarded blow meets the forearms, in front of the body.
    this.blowDirection(target, attacker, dir);
    const depth = SURFACE_DEPTH[location] * Math.abs(target.root.scale.x);
    at.addScaledVector(dir, guard ? -0.32 : -depth);
    return at;
  }

  /** The direction a blow travels (attacker → target, level), into `out`. */
  private blowDirection(
    target: PresentedFighter,
    attacker: PresentedFighter | null,
    out: Vector3,
  ): Vector3 {
    if (attacker) {
      out.subVectors(target.root.position, attacker.root.position).setY(0);
    } else {
      // The target's back: it was hit from the front.
      const yaw = target.root.rotation.y;
      out.set(Math.sin(yaw), 0, Math.cos(yaw));
    }
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    return out.normalize();
  }

  private burst(
    pool: ParticlePool,
    at: Vector3,
    direction: Vector3,
    count: number,
    color: Color,
    speed: number,
    size: number,
  ): void {
    const r = this.random;
    for (let i = 0; i < count; i++) {
      const s = speed * (0.45 + 0.75 * r());
      pool.spawn({
        x: at.x + (r() - 0.5) * 0.08,
        y: at.y + (r() - 0.5) * 0.08,
        z: at.z + (r() - 0.5) * 0.08,
        vx: (direction.x + (r() - 0.5) * 1.1) * s,
        vy: (0.35 + r() * 0.9) * s * 0.6,
        vz: (direction.z + (r() - 0.5) * 1.1) * s,
        life: 0.35 + r() * 0.6,
        size: size * (0.6 + r() * 0.9),
        stretch: 0.035,
        color,
      });
    }
  }

  /**
   * A wound's spray: droplets in a short cone off the struck surface's flank (on along the blow,
   * swept a little round the body the way a swing travels, and tipped up), stretched along their
   * motion and falling, a soft mist where the blow landed, and a few small marks on the ground
   * where droplets come down. `splat` is the marks' size (none at MINIMAL blood).
   */
  private spray(
    at: Vector3,
    direction: Vector3,
    count: number,
    splat: number,
    bloodHex: string,
    severity: number,
  ): void {
    const r = this.random;
    this.sprays++;
    const air = this.airColor(bloodHex);
    this.color(bloodHex);
    // The swing's sweep: a right-handed blow travels to the attacker's left.
    coneSide.set(direction.z, 0, -direction.x);
    const ox = at.x + coneSide.x * FLANK - direction.x * 0.02;
    const oz = at.z + coneSide.z * FLANK - direction.z * 0.02;
    coneAxis
      .set(direction.x * GLANCE_ON, GLANCE_UP, direction.z * GLANCE_ON)
      .addScaledVector(coneSide, GLANCE_SIDE)
      .normalize();
    coneSide.set(-coneAxis.z, 0, coneAxis.x).normalize();
    coneUp.crossVectors(coneSide, coneAxis);
    const speed = DROP_SPEED * (0.55 + 0.45 * severity);
    const g = 9.8;
    const marks = splat > 0 ? Math.min(MAX_DROP_DECALS, Math.max(1, Math.round(count / 5))) : 0;
    const every = marks > 0 ? Math.max(1, Math.floor(count / marks)) : 0;
    let left = marks;
    for (let i = 0; i < count; i++) {
      const a = r() * Math.PI * 2;
      const c = SPRAY_CONE * Math.sqrt(r());
      drop
        .copy(coneAxis)
        .multiplyScalar(Math.cos(c))
        .addScaledVector(coneSide, Math.cos(a) * Math.sin(c))
        .addScaledVector(coneUp, Math.sin(a) * Math.sin(c));
      const s = speed * (0.6 + 0.6 * r());
      const x = ox + (r() - 0.5) * 0.03;
      const y = at.y + (r() - 0.5) * 0.03;
      const z = oz + (r() - 0.5) * 0.03;
      this.blood.spawn({
        x,
        y,
        z,
        vx: drop.x * s,
        vy: drop.y * s,
        vz: drop.z * s,
        life: DROP_LIFE * (0.6 + 0.4 * r()),
        size: 0.026 + 0.016 * r(),
        stretch: 0.08,
        color: air,
      });
      // Where this droplet would come down (ballistic, drag ignored but for a shortened reach).
      if (left > 0 && i % every === 0) {
        const ground = this.options.groundAt(x, z);
        const h = y - ground;
        if (Number.isFinite(h) && h > 0) {
          const vy = drop.y * s;
          const fall = (vy + Math.sqrt(vy * vy + 2 * g * h)) / g;
          const reach = fall * s * 0.75;
          this.decals.add(
            x + drop.x * reach,
            z + drop.z * reach,
            splat * (0.16 + 0.12 * r()),
            this.groundColor(bloodHex),
            r() * Math.PI * 2,
            0.08,
            fall,
          );
          left--;
        }
      }
    }
    // The mist: a soft puff where the blow landed, drifting on with it.
    const puffs = count >= 8 ? 2 : 1;
    for (let i = 0; i < puffs; i++) {
      this.mist.spawn({
        x: ox + coneAxis.x * 0.03,
        y: at.y + (r() - 0.5) * 0.04,
        z: oz + coneAxis.z * 0.03,
        vx: coneAxis.x * (0.5 + 0.4 * r()),
        vy: 0.1,
        vz: coneAxis.z * (0.5 + 0.4 * r()),
        life: MIST_LIFE * (0.8 + 0.2 * r()),
        size: 0.14 + 0.08 * severity + 0.04 * r(),
        stretch: 0,
        color: air,
      });
    }
  }

  /** Droplets in the air: the profile's colour, a little greyer (never pink). */
  private airColor(hex: string): Color {
    const key = `air:${hex}`;
    let c = this.colors.get(key);
    if (!c) {
      c = new Color(hex);
      const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      c.setRGB(
        c.r + (l - c.r) * AIR_DESATURATE,
        c.g + (l - c.g) * AIR_DESATURATE,
        c.b + (l - c.b) * AIR_DESATURATE,
      );
      this.colors.set(key, c);
    }
    return c;
  }

  private lastBlood = new Color('#6e0d0d');
  private groundBlood = new Color('#6e0d0d').multiplyScalar(GROUND_DARKEN);

  private color(hex: string): Color {
    let c = this.colors.get(hex);
    if (!c) {
      c = new Color(hex);
      this.colors.set(hex, c);
    }
    this.lastBlood = c;
    return c;
  }

  /** Blood on the ground: darker than in the air, soaking into the earth and leaf litter. */
  private groundColor(hex: string): Color {
    const key = `ground:${hex}`;
    let c = this.colors.get(key);
    if (!c) {
      c = new Color(hex).multiplyScalar(GROUND_DARKEN);
      this.colors.set(key, c);
    }
    return c;
  }

  private capMaterial(hex: string): MeshStandardMaterial {
    let m = this.capMaterials.get(hex);
    if (!m) {
      m = new MeshStandardMaterial({
        color: hex,
        roughness: 0.35,
        normalMap: this.capNormal,
      });
      this.capMaterials.set(hex, m);
      this.options.applyLook?.(new Mesh(this.capGeometry, m));
    }
    return m;
  }

  /** Take a part off: the piece flies, the stump gets a wound cap and spurts for a moment. */
  private sever(
    id: EntityId,
    target: PresentedFighter,
    part: keyof NonNullable<CharacterRig['severBones']>,
    attacker: PresentedFighter | null,
  ): void {
    const character = target.character;
    const names = target.rig?.severBones?.[part];
    if (!character || !names || names.length === 0) return;
    // Of a pair (arms, legs), the side nearer the blow.
    let name = names[0]!;
    if (names.length > 1 && attacker) {
      let best = Infinity;
      for (const n of names) {
        if (character.isSevered(n)) continue;
        const p = character.boneWorldPosition(n, scratch);
        const d = p ? p.distanceToSquared(attacker.root.position) : Infinity;
        if (d < best) {
          best = d;
          name = n;
        }
      }
    }
    if (character.isSevered(name)) return;
    const bone = findBone(character.body, name);
    if (!bone) return;
    const piece = buildSeveredPiece(character.body, bone);
    const wound = this.capMaterial(target.gore.woundColor);
    if (piece) {
      const cap = new Mesh(this.capGeometry, wound);
      // A flattened cap across the cut (the bone's own axis runs along the limb).
      setCapScale(cap, 1 / Math.max(1e-3, piece.scale.x));
      piece.add(cap);
      this.blowDirection(target, attacker, dir);
      const r = this.random;
      this.addPiece(
        piece,
        new Vector3(dir.x * 2.2 + (r() - 0.5), 2.4 + r(), dir.z * 2.2 + (r() - 0.5)),
        new Vector3((r() - 0.5) * 14, (r() - 0.5) * 10, (r() - 0.5) * 14),
      );
    }
    character.sever(name, scratch);
    // The stump: a cap on the parent bone where the part joined it.
    const parent = bone.parent as Bone | null;
    if (parent) {
      const cap = new Mesh(this.capGeometry, wound);
      cap.position.copy(bone.position);
      cap.quaternion.setFromUnitVectors(UP, scratch.copy(bone.position).normalize());
      setCapScale(cap, 1 / Math.max(1e-3, parentWorldScale(parent)));
      parent.add(cap);
      const list = this.caps.get(id) ?? [];
      list.push(cap);
      this.caps.set(id, list);
      this.spurts.push({ id, bone: parent, color: this.color(target.gore.bloodColor), t: 0 });
    }
  }

  private addPiece(group: Group, v: Vector3, spin: Vector3): void {
    if (this.pieces.length >= MAX_PIECES) this.removePiece(0);
    this.root.add(group);
    this.pieces.push({ group, v, spin, age: 0, resting: false });
  }

  private removePiece(i: number): void {
    const [p] = this.pieces.splice(i, 1);
    p?.group.removeFromParent();
  }

  /** Advance every effect; call once a frame, after the fighters are drawn. */
  update(dt: number, camera: Camera): void {
    this.blood.update(dt, camera);
    this.mist.update(dt, camera);
    this.sparks.update(dt, camera);
    this.decals.update(dt);
    this.updatePieces(dt);
    this.updateSpurts(dt);
    this.updateBodies(dt);
    if (this.shakeT < SHAKE_SECONDS) this.shakeT += dt;
    if (this.overlay) {
      let o = 0;
      if (this.overlayT >= 0) {
        this.overlayT += dt;
        const t = this.overlayT;
        o = t < 0.25 ? t / 0.25 : t < 0.25 + CUT_AWAY_HOLD ? 1 : Math.max(0.55, 1 - (t - 1.65));
      }
      const s = o.toFixed(3);
      if (this.overlay.style.opacity !== s) this.overlay.style.opacity = s;
    }
  }

  private updatePieces(dt: number): void {
    for (let i = this.pieces.length - 1; i >= 0; i--) {
      const p = this.pieces[i]!;
      p.age += dt;
      if (p.age > PIECE_LIFE) {
        this.removePiece(i);
        continue;
      }
      if (p.resting) continue;
      const g = p.group;
      p.v.y -= 9.8 * dt;
      g.position.addScaledVector(p.v, dt);
      g.rotation.x += p.spin.x * dt;
      g.rotation.y += p.spin.y * dt;
      g.rotation.z += p.spin.z * dt;
      const ground = this.options.groundAt(g.position.x, g.position.z);
      if (Number.isFinite(ground) && g.position.y < ground + 0.06 && p.v.y < 0) {
        g.position.y = ground + 0.06;
        if (Math.abs(p.v.y) < 1.2) {
          p.resting = true;
        } else {
          p.v.y = -p.v.y * 0.3;
          p.v.x *= 0.45;
          p.v.z *= 0.45;
          p.spin.multiplyScalar(0.4);
          this.decals.add(g.position.x, g.position.z, 0.12, this.groundBlood, p.age * 7, 0.08);
        }
      }
    }
  }

  private updateSpurts(dt: number): void {
    for (let i = this.spurts.length - 1; i >= 0; i--) {
      const s = this.spurts[i]!;
      s.t += dt;
      if (s.t > SPURT_SECONDS) {
        this.spurts.splice(i, 1);
        continue;
      }
      // Pulses, weakening: the heart giving out.
      const pulse = Math.max(0, Math.sin(s.t * 13)) * (1 - s.t / SPURT_SECONDS);
      if (pulse < 0.3) continue;
      s.bone.getWorldPosition(scratch);
      dir.set(this.random() - 0.5, 1.4, this.random() - 0.5).normalize();
      this.burst(this.blood, scratch, dir, 2, s.color, 2.6 * pulse, 0.016);
    }
  }

  private updateBodies(dt: number): void {
    for (const [id, body] of this.bodies) {
      const fighter = this.options.fighter(id);
      if (!fighter?.character) {
        this.bodies.delete(id);
        continue;
      }
      body.t += dt;
      if (body.t > 0.5 && !fighter.defeated) {
        this.revive(id);
        continue;
      }
      const fade = body.treatment === 'FADE' || body.treatment === 'CUT_AWAY';
      if (!fade) continue;
      const k = Math.min(1, Math.max(0, (body.t - FADE_DELAY) / FADE_SECONDS));
      fighter.character.setOpacity(1 - (1 - FADE_FLOOR) * k * k * (3 - 2 * k));
    }
  }

  /**
   * The fighter is up again (its combat action left `DEFEATED`: a revive or respawn): undo its
   * body treatment and any severing.
   */
  revive(id: EntityId): void {
    const fighter = this.options.fighter(id);
    this.bodies.delete(id);
    if (id === this.options.localId()) this.overlayT = -1;
    for (const cap of this.caps.get(id) ?? []) cap.removeFromParent();
    this.caps.delete(id);
    fighter?.character?.unsever();
    fighter?.character?.setOpacity(1);
  }

  /** Whether the presenter is showing a body treatment for `id`. */
  treating(id: EntityId): BodyTreatment {
    return this.bodies.get(id)?.treatment ?? 'NONE';
  }

  /** Forget an entity whose view went away. */
  forget(id: EntityId): void {
    this.bodies.delete(id);
    this.bled.delete(id);
    this.caps.delete(id);
    for (let i = this.spurts.length - 1; i >= 0; i--) {
      if (this.spurts[i]!.id === id) this.spurts.splice(i, 1);
    }
  }

  /** Add this frame's camera shake to the camera (after it has been placed). */
  applyShake(camera: Camera): void {
    if (this.shakeT >= SHAKE_SECONDS) return;
    shakeOffset(this.shakeT, this.shakeStrength, this.shake);
    camera.rotateY(this.shake.yaw);
    camera.rotateX(this.shake.pitch);
    camera.rotateZ(this.shake.roll);
  }

  /**
   * One of everything this can draw, for the shader warm-up: the pools showing a particle and a
   * decal, a wound cap, and severed pieces cut from `bodies` (characters the caller made for the
   * warm-up). Call `done` afterwards.
   */
  warmUpExtras(
    bodies: readonly CharacterView[],
    rig: CharacterRig | null,
  ): {
    objects: Object3D[];
    done(): void;
  } {
    const objects: Object3D[] = [];
    const p = new Vector3(0, -1000, 0);
    this.blood.spawn({ ...SPAWN_AT(p), color: this.lastBlood });
    this.mist.spawn({ ...SPAWN_AT(p), color: this.lastBlood });
    this.mist.mesh.count = 1;
    this.sparks.spawn({ ...SPAWN_AT(p), color: this.sparkColor });
    this.blood.mesh.count = 1;
    this.sparks.mesh.count = 1;
    objects.push(new Mesh(this.capGeometry, this.capMaterial('#4a0a0c')));
    for (const body of bodies) {
      for (const names of Object.values(rig?.severBones ?? {})) {
        const bone = findBone(body.body, names[0]!);
        const piece = bone ? buildSeveredPiece(body.body, bone) : null;
        if (piece) objects.push(piece);
      }
    }
    return {
      objects,
      done: () => {
        this.blood.clear();
        this.mist.clear();
        this.sparks.clear();
      },
    };
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const p of this.pieces) p.group.removeFromParent();
    this.pieces.length = 0;
    for (const caps of this.caps.values()) for (const c of caps) c.removeFromParent();
    this.caps.clear();
    this.blood.dispose();
    this.mist.dispose();
    this.sparks.dispose();
    this.decals.dispose();
    this.capGeometry.dispose();
    this.capNormal.dispose();
    for (const m of this.capMaterials.values()) m.dispose();
    for (const m of this.ownMaterials) m.dispose();
    this.overlay?.remove();
    this.overlay = null;
  }
}

function SPAWN_AT(p: Vector3) {
  return { x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 60, size: 0.02, stretch: 0 };
}

/** Wound caps: radius across the cut, and how deep they bulge (m). */
const CAP_RADIUS = 0.045;
const CAP_DEPTH = 0.02;
const UP = new Vector3(0, 1, 0);

function setCapScale(cap: Object3D, k: number): void {
  cap.scale.set(CAP_RADIUS * k, CAP_DEPTH * k, CAP_RADIUS * k);
}

function parentWorldScale(bone: Object3D): number {
  bone.updateWorldMatrix(true, false);
  return scratch.setFromMatrixScale(bone.matrixWorld).x;
}
