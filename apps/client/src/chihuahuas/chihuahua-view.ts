/**
 * One chihuahua on screen: the shared body in its type's look, playing what it is told to. It
 * shows state; it decides nothing (rules live in `packages/sim`).
 *
 * The body moves in two layers, so it can bark and turn its head without missing a step: the
 * legs and trunk, and everything from the neck up plus the tail. Each blends on its own
 * (`blend.ts`), then the ears and tail trail behind the result (`follow-through.ts`).
 */
import type { ChihuahuaLook } from '@fch/content';
import { AnimationClip, AnimationMixer, type Object3D } from 'three';
import type { DetailMaterial } from '../characters/surfaces';
import { BlendLayer, SETTLE } from './blend';
import {
  buildChihuahua,
  CHIHUAHUA_CLIPS,
  type BodyMesh,
  type ChihuahuaClip,
  type LoadedChihuahua,
} from './chihuahua-rig';
import { FollowThrough } from './follow-through';

/** What it keeps doing until told otherwise. */
export type ChihuahuaMood = 'CALM' | 'GROWL' | 'HAPPY' | 'DOWNED';
/** What it does once. */
export type ChihuahuaAct = 'BARK' | 'ATTACK' | 'HURT';
const ACT_CLIPS = { BARK: 'Bark', ATTACK: 'Attack', HURT: 'Hurt' } as const;
const ONE_SHOT: ReadonlySet<ChihuahuaClip> = new Set(['Bark', 'Attack', 'Hurt', 'Downed']);

/** The ground speed (m/s) each gait's feet match, from its stride (`clips.ts`). */
export const GAITS = [
  { clip: 'Walk', speed: 0.368, upTo: 0.6 },
  { clip: 'Trot', speed: 0.992, upTo: 1.7 },
  { clip: 'Run', speed: 2.84, upTo: 4.1 },
  { clip: 'Sprint', speed: 5.794, upTo: Infinity },
] as const satisfies readonly { clip: ChihuahuaClip; speed: number; upTo: number }[];
/** Below this it stands (m/s). */
export const STANDING = 0.08;
/** A speed must pass a gait's edge by this share to change gait, so it never dithers. */
const HYSTERESIS = 0.08;

/** Eye glow (× the eye colour): a live ember by day, over the bloom threshold in the dark. */
export const EYE_GLOW = { day: 0.8, night: 3.2 };

/**
 * How much of it is worth drawing, by distance over size (metres at size 1; agent's choice).
 * NEAR is everything. MID has fewer triangles and no springs. FAR also drops what is under a
 * pixel (collar, nose, claws) and its shadow, and moves every other frame.
 */
export type ChihuahuaDetail = 'NEAR' | 'MID' | 'FAR';
export const DETAIL_DISTANCE = { MID: 6, FAR: 16 };
/** It must come this much closer (as a share) to get its detail back, so it never flickers. */
const DETAIL_HYSTERESIS = 0.12;
export function detailFor(distance: number, now: ChihuahuaDetail): ChihuahuaDetail {
  const past = (edge: number, held: boolean) =>
    distance > edge * (held ? 1 - DETAIL_HYSTERESIS : 1);
  if (past(DETAIL_DISTANCE.FAR, now === 'FAR')) return 'FAR';
  return past(DETAIL_DISTANCE.MID, now !== 'NEAR') ? 'MID' : 'NEAR';
}

/** Which clip shows a speed, and how fast to play it so the feet stay on the ground. */
export function gaitFor(speed: number, now?: ChihuahuaClip): { clip: ChihuahuaClip; rate: number } {
  if (speed < STANDING) return { clip: 'Idle', rate: 1 };
  let i = GAITS.findIndex((g) => speed <= g.upTo);
  const held = GAITS.findIndex((g) => g.clip === now);
  if (held >= 0 && Math.abs(held - i) === 1) {
    const edge = GAITS[Math.min(held, i)]!.upTo;
    if (Math.abs(speed / edge - 1) < HYSTERESIS) i = held;
  }
  const g = GAITS[i]!;
  return { clip: g.clip, rate: speed / g.speed };
}

/** Bones the upper layer drives: the neck and everything on it, and the tail. */
const UPPER = /^(Neck|Head|Jaw|Lid|Ear|Tail)/;
const layers = new WeakMap<AnimationClip, readonly [AnimationClip, AnimationClip]>();
function split(clip: AnimationClip): readonly [AnimationClip, AnimationClip] {
  let pair = layers.get(clip);
  if (!pair) {
    const part = (upper: boolean) =>
      new AnimationClip(
        `${clip.name}${upper ? 'Upper' : 'Lower'}`,
        clip.duration,
        clip.tracks.filter((t) => UPPER.test(t.name) === upper),
      );
    pair = [part(false), part(true)];
    layers.set(clip, pair);
  }
  return pair;
}

/** One clip's playhead, shared by both layers. */
interface Track {
  clip: ChihuahuaClip;
  duration: number;
  time: number;
}

export class ChihuahuaView {
  readonly root: Object3D;
  private readonly eyes: DetailMaterial;
  private readonly mixer: AnimationMixer;
  private readonly lower = new BlendLayer();
  private readonly upper = new BlendLayer();
  private readonly tracks: Track[] = [];
  /** Each one-shot twice: a second bark blends from the first instead of rewinding it. */
  private readonly spare = new Map<ChihuahuaClip, readonly [number, number]>();
  private readonly loose: FollowThrough;
  private readonly meshes: readonly BodyMesh[];
  private readonly size: number;
  private detail: ChihuahuaDetail = 'NEAR';
  /** Time owed by a frame that was skipped. */
  private owed = 0;
  private base: ChihuahuaClip = 'Idle';
  private act: { track: number; kind: ChihuahuaAct; rate: number } | null = null;
  private mood: ChihuahuaMood = 'CALM';
  private speed = 0;
  /** Where every gait is in its stride (0..1): shared, so a change of gait keeps the step. */
  private stride = 0;
  private darkness = 1;
  /** 1 with its eyes lit, 0 knocked out. */
  private life = 1;

  constructor(loaded: LoadedChihuahua, look: ChihuahuaLook, size = 1) {
    const { root, eyes, meshes } = buildChihuahua(loaded, look);
    this.root = root;
    this.eyes = eyes;
    this.meshes = meshes;
    this.size = size;
    root.scale.setScalar(size);
    this.mixer = new AnimationMixer(root);
    for (const clip of CHIHUAHUA_CLIPS) {
      const ids = (ONE_SHOT.has(clip) ? [0, 1] : [0]).map((copy) => {
        let [low, up] = split(loaded.clips[clip]);
        // The mixer keeps one action per clip object.
        if (copy === 1) [low, up] = [low.clone(), up.clone()];
        this.lower.add(this.mixer, low);
        this.upper.add(this.mixer, up);
        return this.tracks.push({ clip, duration: loaded.clips[clip].duration, time: 0 }) - 1;
      });
      this.spare.set(clip, [ids[0]!, ids[1] ?? ids[0]!]);
    }
    this.loose = new FollowThrough(root);
  }

  /** Ground speed, metres per second. A bigger body covers more ground with each stride. */
  setSpeed(speed: number): void {
    this.speed = speed / this.size;
  }
  setMood(mood: ChihuahuaMood): void {
    this.mood = mood;
  }
  /** How dark it is around it (0 day, 1 night): its eyes burn brighter in the dark. */
  setDarkness(darkness: number): void {
    this.darkness = darkness;
  }
  /** How far the camera is, metres. `lean` (the LOW preset) never draws the full mesh. */
  setDistance(distance: number, lean = false): void {
    const detail = detailFor(distance / this.size, this.detail);
    this.detail = detail;
    const light = lean || detail !== 'NEAR';
    for (const m of this.meshes) {
      const geometry = light ? m.far : m.near;
      if (m.mesh.geometry !== geometry) m.mesh.geometry = geometry;
      m.mesh.visible = !(m.small && detail === 'FAR');
      m.mesh.castShadow = m.castsShadow && detail !== 'FAR';
    }
  }
  /** Do something once; `rate` plays it faster (a quick biter's bite). */
  play(kind: ChihuahuaAct, rate = 1): void {
    if (this.mood === 'DOWNED') return;
    this.act = { track: this.start(ACT_CLIPS[kind]), kind, rate };
  }

  /** Rewind whichever copy of a one-shot is less visible, and return it. */
  private start(clip: ChihuahuaClip): number {
    const [a, b] = this.spare.get(clip)!;
    const seen = (id: number) => Math.max(this.upper.weight(id), this.lower.weight(id));
    const id = seen(a) <= seen(b) ? a : b;
    this.tracks[id]!.time = 0;
    return id;
  }

  update(elapsed: number): void {
    this.owed += elapsed;
    this.skipped = this.detail === 'FAR' && !this.skipped;
    if (this.skipped) return;
    const dt = this.owed;
    this.owed = 0;
    this.advance(dt);
    this.loose.release();
    this.lower.update(dt);
    this.upper.update(dt);
    this.tracks.forEach((t, i) => {
      const time = Math.min(t.time, t.duration - 1e-4);
      this.lower.setTime(i, time);
      this.upper.setTime(i, time);
    });
    this.mixer.update(0);
    this.loose.apply(dt, this.detail === 'NEAR');
    const alive = this.mood === 'DOWNED' ? 0 : 1;
    this.life += (alive - this.life) * (1 - Math.exp(-5 * dt));
    this.eyes.emissiveIntensity =
      (EYE_GLOW.day + (EYE_GLOW.night - EYE_GLOW.day) * this.darkness) * this.life;
  }

  private advance(dt: number): void {
    const { clip, rate } = this.wanted();
    if (clip !== this.base) {
      this.base = clip;
      if (clip === 'Downed') {
        this.act = null;
        this.downed = this.start(clip);
      }
    }
    const gait = GAITS.find((g) => g.clip === clip);
    if (gait) {
      const duration = this.tracks[this.spare.get(clip)![0]]!.duration;
      this.stride = (this.stride + (dt * rate) / duration) % 1;
    }
    for (const t of this.tracks) {
      if (GAITS.some((g) => g.clip === t.clip)) t.time = this.stride * t.duration;
      else if (!ONE_SHOT.has(t.clip)) t.time = (t.time + dt) % t.duration;
      else t.time += dt * (this.act && this.tracks[this.act.track] === t ? this.act.rate : 1);
    }
    // Hand back a little before the last frame: the clip's own settling hides the change.
    if (this.act) {
      const t = this.tracks[this.act.track]!;
      if (t.time > t.duration - 0.08) this.act = null;
    }
    const base = clip === 'Downed' ? this.downed : this.spare.get(clip)![0];
    const moving = gait !== undefined;
    if (this.act) {
      this.upper.choose(this.act.track, SETTLE.act);
      // On the move only the head acts: the legs keep the step.
      this.lower.choose(moving ? base : this.act.track, moving ? SETTLE.move : SETTLE.act);
    } else {
      const settle = moving ? SETTLE.move : SETTLE.back;
      this.upper.choose(base, settle);
      this.lower.choose(base, settle);
    }
  }
  private downed = 0;
  private skipped = false;

  private wanted(): { clip: ChihuahuaClip; rate: number } {
    if (this.mood === 'DOWNED') return { clip: 'Downed', rate: 1 };
    const gait = gaitFor(this.speed, this.base);
    if (gait.clip === 'Idle' && this.mood === 'GROWL') return { clip: 'Growl', rate: 1 };
    if (gait.clip === 'Idle' && this.mood === 'HAPPY') return { clip: 'Happy', rate: 1 };
    return gait;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.eyes.dispose();
    this.root.removeFromParent();
  }
}
