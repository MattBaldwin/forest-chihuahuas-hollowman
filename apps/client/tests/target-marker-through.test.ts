import { CustomBlending, type Mesh, type MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createTargetMarker,
  ringMeetsBodies,
  ringMeetsPlayer,
  QUIET_SHARE,
  THROUGH_MAX_RADIUS,
  MARKER_FADE_IN_MS,
} from '../src/scenes/gathering/target-marker';

const through = (mesh: Mesh) => mesh.getObjectByName('interact-target-marker-through') as Mesh;

describe('the target ring over ferns (#397 review: the pale band round the fire)', () => {
  it('draws the copy over ferns and grass for a small target only, by its size', () => {
    const marker = createTargetMarker(() => 0);
    for (const [radius, over] of [
      [0.08, true], // a reed or a stick
      [0.35, true], // a crate
      [THROUGH_MAX_RADIUS, true],
      [THROUGH_MAX_RADIUS + 0.01, false],
      [1.1, false], // the camp fire's ring
    ] as const) {
      marker.update({ x: 0, z: 0, radius }, 0);
      expect(marker.mesh.visible, `radius ${radius}`).toBe(true);
      expect(through(marker.mesh).visible, `radius ${radius}`).toBe(over);
    }
    marker.dispose();
  });

  it('a target that shrinks gets the copy back', () => {
    const marker = createTargetMarker(() => 0);
    marker.update({ x: 0, z: 0, radius: 1.2 }, 0);
    expect(through(marker.mesh).visible).toBe(false);
    marker.update({ x: 3, z: 1, radius: 0.1 }, 16);
    expect(through(marker.mesh).visible).toBe(true);
    marker.dispose();
  });

  it('never draws the copy while the ring meets the player on screen; the ring itself stays (#397)', () => {
    const marker = createTargetMarker(() => 0);
    marker.update({ x: 0, z: 0, radius: 0.2 }, 0, true);
    expect(marker.mesh.visible).toBe(true);
    expect(through(marker.mesh).visible).toBe(false);
    // Stepped clear of it: the copy is back.
    marker.update({ x: 0, z: 0, radius: 0.2 }, 16, false);
    expect(through(marker.mesh).visible).toBe(true);
    marker.dispose();
  });

  it('quiet in a fight: fainter, and no copy drawn through (#397 blind review, rule 1)', () => {
    const marker = createTargetMarker(() => 0);
    marker.update({ x: 0, z: 0, radius: 0.2 }, 0);
    marker.update({ x: 0, z: 0, radius: 0.2 }, 1000);
    const full = (marker.mesh.material as MeshBasicMaterial).opacity;
    marker.update({ x: 0, z: 0, radius: 0.2 }, 1016, false, true);
    expect(marker.mesh.visible).toBe(true);
    expect((marker.mesh.material as MeshBasicMaterial).opacity).toBeCloseTo(full * QUIET_SHARE);
    expect(through(marker.mesh).visible).toBe(false);
    // Out of the fight, whole again.
    marker.update({ x: 0, z: 0, radius: 0.2 }, 1032);
    expect((marker.mesh.material as MeshBasicMaterial).opacity).toBeCloseTo(full);
    expect(through(marker.mesh).visible).toBe(true);
    marker.dispose();
  });

  it('a ring that appears fades in, not at full strength from one frame to the next', () => {
    const marker = createTargetMarker(() => 1);
    const opacity = () => (marker.mesh.material as MeshBasicMaterial).opacity;
    marker.update({ x: 0, z: 0, radius: 0.2 }, 100);
    expect(opacity()).toBe(0);
    marker.update({ x: 0, z: 0, radius: 0.2 }, 100 + MARKER_FADE_IN_MS / 2);
    const half = opacity();
    marker.update({ x: 0, z: 0, radius: 0.2 }, 100 + MARKER_FADE_IN_MS);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeCloseTo(opacity() / 2);
    // Gone and back: it fades in again.
    marker.update(null, 400);
    marker.update(null, 400 + 1000);
    expect(marker.mesh.visible).toBe(false);
    marker.update({ x: 1, z: 0, radius: 0.2 }, 2000);
    expect(opacity()).toBe(0);
    marker.dispose();
  });

  it('the ring meets the player when their drawn boxes meet, within a few px', () => {
    const player = { left: 170, top: 300, right: 220, bottom: 480 };
    // A stick at the player's feet, one in front of them, one beside them and one well clear.
    expect(ringMeetsPlayer({ x: 195, y: 470, rx: 30, ry: 10 }, player)).toBe(true);
    expect(ringMeetsPlayer({ x: 195, y: 520, rx: 30, ry: 10 }, player)).toBe(false);
    expect(ringMeetsPlayer({ x: 240, y: 400, rx: 18, ry: 6 }, player)).toBe(true);
    expect(ringMeetsPlayer({ x: 300, y: 400, rx: 30, ry: 10 }, player)).toBe(false);
    expect(ringMeetsPlayer(null, player)).toBe(false);
    expect(ringMeetsPlayer({ x: 195, y: 470, rx: 30, ry: 10 }, null)).toBe(false);
  });

  it('meets anyone standing at it, not only the player (#397 follow-up point 6: the cooler)', () => {
    // From behind the player, the cooler ahead with a crew member standing at it: the player's box
    // is clear of the ring, theirs is not, so the copy drawn through everything must stay out.
    const player = { left: 160, top: 420, right: 230, bottom: 640 };
    const atTheCooler = { left: 250, top: 250, right: 290, bottom: 370 };
    const away = { left: 20, top: 200, right: 50, bottom: 300 };
    const cooler = { x: 265, y: 372, rx: 28, ry: 9 };
    expect(ringMeetsPlayer(cooler, player)).toBe(false);
    expect(ringMeetsBodies(cooler, [player, away])).toBe(false);
    expect(ringMeetsBodies(cooler, [player, away, atTheCooler])).toBe(true);
    expect(ringMeetsBodies(cooler, [null])).toBe(false);
    expect(ringMeetsBodies(null, [atTheCooler])).toBe(false);
    // The marker then leaves the copy out, the ring itself stays.
    const marker = createTargetMarker(() => 1);
    marker.update({ x: 0, z: 0, radius: 0.35 }, 0, ringMeetsBodies(cooler, [player, atTheCooler]));
    expect(marker.mesh.visible).toBe(true);
    expect(through(marker.mesh).visible).toBe(false);
  });

  it('divides its colour by the exposure, so the tone mapping draws the same amber at any hour', () => {
    let exposure = 2.2;
    const marker = createTargetMarker(
      () => 0,
      0xffffff,
      () => exposure,
    );
    marker.update({ x: 0, z: 0, radius: 0.3 }, 0);
    const material = marker.mesh.material as MeshBasicMaterial;
    expect(material.color.r).toBeCloseTo(1 / 2.2, 5);
    expect((through(marker.mesh).material as MeshBasicMaterial).color.g).toBeCloseTo(1 / 2.2, 5);
    exposure = 1.4;
    marker.update({ x: 0, z: 0, radius: 0.3 }, 16);
    expect(material.color.b).toBeCloseTo(1 / 1.4, 5);
    // Tone mapped like the rest of the frame (the renderer's, where there is no post stack).
    expect(material.toneMapped).toBe(true);
    marker.dispose();
  });
});

describe('the ring lies under whoever stands in it (#397 blind review, the cooler)', () => {
  it('is drawn with the solid things, after the ground and before the characters, blended', async () => {
    const { CONTACT_SHADOW_ORDER, CHARACTER_ORDER, GROUND_ORDER } =
      await import('../src/engine/contact-shadows');
    const marker = createTargetMarker(() => 0);
    const material = marker.mesh.material as MeshBasicMaterial;
    // Not the see-through pass, which comes after the characters.
    expect(material.transparent).toBe(false);
    expect(material.blending).toBe(CustomBlending);
    expect(material.depthWrite).toBe(false);
    expect(marker.mesh.renderOrder).toBeGreaterThan(GROUND_ORDER);
    expect(marker.mesh.renderOrder).toBeLessThan(CHARACTER_ORDER);
    expect(marker.mesh.renderOrder).toBe(CONTACT_SHADOW_ORDER);
    // The copy through everything keeps the see-through pass.
    expect((through(marker.mesh).material as MeshBasicMaterial).transparent).toBe(true);
  });
});

describe('the copy covers only the arc facing the camera (#397 blind review of 2ec8df25, must 7)', () => {
  it('centred on the camera, 140° of the ring, wrapping past the last segment', async () => {
    const { nearArc, THROUGH_ARC_DEG } = await import('../src/scenes/gathering/target-marker');
    const S = 40;
    const covered = (toCamera: number): number[] => {
      const { first, count } = nearArc(toCamera, S);
      return Array.from({ length: count }, (_, i) => (first + i) % S);
    };
    expect(covered(0).length).toBe(Math.round((2 * THROUGH_ARC_DEG * S) / 360));
    for (const toCamera of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 2.5]) {
      const segs = covered(toCamera);
      // Each segment it covers lies within the arc round the camera's side; the far side never.
      for (const i of segs) {
        const a = ((i + 0.5) / S) * Math.PI * 2;
        const off = Math.abs(Math.atan2(Math.sin(a - toCamera), Math.cos(a - toCamera)));
        expect(off, `segment ${i} for ${toCamera}`).toBeLessThanOrEqual(
          ((THROUGH_ARC_DEG + 360 / S) * Math.PI) / 180,
        );
      }
      const far = Math.round(((((toCamera + Math.PI) / (Math.PI * 2)) * S) % S) + S) % S;
      expect(segs).not.toContain(far);
    }
  });

  it('draws that arc only: the draw range is set as it is drawn', () => {
    const marker = createTargetMarker(() => 0);
    marker.update({ x: 0, z: 0, radius: 0.2 }, 0);
    const over = through(marker.mesh);
    const camera = {
      matrixWorld: { elements: Object.assign(new Array(16).fill(0), { 12: 0, 14: 5 }) },
    };
    over.onBeforeRender(
      null as never,
      null as never,
      camera as never,
      over.geometry,
      over.material as never,
      null as never,
    );
    const range = over.geometry.drawRange;
    const all = (over.geometry.index!.count as number) / 2;
    expect(range.count).toBeGreaterThan(0);
    expect(range.count).toBeLessThan(all / 2);
    marker.dispose();
  });
});
