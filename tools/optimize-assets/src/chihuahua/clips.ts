/**
 * The chihuahua's clips, written as poses over time and baked to keys. Feet are placed on the
 * ground and the legs solved to them, so nothing skates in place or sinks.
 */
import type { Vec3 } from './field';
import { euler, FEET, type Foot, type Pose } from './rig';

export interface Clip {
  name: string;
  seconds: number;
  loop: boolean;
  /** Ground speed the feet match at normal playback (m/s), for gaits. */
  speed?: number;
  /** The pose at `t` seconds. */
  at(t: number): Pose;
}
const TAU = Math.PI * 2;
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};
/** A rise from `a` to `b` and a fall from `c` to `d`. */
const bump = (t: number, a: number, b: number, c = b, d = c + (b - a)) =>
  ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)));
/** Eased keys: [time, value]. */
const keys = (t: number, ks: readonly (readonly [number, number])[]) => {
  if (t <= ks[0]![0]) return ks[0]![1];
  for (let i = 1; i < ks.length; i++) {
    const [[t0, v0], [t1, v1]] = [ks[i - 1]!, ks[i]!];
    if (t <= t1) return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0));
  }
  return ks.at(-1)![1];
};

/** Four feet standing, moved together by `f`. */
const feet = (f: (foot: Foot) => { at: Vec3; curl?: number }): Pose['feet'] =>
  Object.fromEntries(FEET.map((k) => [k, f(k)])) as Pose['feet'];

interface Gait {
  name: string;
  period: number;
  /** Fraction of the stride a foot is down. */
  duty: number;
  /** How far a foot travels while down. */
  reach: number;
  lift: number;
  phase: Record<Foot, number>;
  body(p: number): Pose;
}
function gait(g: Gait): Clip {
  return {
    name: g.name,
    seconds: g.period,
    loop: true,
    speed: g.reach / (g.duty * g.period),
    at(t) {
      const p = t / g.period;
      return {
        ...g.body(p),
        feet: feet((foot) => {
          const u = (((p + g.phase[foot]) % 1) + 1) % 1;
          const x = (foot[1] === 'L' ? -1 : 1) * 0.006;
          if (u < g.duty) {
            const s = u / g.duty;
            // The heel peels just before it leaves.
            return { at: [x, 0, g.reach * (0.5 - s)], curl: 0.55 * ease((s - 0.75) / 0.25) };
          }
          const s = (u - g.duty) / (1 - g.duty);
          return {
            at: [x, g.lift * Math.sin(Math.PI * s ** 0.85), g.reach * (ease(s) - 0.5)],
            curl: 0.55 * (1 - s) + 0.85 * Math.sin(Math.PI * s) * (1 - s * 0.55),
          };
        }),
      };
    },
  };
}
const wave = (p: number, phase = 0) => Math.sin(TAU * (p + phase));

/** Standing: chest out, head up, glaring; breathing, ear flicks, a glance each way, a blink. */
const idle: Clip = {
  name: 'Idle',
  seconds: 4,
  loop: true,
  at(t) {
    const breath = Math.sin((TAU * t) / 2);
    const look = keys(t, [
      [0, 0],
      [0.9, 0],
      [1.05, 0.5],
      [1.9, 0.5],
      [2.1, -0.38],
      [3, -0.38],
      [3.2, 0],
      [4, 0],
    ]);
    // The fine tremble every real one has.
    const shiver = Math.sin(TAU * 11 * t) * 0.006;
    return {
      hips: { at: [0.0015 * Math.sin((TAU * t) / 4), 0.0008 * breath, 0], roll: shiver * 0.6 },
      chest: { pitch: -0.03 - 0.018 * breath, roll: shiver },
      neck: { pitch: -0.03 + 0.012 * breath, yaw: look * 0.35 },
      head: { pitch: 0.1 - 0.01 * breath, yaw: look * 0.65, roll: look * 0.14 },
      lids: bump(t, 1.96, 2.02, 2.04, 2.12) + bump(t, 3.5, 3.56, 3.58, 3.66),
      ears: { back: -0.05 + 0.03 * breath, out: 0.05 },
      earL: 0.4 * bump(t, 0.4, 0.46, 0.47, 0.56) + 0.3 * bump(t, 2.6, 2.66, 2.67, 2.78),
      tail: { up: 0.06, yaw: 0.16 * Math.sin((TAU * t) / 1), curl: 0.05 },
    };
  },
};

const walk = gait({
  name: 'Walk',
  period: 0.46,
  duty: 0.62,
  reach: 0.105,
  lift: 0.022,
  phase: { HL: 0, FL: 0.75, HR: 0.5, FR: 0.25 },
  body: (p) => ({
    hips: {
      at: [0.003 * wave(p), -0.004 + 0.0022 * wave(2 * p, 0.1), 0],
      yaw: 0.05 * wave(p, 0.2),
      roll: 0.03 * wave(p),
    },
    spine: { yaw: -0.05 * wave(p, 0.2) },
    chest: { yaw: -0.04 * wave(p, 0.2), pitch: 0.015 * wave(2 * p) },
    neck: { pitch: 0.05 + 0.03 * wave(2 * p, 0.3) },
    head: { pitch: 0.04 - 0.03 * wave(2 * p, 0.25), yaw: 0.03 * wave(p) },
    ears: { back: 0.06 + 0.05 * wave(2 * p, 0.6), out: 0.05 },
    tail: { up: 0.02 + 0.03 * wave(2 * p), yaw: 0.2 * wave(p, 0.1), curl: 0.03 },
  }),
});
const trot = gait({
  name: 'Trot',
  period: 0.3,
  duty: 0.42,
  reach: 0.125,
  lift: 0.034,
  phase: { HL: 0, FR: 0, HR: 0.5, FL: 0.5 },
  body: (p) => ({
    hips: {
      at: [0, -0.004 + 0.007 * wave(2 * p, 0.02), 0],
      yaw: 0.04 * wave(p),
      roll: 0.03 * wave(p, 0.2),
    },
    spine: { yaw: -0.05 * wave(p) },
    chest: { pitch: 0.02 },
    neck: { pitch: 0.12 },
    head: { pitch: -0.02 - 0.035 * wave(2 * p, 0.2) },
    ears: { back: 0.2 + 0.12 * wave(2 * p, 0.55), out: 0.02 },
    tail: {
      up: -0.05 + 0.08 * wave(2 * p, 0.3),
      yaw: 0.12 * wave(p),
      curl: 0.06 * wave(2 * p, 0.5),
    },
  }),
});
/**
 * A gallop: gathered, then stretched flat out, ears pinned. `Sprint` is the same animal with its
 * feet on the ground for half as long, so they still match the ground at a player's full sprint.
 */
const gallop = (name: string, period: number, duty: number, reach: number, k: number) =>
  gait({
    name,
    period,
    duty,
    reach,
    lift: 0.05,
    phase: { HL: 0, HR: 0.93, FL: 0.5, FR: 0.43 },
    body: (p) => {
      const flex = wave(p, 0.42);
      return {
        hips: {
          at: [0, -0.02 - 0.006 * k + 0.01 * wave(2 * p, 0.05), 0.01 * flex],
          pitch: -0.2 * k * flex,
        },
        spine: { pitch: 0.18 * k * flex },
        chest: { pitch: 0.16 * k * flex + 0.05 },
        neck: { pitch: 0.42 + 0.1 * (k - 1) - 0.1 * flex },
        head: { pitch: -0.34 - 0.1 * (k - 1) - 0.05 * flex },
        jaw: 0.25 + 0.1 * wave(p),
        ears: { back: 0.55 + 0.35 * k + 0.1 * wave(p, 0.3) - 0.15, out: -0.05 },
        tail: { up: -0.5 - 0.1 * k + 0.2 * flex, curl: -0.1 + 0.12 * wave(p, 0.25) },
      };
    },
  });
const run = gallop('Run', 0.25, 0.2, 0.142, 1);
const sprint = gallop('Sprint', 0.21, 0.12, 0.146, 1.25);

/** One bark: the whole body fires it, front feet off the ground. */
const bark: Clip = {
  name: 'Bark',
  seconds: 0.55,
  loop: false,
  at(t) {
    const load = bump(t, 0, 0.09, 0.1, 0.16);
    const fire = bump(t, 0.1, 0.15, 0.2, 0.42);
    const hop = bump(t, 0.11, 0.17, 0.18, 0.28);
    return {
      hips: {
        at: [0, -0.012 * load - 0.004 * fire, -0.014 * load + 0.012 * fire],
        pitch: -0.12 * hop + 0.05 * load,
      },
      chest: { pitch: -0.03 + 0.08 * load - 0.14 * fire },
      neck: { pitch: 0.12 * load + 0.16 * fire },
      head: { pitch: 0.1 + 0.18 * load - 0.42 * fire },
      jaw: fire,
      lids: 0.18 * fire,
      ears: { back: 0.35 * load - 0.16 * fire, out: 0.05 },
      tail: { up: 0.06 - 0.2 * fire, curl: 0.05 + 0.14 * fire },
      feet: feet((f) => ({
        at: [0, f[0] === 'F' ? 0.02 * hop : 0, f[0] === 'F' ? 0.018 * fire : 0],
        curl: f[0] === 'F' ? 0.35 * hop : 0.25 * hop,
      })),
    };
  },
};
/**
 * The bite. A readable wind-up: it sinks back on its haunches, ears flat, for a fifth of a second;
 * then it is thrown forward off the hind feet, jaws wide, shuts them, shakes, and hops back.
 */
const attack: Clip = {
  name: 'Attack',
  seconds: 0.75,
  loop: false,
  at(t) {
    const load = bump(t, 0, 0.2, 0.22, 0.3);
    const leap = bump(t, 0.22, 0.33, 0.38, 0.64);
    const shake = bump(t, 0.33, 0.36, 0.42, 0.52) * Math.sin(TAU * 8 * (t - 0.33));
    const open = keys(t, [
      [0, 0],
      [0.18, 0.3],
      [0.29, 1],
      [0.33, 1],
      [0.37, 0.2],
      [0.42, 0.2],
      [0.62, 0],
    ]);
    // The hind feet leave the ground to travel, out and back.
    const out = ease((t - 0.23) / 0.09) * (1 - ease((t - 0.45) / 0.14));
    const hop = bump(t, 0.23, 0.275, 0.275, 0.32) + 0.8 * bump(t, 0.45, 0.52, 0.52, 0.59);
    return {
      hips: {
        at: [0, -0.044 * load + 0.024 * leap, -0.04 * load + 0.07 * leap + 0.05 * out],
        pitch: 0.1 * load - 0.3 * leap,
      },
      spine: { pitch: 0.08 * load + 0.05 * leap },
      chest: { pitch: 0.1 * load - 0.05 * leap },
      neck: { pitch: 0.24 * load + 0.5 * leap, yaw: 0.15 * shake },
      head: { pitch: 0.1 - 0.22 * load - 0.24 * leap, yaw: 0.3 * shake, roll: 0.25 * shake },
      jaw: open,
      ears: { back: 0.75 * load + 0.8 * leap },
      tail: { up: 0.06 + 0.12 * load - 0.35 * leap, curl: 0.05 },
      feet: feet((f) =>
        f[0] === 'F'
          ? { at: [0, 0.08 * leap, 0.125 * leap], curl: -0.3 * leap }
          : { at: [0, 0.02 * hop, 0.05 * out], curl: 0.5 * leap },
      ),
    };
  },
};
/** Front end low, ears flat, teeth bared, shaking with it. */
const growl: Clip = {
  name: 'Growl',
  seconds: 1.2,
  loop: true,
  at(t) {
    const shake = Math.sin(TAU * 15 * t);
    const sway = Math.sin((TAU * t) / 1.2);
    return {
      hips: { at: [0.002 * sway, -0.006, -0.012], pitch: 0.13, roll: 0.006 * shake },
      chest: { pitch: 0.06, roll: 0.008 * shake },
      neck: { pitch: 0.55, yaw: 0.03 * sway },
      head: { pitch: -0.46 + 0.015 * shake, yaw: 0.04 * sway, roll: 0.006 * shake },
      jaw: 0.3 + 0.05 * Math.sin(TAU * 5 * t),
      lids: 0.2,
      ears: { back: 0.85, out: 0.1 },
      tail: { up: 0.02, yaw: 0.05 * Math.sin(TAU * 5 * t), curl: -0.08 },
      feet: feet((f) => ({
        at: [f[1] === 'L' ? 0.007 : -0.007, 0, f[0] === 'F' ? 0.022 : -0.012],
      })),
    };
  },
};
const hurt: Clip = {
  name: 'Hurt',
  seconds: 0.45,
  loop: false,
  at(t) {
    const hit = bump(t, 0, 0.06, 0.12, 0.42);
    return {
      hips: {
        at: [0.01 * hit, -0.024 * hit, -0.02 * hit],
        pitch: -0.08 * hit,
        yaw: 0.12 * hit,
        roll: -0.12 * hit,
      },
      chest: { pitch: 0.14 * hit, yaw: 0.15 * hit },
      neck: { pitch: 0.3 * hit, yaw: 0.35 * hit },
      head: { pitch: 0.1 + 0.1 * hit, yaw: 0.25 * hit, roll: 0.35 * hit },
      jaw: 0.75 * bump(t, 0.02, 0.06, 0.12, 0.26),
      lids: hit,
      ears: { back: 1.05 * hit },
      tail: { up: 0.06 - 1 * hit, curl: -0.18 * hit },
    };
  },
};
/** Legs give, it goes over on its side, the head sinks and the eyes shut. Holds its last frame. */
const downed: Clip = {
  name: 'Downed',
  seconds: 1.3,
  loop: false,
  at(t) {
    const buckle = ease(t / 0.3);
    const fall = ease((t - 0.18) / 0.4) ** 1.4;
    const rest = ease((t - 0.55) / 0.6);
    const bounce = 0.006 * bump(t, 0.58, 0.64, 0.65, 0.74);
    return {
      root: {
        at: [0.135 * fall, 0.032 * fall + bounce + 0.02 * Math.sin(Math.PI * fall), 0],
        turn: euler(0, 0, 1.5 * fall),
      },
      hips: { at: [0, -0.045 * buckle * (1 - fall * 0.5), -0.006 * buckle], pitch: 0.05 * buckle },
      spine: { pitch: 0.1 * fall },
      chest: { pitch: 0.12 * fall },
      neck: { pitch: 0.35 * buckle + 0.2 * rest, roll: 0.1 * rest },
      head: { pitch: 0.1 + 0.15 * rest, roll: 0.12 * rest - 0.1 * buckle },
      jaw: 0.35 * bump(t, 0.1, 0.25, 0.4, 0.9) + 0.1 * rest,
      lids: Math.max(0.5 * buckle, rest),
      ears: { back: 0.7 * buckle, out: -0.25 * fall },
      tail: { up: 0.06 - 0.95 * fall, curl: -0.1 * fall },
      feet: feet((f) => ({
        at: [
          (f[1] === 'L' ? 0.002 : 0.01) * fall,
          (f[1] === 'L' ? 0.03 : 0.026) * fall,
          (f[0] === 'F' ? 0.05 : -0.012) * fall + (f[1] === 'L' ? 0.02 : -0.016) * fall,
        ],
        curl: 0.7 * fall,
      })),
    };
  },
};
/** Only for friends: the whole back half wags, with a hop. */
const happy: Clip = {
  name: 'Happy',
  seconds: 0.8,
  loop: true,
  at(t) {
    const wag = Math.sin((TAU * t) / 0.2);
    const hop = Math.max(0, Math.sin((TAU * t) / 0.4)) ** 1.5;
    return {
      hips: { at: [0.004 * wag, 0.008 * hop, 0], yaw: 0.13 * wag, roll: 0.05 * wag },
      spine: { yaw: -0.1 * wag },
      chest: { yaw: -0.05 * wag, pitch: -0.05 - 0.04 * hop },
      neck: { pitch: -0.12 },
      head: { pitch: -0.06, roll: 0.16 * Math.sin((TAU * t) / 0.8) },
      jaw: 0.4 + 0.08 * Math.sin((TAU * t) / 0.2),
      ears: { back: 0.45, out: 0.1 },
      tail: { up: 0.02, yaw: 0.55 * Math.sin((TAU * t) / 0.2 - 0.6), curl: 0.05 },
      feet: feet((f) => ({
        at: [0, f[0] === 'F' ? 0.014 * hop : 0, 0],
        curl: f[0] === 'F' ? 0.4 * hop : 0,
      })),
    };
  },
};
export const CLIPS: readonly Clip[] = [
  idle,
  walk,
  trot,
  run,
  sprint,
  attack,
  bark,
  growl,
  hurt,
  downed,
  happy,
];
