import { emptyInput, INPUT_BUTTON, TICK_MS } from '@fch/protocol';
import { createSim, DEFAULT_COMBAT, FLAT_GROUND, initSim } from '@fch/sim';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EASY, FASTEST, FightFraming, type FramingView } from '../src/camera/fight-framing';
import { dodgePast } from '../src/net/dodge-past';
import { type CameraInput, ThirdPersonCamera } from '../src/camera/third-person-camera';

/* A dodge never loses the one it dodges (#310): whichever way it goes, they stay on the screen. */

const PHONES = { upright: 390 / 844, sideways: 844 / 390 };
const SECONDS = DEFAULT_COMBAT.dodgeMs / 1000;
const TICK = TICK_MS / 1000;
/** Their middle stays this far inside the half width… */
const ON_SCREEN = 0.8;
/**
 * …but for one dodge: upright, off to the front on the camera's own side, 1 m from them. The view
 * would have to turn faster than anyone should be turned.
 */
const TIGHTEST = { aspect: PHONES.upright, way: 315, far: 1, side: -1, within: 0.88 };

/** Where the sim takes a player who dodges `way` (degrees) from in front of someone, per tick. */
function path(way: number, far: number, side: 1 | -1) {
  const sim = createSim({ seed: 'frame', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
  sim.addPlayer('p', { displayName: 'P' });
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0.02, z: 0, yaw: 0 });
  for (let i = 0; i < 10; i++) sim.tickOnce();
  const start = sim.getPlayerMotion('p')!;
  const foe = sim.spawnCombatant({
    faction: 'HOLLOW',
    position: { x: start.x, y: 0, z: start.z - far },
    yaw: Math.PI,
    healthMax: 5000,
  });
  const a = (way * Math.PI) / 180;
  let past = false;
  const ticks = [{ past, x: 0, z: 0, vx: 0, vz: 0, foe: { x: 0, z: -far } }];
  for (let i = 1; i < (SECONDS + 1.2) / TICK; i++) {
    const push = i === 1 ? { moveX: Math.sin(a), moveY: Math.cos(a) } : {};
    const buttons = i === 1 ? INPUT_BUTTON.DODGE : 0;
    const cmd = { ...emptyInput(i, sim.tick + 1), ...push, buttons };
    past =
      dodgePast(
        { state: sim.getPlayerMotion('p')! },
        cmd,
        i === 1,
        [{ x: start.x, z: start.z - far }],
        side,
      ) || past;
    ticks[0]!.past = past;
    sim.applyInput('p', cmd);
    sim.tickOnce();
    const m = sim.getPlayerMotion('p')!;
    const f = sim.snapshot().entities[foe]!.transform!;
    ticks.push({
      past,
      ...{ x: m.x - start.x, z: m.z - start.z, vx: m.vx, vz: m.vz },
      foe: { x: f.x - start.x, z: f.z - start.z },
    });
  }
  return ticks;
}

interface Run {
  aspect: number;
  /** Which way the dodge goes, degrees clockwise from ahead. */
  way: number;
  far: number;
  fps?: number;
  side?: 1 | -1;
  /** Called every frame; true: the player drags the view this much (rad). */
  drag?: (t: number) => number;
}

/** A blow, a dodge, and a second after: across the screen (NDC), and the look's yaw, per frame. */
function dodge({ aspect, way, far, fps = 60, side = 1, drag }: Run) {
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const framing = new FightFraming();
  const view: FramingView = { depth: 1, side: 0, halfWidth: 1, lens: 0 };
  const foe = { x: 0, y: 0, z: -far };
  const at = { x: 0, y: 0, z: 0 };
  const ticks = path(way, far, side);
  const input: CameraInput = { focus: at, yaw: 0, pitch: 0, aiming: false, side, fighting: true };
  const seen: { t: number; ndc: number; yaw: number; off: number }[] = [];
  const p = new Vector3();
  let yaw = 0;
  let drawn = 0;
  for (let i = -fps; i <= fps * (SECONDS + 1); i++) {
    const t = i / fps;
    let going = ticks[0]!;
    if (t > 0) {
      const n = Math.floor(t / TICK + 1e-6);
      const u = t / TICK - n;
      const [from, to] = [ticks[n]!, ticks[n + 1]!];
      at.x = from.x + (to.x - from.x) * u;
      at.z = from.z + (to.z - from.z) * u;
      foe.x = from.foe.x + (to.foe.x - from.foe.x) * u;
      foe.z = from.foe.z + (to.foe.z - from.foe.z) * u;
      going = to;
      if (!input.dodged) framing.take(ticks[0]!.past);
      input.dodged = true;
    }
    const dragged = drag?.(t) ?? 0;
    if (dragged) {
      yaw += dragged;
      framing.yield();
    }
    camera.framing(at, drawn, view);
    if (i > -fps) yaw += framing.turn(view, yaw, at, going.vx, going.vz, foe, 1 / fps);
    drawn = yaw;
    input.yaw = yaw;
    camera.update(input, 1 / fps);
    camera.camera.updateMatrixWorld(true);
    p.set(foe.x, 1, foe.z).project(camera.camera);
    const [ex, ez] = [foe.x - at.x, foe.z - at.z];
    const right = Math.cos(yaw) * ex - Math.sin(yaw) * ez;
    const off = Math.atan2(right, -Math.sin(yaw) * ex - Math.cos(yaw) * ez);
    seen.push({ t, ndc: p.z < 1 ? p.x : Infinity, yaw, off: (off * 180) / Math.PI });
  }
  return seen;
}

beforeAll(() => initSim());

describe.each(Object.entries(PHONES))('dodging with the phone %s (#310)', (_, aspect) => {
  for (const way of [0, 45, 90, 135, 180, 225, 270, 315])
    it(`${way}° from ahead: the target stays on the screen`, () => {
      for (const far of [1, 1.4, 1.9])
        for (const fps of [30, 60])
          for (const side of [1, -1] as const) {
            const seen = dodge({ aspect, way, far, fps, side });
            const worst = seen.reduce((w, s) => (Math.abs(s.ndc) > Math.abs(w.ndc) ? s : w));
            const where = `${far} m, ${fps} fps, side ${side}, at ${worst.t.toFixed(2)} s`;
            const x = TIGHTEST;
            const tight = aspect === x.aspect && way === x.way && far === x.far && side === x.side;
            expect.soft(Math.abs(worst.ndc), where).toBeLessThan(tight ? x.within : ON_SCREEN);
          }
    });
});

describe('a dodge past someone (#310)', () => {
  for (const [name, aspect] of Object.entries(PHONES))
    it(`goes round them and ends facing them, the phone ${name}`, () => {
      for (const far of [1, 1.4, 1.9, 2.5])
        for (const way of [0, 20, -20])
          for (const side of [1, -1] as const) {
            const seen = dodge({ aspect, way, far, side });
            const where = `${far} m, ${way}°, side ${side}`;
            // On guard for 0.6 s after it, the body follows the look.
            const end = seen.filter((s) => s.t > SECONDS + 0.5);
            const worst = Math.max(...end.map((s) => Math.abs(s.off)));
            expect.soft(worst, `${where}: off the look (degrees)`).toBeLessThan(25);
          }
    });
});

describe('the view while fighting', () => {
  it('stands still for one straight ahead, and turns no faster than the eye can follow', () => {
    const still = dodge({ aspect: PHONES.upright, way: 180, far: 1.4 });
    expect(Math.max(...still.map((s) => Math.abs(s.yaw)))).toBe(0);
    const aside = dodge({ aspect: PHONES.upright, way: 90, far: 1.4 });
    for (let i = 1; i < aside.length; i++)
      expect(Math.abs(aside[i]!.yaw - aside[i - 1]!.yaw) * 60).toBeLessThan(FASTEST + 0.01);
  });

  it('comes up to speed over four frames of 30, and slower still when there is room to see', () => {
    for (const [phone, aspect] of Object.entries(PHONES))
      for (const way of [0, 90, 315])
        for (const side of [1, -1] as const) {
          const seen = dodge({ aspect, way, far: 1, fps: 30, side });
          const speeds = seen.slice(1).map((s, i) => Math.abs(s.yaw - seen[i]!.yaw) * 30);
          const top = phone === 'sideways' ? EASY : FASTEST;
          expect(Math.max(...speeds)).toBeLessThan(top + 0.01);
          const jump = Math.max(...speeds.slice(1).map((v, i) => Math.abs(v - speeds[i]!)));
          expect(jump, `${phone} ${way} ${side}`).toBeLessThan(top / 3.8);
        }
  });

  it('is the player’s once they drag it, until the next dodge', () => {
    const pulled = dodge({
      aspect: PHONES.upright,
      way: 90,
      far: 1.4,
      drag: (t) => (t > 0.6 && t < 0.7 ? 0.1 : 0),
    });
    const after = pulled.filter((s) => s.t > 0.75).map((s) => s.yaw);
    expect(Math.max(...after) - Math.min(...after)).toBe(0);
  });
});
