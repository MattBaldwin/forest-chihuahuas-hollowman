import { PresenceType, StopMotionType } from '@fch/content';
import { Box3, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { HeightFog } from '../src/engine/look/height-fog';
import {
  createHollowman,
  DEEP_EYES_FAR,
  DEEP_EYES_NEAR,
  HOLLOWMAN_BUILD,
  HollowmanPuppet,
} from '../src/lookdev/hollowman';
import {
  CLIP_FRAMES,
  CLIP_SHOTS,
  CLIP_STILLS,
  aimAt,
  shotAt,
  simulateClip,
} from '../src/lookdev/hollowman-clip/script';
import { Scene } from 'three';

const motion = gameContent().require(StopMotionType, 'stop-motion.hollowman');
const flat = () => 0;

function puppet() {
  const rig = createHollowman();
  return new HollowmanPuppet(rig, motion, 'test', { x: 0, z: -10, yaw: 0 }, flat);
}

describe('Hollowman rig (#137)', () => {
  it('is elongated: arms hang past the knees and fingers are longer than a human hand', () => {
    const h = createHollowman();
    h.root.updateMatrixWorld(true);
    const last = HOLLOWMAN_BUILD.finger[HOLLOWMAN_BUILD.finger.length - 1]!;
    const tips = h.fingers.map((f) => f[f.length - 1]!.localToWorld(new Vector3(0, -last, 0)).y);
    // Fingertips hang below his knees (knee height is about one shin length).
    expect(Math.max(...tips)).toBeLessThan(HOLLOWMAN_BUILD.shin * 0.92);
    const finger = HOLLOWMAN_BUILD.finger.reduce((a, b) => a + b, 0);
    expect(finger).toBeGreaterThan(0.3);
    expect(h.fingers).toHaveLength(HOLLOWMAN_BUILD.fingersPerHand * 2);
  });

  it('stoops: his head is pushed out ahead of his hips, never stacked upright', () => {
    const h = createHollowman();
    h.root.updateMatrixWorld(true);
    const head = h.headAim.getWorldPosition(new Vector3());
    expect(head.z).toBeGreaterThan(0.7);
    // And the head is lower than the top of his hunched shoulders.
    const top = new Box3().setFromObject(h.root).max.y;
    expect(head.y).toBeLessThan(top - 0.2);
  });
});

describe('HollowmanPuppet', () => {
  it('jerks toward a goal and holds perfectly still in between', () => {
    const p = puppet();
    p.goal = { x: 0, z: 0 };
    const zs: number[] = [];
    for (let i = 0; i < 30 * 8; i++) {
      p.update(1 / 30, [{ x: 0, y: 1.6, z: 0 }], { x: 0, y: 1.6, z: 0 });
      zs.push(p.rig.root.position.z);
    }
    expect(zs[zs.length - 1]).toBeGreaterThan(-10);
    const still = zs.filter((z, i) => i > 0 && z === zs[i - 1]).length;
    expect(still / zs.length).toBeGreaterThan(0.8);
  });

  it('turns his head toward the player, tilted, and flexes his fingers', () => {
    const p = puppet();
    for (let i = 0; i < 30 * 5; i++) {
      p.update(1 / 30, [{ x: 6, y: 1.6, z: -8 }], { x: 6, y: 1.6, z: -8 });
    }
    const r = p.rig.headAim.rotation;
    expect(r.y).toBeGreaterThan(0.5); // toward +x
    expect(Math.abs(r.z)).toBeGreaterThan(0.1); // a cocked head
    expect(p.rig.fingers.some((f) => f[0]!.rotation.x !== 0)).toBe(true);
    expect(Math.abs(p.rig.eyePivots[0]!.rotation.y)).toBeGreaterThan(0);
  });

  it('shows the deep second pair of eyes only up close', () => {
    const p = puppet();
    p.update(1 / 30, [], { x: 0, y: 2.6, z: -10 + DEEP_EYES_FAR + 2 });
    expect(p.rig.deepEyes.opacity).toBe(0);
    p.update(1 / 30, [], { x: 0, y: 2.6, z: -10 + 1 + DEEP_EYES_NEAR * 0.5 });
    expect(p.rig.deepEyes.opacity).toBeGreaterThan(0.5);
  });

  it('leaves placement to someone else when not following (the #132 demo director)', () => {
    const p = puppet();
    p.follow = false;
    p.goal = { x: 0, z: 0 };
    p.rig.root.position.set(3, 0, 4);
    for (let i = 0; i < 60; i++) p.update(1 / 30, [], { x: 0, y: 0, z: 0 });
    expect(p.rig.root.position.toArray()).toEqual([3, 0, 4]);
  });
});

describe('presence fog', () => {
  it('sets the presence sphere and patches it into the fog shader', () => {
    const fog = new HeightFog(new Scene());
    const presence = gameContent().require(PresenceType, 'presence.hollowman');
    fog.setPresence(new Vector3(1, 2, 3), presence.fogRadius, presence.fogDensity);
    expect(fog.uniforms.hfPresenceDensity.value).toBe(presence.fogDensity);
    expect(fog.uniforms.hfPresencePos.value.toArray()).toEqual([1, 2, 3]);
  });
});

describe('Hollowman look-dev clip', () => {
  const frames = simulateClip();

  it('covers every frame and the three review stills', () => {
    expect(frames).toHaveLength(CLIP_FRAMES);
    expect(Object.keys(CLIP_STILLS)).toHaveLength(3);
    for (const t of Object.values(CLIP_STILLS)) expect(shotAt(t).still).toBe(t);
  });

  it('snaps in every shot, and the close-up ends at arm’s length after a skip-ahead', () => {
    for (let i = 0; i < CLIP_SHOTS.length; i++) {
      expect(frames.some((f) => f.shot === i && f.snapped)).toBe(true);
    }
    const close = frames.filter((f) => f.shot === 2);
    expect(close[close.length - 1]!.distance).toBeCloseTo(motion.travel.stopDistance, 3);
    const still = frames[Math.round(CLIP_STILLS['hollowman-close-snap'] * 30)]!;
    expect(still.distance).toBeCloseTo(motion.travel.stopDistance, 3);
  });

  it('never lets him into the firelight, guttering the fire at its edge and silencing insects', () => {
    for (const f of frames) expect(Math.hypot(f.x, f.z)).toBeGreaterThan(9);
    expect(Math.min(...frames.map((f) => f.fireGutter))).toBeLessThan(0.9);
    expect(frames[0]!.insects).toBe(1); // before he appears
    expect(frames[frames.length - 1]!.insects).toBe(0);
  });

  it('aims the player at the look-at point', () => {
    const { yaw, pitch } = aimAt(CLIP_SHOTS[0]!, 0);
    expect(Number.isFinite(yaw) && Number.isFinite(pitch)).toBe(true);
  });
});
