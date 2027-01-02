import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  SrcAlphaFactor,
  ZeroFactor,
  type ColorRepresentation,
} from 'three';
import { CONTACT_SHADOW_ORDER } from '../../engine/contact-shadows';

/**
 * The mark on the object the interact tag names (#296 round 3): a soft amber ring on the ground
 * round its base. It follows the slope (each vertex sits on the ground), and it is depth-tested
 * like the world, so the object hides the part of the ring behind it and it reads as lying round
 * the object, not as a hoop dropped in front of it. One unlit material, no new lighting variant.
 *
 * A rim on the object itself was tried too (its solid parts drawn again 7% larger, back faces
 * only): on thin parts (sticks, reeds, bones) the hull covers the whole part, so it repaints the
 * object amber instead of outlining it, and a true outline needs a screen-space pass or a new
 * shader variant, which LOW (38 of 40 programs) can't take. Comparison in the PR.
 *
 * #296 round 10 review: by day it vanished on pale sand and among ferns. The amber band now has a
 * dark edge each side (so it reads on sand and snow as well as on dark soil), and a faint copy is
 * drawn without the depth test, so ferns and grass over the ring can't hide it. Both use the same
 * unlit material type, so no new shader program.
 *
 * #397 review (12:47Z frames): round a large target (the camp fire) that copy, drawn over
 * everything, became a pale band laid across the fire and the people at it. Only a small target
 * hides in ferns, and only its ring needs the copy, so it is drawn for targets up to
 * `THROUGH_MAX_RADIUS` and not past it: by size, never by what the target is. Nor is it drawn
 * while the ring meets the player on screen (`ringMeetsPlayer`): drawn over everything, it would
 * be drawn over them.
 *
 * Its amber read as cream, and its dark edges as mid brown, day and night: the frame is tone
 * mapped (AgX, in the post stack) after an exposure of about 2 by day, which bleaches a bright
 * amber toward white. Its colours are now chosen for exposure 1 (deep amber, near-black edges, as
 * AgX draws them) and divided by the exposure in force each frame, so the ring comes out the same
 * amber at any time of day, through the same tone mapping as the rest of the frame.
 */
/**
 * A ring on the ground lies under whoever stands in it (#397 blind review: at the cooler the
 * gather ring was drawn over the player's legs). Drawn in the see-through pass, it came after the
 * characters, so its near half crossed their legs. `layUnderBodies` moves a ring's material to the
 * solid pass, still blended, and `ON_GROUND_ORDER` draws it after the ground and before the
 * characters (as the contact shadows are), so a body standing in it covers it. The gather ring and
 * the downed teammate's ring both use it, so they keep sharing one shader program.
 */
export const ON_GROUND_ORDER = CONTACT_SHADOW_ORDER;

export function layUnderBodies(material: MeshBasicMaterial): void {
  material.transparent = false;
  material.blending = CustomBlending;
  material.blendSrc = SrcAlphaFactor;
  material.blendDst = OneMinusSrcAlphaFactor;
  // Alpha untouched, as for the contact shadows: the scene target's alpha is its coverage.
  material.blendSrcAlpha = ZeroFactor;
  material.blendDstAlpha = OneFactor;
}

/**
 * An oval ring instead of a round one (#397 rule 2: round a downed teammate the ring surrounds
 * the drawn body): its long axis's unit direction on the ground, and the body's half reach along
 * and across it, m (the band lies `RING_OUT` outside, as round a radius).
 */
export interface TargetOval {
  dx: number;
  dz: number;
  along: number;
  across: number;
}

export interface TargetMarker {
  readonly mesh: Mesh;
  /**
   * Ring `target` (its drawn body's radius), or hide with null. Per frame. With no target the
   * ring fades out where it was (`MARKER_FADE_MS`). `overPlayer`: the ring's drawn box meets the
   * player's (`ringMeetsPlayer`), so the copy drawn through everything is left out (#397).
   * `quiet`: in a fight, a fainter ring and no copy drawn through (#397 blind review, rule 1).
   */
  update(
    target: { x: number; z: number; radius: number; oval?: TargetOval | undefined } | null,
    now?: number,
    overPlayer?: boolean,
    quiet?: boolean,
  ): void;
  /**
   * Where the frame is drawn from (#397 follow-up 5: the camp fire's ring far off broke into
   * dashes): the eye, and the focal length in CSS px. With it, each part of the band facing the
   * eye edge-on is widened (`bandWidening`) so it stays `MIN_BAND_PX` tall on screen. Per frame,
   * before `update`; null (the default) draws the band at its own width.
   */
  setView?(eye: { x: number; y: number; z: number } | null, focalPx?: number): void;
  dispose(): void;
}

/** The least the amber band shows across on screen, CSS px (#397 follow-up 5). */
export const MIN_BAND_PX = 2;
/** The most the band is widened on the ground, as a share of its own width. */
export const MAX_WIDEN = 4;

/**
 * How many times its own width the band is drawn at one point of the ring (#397 follow-up 5), so
 * it shows at least `MIN_BAND_PX` across on screen. `at` is the point on the ground, `radial` the
 * unit direction the band runs across there (out from the target), `eye` the camera, `focalPx`
 * the focal length in CSS px, `band` the band's own width (m).
 *
 * The band's width laid along the line of sight shows only width × height ÷ distance² (the near
 * and far sides of a ring seen from low down); laid across it, width ÷ distance (its left and
 * right sides). So only the parts seen edge-on are widened, and the ring looks evenly drawn.
 * Between 1 and `MAX_WIDEN`.
 */
export function bandWidening(
  at: { x: number; y: number; z: number },
  radial: { x: number; z: number },
  eye: { x: number; y: number; z: number },
  focalPx: number,
  band: number,
): number {
  const dx = eye.x - at.x;
  const dz = eye.z - at.z;
  const d = Math.hypot(dx, dz);
  const h = Math.max(0.05, eye.y - at.y);
  if (d < 1e-3 || focalPx <= 0 || band <= 0) return 1;
  const vx = dx / d;
  const vz = dz / d;
  const along = Math.abs(radial.x * vx + radial.z * vz);
  const across = Math.abs(radial.x * vz - radial.z * vx);
  const shown =
    band * focalPx * Math.hypot((along * h) / (d * d + h * h), across / Math.hypot(d, h));
  return Math.min(MAX_WIDEN, Math.max(1, MIN_BAND_PX / shown));
}

/**
 * Whether the ring's drawn box (its centre and half sizes on screen, px) meets the player's drawn
 * box, with `pad` px round it (#397 review: the copy drawn without the depth test was drawn over
 * the player standing at the ring). Then only the depth-tested ring is drawn, which the player's
 * body hides as it should. Presentation only.
 */
export function ringMeetsPlayer(
  ring: { x: number; y: number; rx: number; ry: number } | null,
  player: { left: number; top: number; right: number; bottom: number } | null,
  pad = 4,
): boolean {
  if (!ring || !player) return false;
  return (
    ring.x + ring.rx > player.left - pad &&
    ring.x - ring.rx < player.right + pad &&
    ring.y + ring.ry > player.top - pad &&
    ring.y - ring.ry < player.bottom + pad
  );
}

/**
 * Whether the ring meets any of the bodies drawn on screen: the player's box and everyone else
 * standing (#397 follow-up, point 6: at the cooler, seen from behind someone standing at it, the
 * copy drawn through everything crossed their legs and back; only the player was checked). While
 * it does, only the depth-tested ring is drawn, which each body hides where it stands in front.
 */
export function ringMeetsBodies(
  ring: { x: number; y: number; rx: number; ry: number } | null,
  bodies: readonly ({ left: number; top: number; right: number; bottom: number } | null)[],
  pad = 4,
): boolean {
  return bodies.some((b) => ringMeetsPlayer(ring, b, pad));
}

/** Segments round the ring. */
const SEGMENTS = 40;
/** The ring's band: this far out from the body's edge to its middle, and half its width, m. */
const OUT = 0.12;
/** The ring's middle line lies this far outside the target's radius, m (for the tag's tail). */
export const RING_OUT = OUT;
const HALF_WIDTH = 0.06;
/** The dark edge each side of the band, m, then a soft fade as wide. */
const EDGE_WIDTH = 0.035;
/**
 * The ring's outer line as seen, outside the target's radius, m: the band's middle, half the band,
 * and its dark edge. #397 blind review of 6b8eaa8b, point 6: a label's tip ends 6-10 px outside
 * this line (placed by the band's middle, the tip ran into the amber).
 */
export const RING_OUTER = OUT + HALF_WIDTH + EDGE_WIDTH;
/**
 * Across the band, inner to outer: offset from its middle line (m) and colour (amber or dark
 * edge) with its alpha. Each pair of neighbouring loops is a strip.
 */
/** Linear, for exposure 1: AgX draws them as about rgb(218 146 93) and rgb(22 15 8). */
const AMBER: readonly [number, number, number] = [1.145, 0.2228, 0.005];
const DARK: readonly [number, number, number] = [0.012, 0.009, 0.006];
const LOOPS: readonly { at: number; rgb: readonly [number, number, number]; a: number }[] = [
  { at: -HALF_WIDTH - 2 * EDGE_WIDTH, rgb: DARK, a: 0 },
  { at: -HALF_WIDTH - EDGE_WIDTH, rgb: DARK, a: 0.75 },
  { at: -HALF_WIDTH, rgb: AMBER, a: 1 },
  { at: HALF_WIDTH, rgb: AMBER, a: 1 },
  { at: HALF_WIDTH + EDGE_WIDTH, rgb: DARK, a: 0.75 },
  { at: HALF_WIDTH + 2 * EDGE_WIDTH, rgb: DARK, a: 0 },
];
const K = LOOPS.length;
/** The band's innermost loop: widening grows it outward from here. */
const INNER = LOOPS[0]!.at;
/** Lift off the ground against z-fighting, m. */
const LIFT = 0.03;
/** Moves smaller than this (m) keep the ring where it is. */
const STILL = 0.01;
/** The ring's opacity while shown. */
const OPACITY = 0.95;
/** The copy drawn over whatever stands on the ring (ferns, grass), as a share of `OPACITY`. */
export const THROUGH_SHARE = 0.4;
/** A quiet ring's opacity, as a share of the ring's (a fight, #397 blind review). */
export const QUIET_SHARE = 0.45;
/**
 * The largest target (its drawn body's radius, m) whose ring gets the copy over ferns and grass.
 * Sticks, reeds, stones and crates are under it; the camp fire and the stash are over.
 */
export const THROUGH_MAX_RADIUS = 0.5;
/**
 * When its object stops being the target, the ring fades out over this long, ms, together with
 * the tag and the name on Use (#296 round 6 review: they vanished in one frame).
 */
export const MARKER_FADE_MS = 120;

/**
 * A ring that appears fades in over this long, ms (the supervisor's blind review of #326: from
 * one picture to the next it popped in at full strength under the player's feet).
 */
export const MARKER_FADE_IN_MS = 180;

/**
 * The copy drawn through what stands on the ring covers only the arc facing the camera, this many
 * degrees each side of it (#397 blind review of 2ec8df25, must 7: drawn all round, its far half
 * crossed the reed stems that stand in front of it, and the side of the cooler beside it). The
 * near arc is where grass and ferns in front hide the ring; the far half lies behind the thing
 * itself, which should hide it.
 */
export const THROUGH_ARC_DEG = 70;

/**
 * The segments of a ring of `segments` (segment i centred at angle 2πi/segments, x = cos, z = sin)
 * that face a camera seen from the ring's centre at `toCamera` radians (atan2 of z, x): the first
 * one and how many, running on (they may wrap past the last).
 */
export function nearArc(toCamera: number, segments: number): { first: number; count: number } {
  const span = (THROUGH_ARC_DEG * Math.PI) / 180;
  const per = (Math.PI * 2) / segments;
  const from = (((toCamera - span) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return { first: Math.round(from / per) % segments, count: Math.round((2 * span) / per) };
}

const sameOval = (a: TargetOval | undefined, b: TargetOval | undefined): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    Math.abs(a.along - b.along) < STILL &&
    Math.abs(a.across - b.across) < STILL &&
    Math.abs(a.dx - b.dx) < STILL &&
    Math.abs(a.dz - b.dz) < STILL);

export function createTargetMarker(
  groundAt: (x: number, z: number) => number,
  color: ColorRepresentation = 0xffffff,
  /** The exposure the frame is tone mapped with now (the renderer's), read each frame. */
  exposure: () => number = () => 1,
): TargetMarker {
  // `K` loops across the band (`LOOPS`), each `SEGMENTS` round, coloured per vertex.
  const count = SEGMENTS * K;
  const position = new BufferAttribute(new Float32Array(count * 3), 3);
  const colors = new Float32Array(count * 4);
  const index: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    for (let k = 0; k < K; k++) {
      const v = i * K + k;
      const loop = LOOPS[k]!;
      colors[v * 4] = loop.rgb[0];
      colors[v * 4 + 1] = loop.rgb[1];
      colors[v * 4 + 2] = loop.rgb[2];
      colors[v * 4 + 3] = loop.a;
    }
    const j = (i + 1) % SEGMENTS;
    for (let k = 0; k < K - 1; k++) {
      const a = i * K + k;
      const b = j * K + k;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('color', new BufferAttribute(colors, 4));
  geometry.setIndex(index);
  const material = new MeshBasicMaterial({
    color,
    vertexColors: true,
    transparent: true,
    opacity: OPACITY,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    fog: false,
  });
  const base = material.color.clone();
  // The faint copy over ferns and grass: the same geometry, no depth test, drawn after the world.
  const through = material.clone();
  through.depthTest = false;
  through.opacity = OPACITY * THROUGH_SHARE;
  layUnderBodies(material);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'interact-target-marker';
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = ON_GROUND_ORDER;
  // Its own index, every segment twice over, so any arc (even one past the last segment) is one
  // draw range: the arc facing the camera, chosen as it is drawn (`nearArc`).
  const perSegment = 6 * (K - 1);
  const twice: number[] = [];
  for (let n = 0; n < 2; n++) twice.push(...index);
  const throughGeometry = new BufferGeometry();
  throughGeometry.setAttribute('position', position);
  throughGeometry.setAttribute('color', geometry.getAttribute('color'));
  throughGeometry.setIndex(twice);
  const over = new Mesh(throughGeometry, through);
  over.name = 'interact-target-marker-through';
  over.frustumCulled = false;
  over.renderOrder = 2;
  mesh.add(over);
  over.onBeforeRender = (_renderer, _scene, camera) => {
    if (!last) return;
    const cx = camera.matrixWorld.elements[12]! - last.x;
    const cz = camera.matrixWorld.elements[14]! - last.z;
    // On an oval, the angle round it in its own frame (segment i lies at angle 2πi/n there).
    const o = last.oval;
    const toCamera = o
      ? Math.atan2((cx * -o.dz + cz * o.dx) / o.across, (cx * o.dx + cz * o.dz) / o.along)
      : Math.atan2(cz, cx);
    const arc = nearArc(toCamera, SEGMENTS);
    throughGeometry.setDrawRange(arc.first * perSegment, arc.count * perSegment);
  };
  // Divided by the exposure, so the tone mapping gets the colours as chosen (see above).
  const unexpose = () => {
    const k = 1 / Math.max(0.05, exposure());
    material.color.copy(base).multiplyScalar(k);
    through.color.copy(base).multiplyScalar(k);
  };
  const setOpacity = (o: number) => {
    material.opacity = o;
    through.opacity = o * THROUGH_SHARE;
  };
  let last: { x: number; z: number; radius: number; oval?: TargetOval | undefined } | null = null;
  // Where the frame is drawn from (`setView`), and the key of the view the band was last laid for.
  let eye: { x: number; y: number; z: number } | null = null;
  let focal = 0;
  let laidFor = '';
  // A view key: the band is laid again when the eye's distance moves 4 %, its bearing 0.04 rad,
  // or its height 10 cm, not every frame.
  const viewKey = (x: number, z: number): string => {
    if (!eye || focal <= 0) return '';
    const d = Math.hypot(eye.x - x, eye.z - z);
    return [
      Math.round(Math.log(Math.max(0.5, d)) / 0.04),
      Math.round(Math.atan2(eye.z - z, eye.x - x) / 0.04),
      Math.round(eye.y / 0.1),
      Math.round(focal / 4),
    ].join(',');
  };
  let fadeFrom: number | null = null;
  // How far in the ring has faded (0 to 1), and when that was last moved.
  let shown = 0;
  let shownAt = 0;

  return {
    mesh,
    setView(next, focalPx = 0) {
      eye = next ? { x: next.x, y: next.y, z: next.z } : null;
      focal = next ? focalPx : 0;
    },
    update(target, now = performance.now(), overPlayer = false, quiet = false) {
      if (!target) {
        if (!last || !mesh.visible) return;
        fadeFrom ??= now;
        const left = 1 - (now - fadeFrom) / MARKER_FADE_MS;
        if (left <= 0) {
          mesh.visible = false;
          last = null;
          fadeFrom = null;
          setOpacity(OPACITY);
        } else {
          setOpacity(OPACITY * left);
        }
        return;
      }
      fadeFrom = null;
      if (!mesh.visible) {
        shown = 0;
        shownAt = now;
      }
      shown = Math.min(1, shown + Math.max(0, now - shownAt) / MARKER_FADE_IN_MS);
      shownAt = now;
      setOpacity((quiet ? OPACITY * QUIET_SHARE : OPACITY) * shown);
      unexpose();
      mesh.visible = true;
      over.visible = target.radius <= THROUGH_MAX_RADIUS && !overPlayer && !quiet;
      const key = viewKey(target.x, target.z);
      if (
        last &&
        key === laidFor &&
        Math.abs(last.x - target.x) < STILL &&
        Math.abs(last.z - target.z) < STILL &&
        Math.abs(last.radius - target.radius) < STILL &&
        sameOval(last.oval, target.oval)
      )
        return;
      last = { x: target.x, z: target.z, radius: target.radius, oval: target.oval };
      laidFor = key;
      const mid = target.radius + OUT;
      const o = target.oval;
      const arr = position.array as Float32Array;
      for (let i = 0; i < SEGMENTS; i++) {
        const a = (i / SEGMENTS) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        // Widened where the eye sees the band edge-on, outward only: its inner edge stays put,
        // so it never grows into the thing it rings (#397 follow-up 5).
        let widen = 1;
        if (eye && focal > 0) {
          const rx = o ? o.dx * c - o.dz * s : c;
          const rz = o ? o.dz * c + o.dx * s : s;
          const px = o
            ? target.x + o.dx * c * (o.along + OUT) - o.dz * s * (o.across + OUT)
            : target.x + c * mid;
          const pz = o
            ? target.z + o.dz * c * (o.along + OUT) + o.dx * s * (o.across + OUT)
            : target.z + s * mid;
          const py = groundAt(px, pz);
          widen = bandWidening(
            { x: px, y: Number.isFinite(py) ? py : 0, z: pz },
            { x: rx, z: rz },
            eye,
            focal,
            2 * HALF_WIDTH,
          );
        }
        for (let k = 0; k < K; k++) {
          const at = INNER + (LOOPS[k]!.at - INNER) * widen;
          let x: number;
          let z: number;
          if (o) {
            const u = c * (o.along + OUT + at);
            const w = s * (o.across + OUT + at);
            x = target.x + o.dx * u - o.dz * w;
            z = target.z + o.dz * u + o.dx * w;
          } else {
            x = target.x + c * (mid + at);
            z = target.z + s * (mid + at);
          }
          const y = groundAt(x, z);
          const v = (i * K + k) * 3;
          arr[v] = x;
          arr[v + 1] = (Number.isFinite(y) ? y : 0) + LIFT;
          arr[v + 2] = z;
        }
      }
      position.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      throughGeometry.dispose();
      material.dispose();
      through.dispose();
    },
  };
}
