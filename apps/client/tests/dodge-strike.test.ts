import { emptyInput, type EquipmentState, INPUT_BUTTON, TICK_MS } from '@fch/protocol';
import { wrapAngle } from '@fch/shared';
import { createSim, FLAT_GROUND, initSim, type PlayerMotionState, Predictor } from '@fch/sim';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EASY, FightFraming, type FramingView, underButtons } from '../src/camera/fight-framing';
import { CHASED, FightView } from '../src/camera/fight-view';
import {
  BUTTONS_AT,
  THUMBS,
  type CameraInput,
  ThirdPersonCamera,
} from '../src/camera/third-person-camera';
import { placeButtons, TOUCH_LAYOUTS } from '../src/input/touch/touch-layout';
import { PlayerInput } from '../src/input/player-input';
import { attackStep } from '../src/net/attack-step';
import { dodgePast, passedOn } from '../src/net/dodge-past';
import { LocalPrediction } from '../src/net/local-prediction';

/*
 * Dodge round someone and strike, the stick held on all the while (#310), through the sim, the
 * touch input and the camera as the game scene joins them.
 */

const PHONES = { upright: 390 / 844, sideways: 844 / 390 };
const DT = TICK_MS / 1000;
const FRAMES = 3;
const DEG = 180 / Math.PI;

interface Run {
  aspect: number;
  far: number;
  side: 1 | -1;
  /** When Attack is tapped (s after the dodge's button). */
  tap: number;
  stick?: number;
  /** Where the stick points from the blow on. */
  then?: number;
  /** Let the stick go after this long (s). */
  until?: number;
  /** Where they stand, and the stick with them (rad, to the right of the look; 0: ahead). */
  bearing?: number;
  /** The enemy comes after the player, at a run, to where a Hollowed stops (1.1 m). */
  chases?: boolean;
}

/** Many rules judge the same dodges: each is played once (they are the same every time). */
const played = new Map<string, readonly ReturnType<typeof play>[number][]>();
function strike(run: Run) {
  const key = Object.entries(run)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join();
  const known = played.get(key);
  if (known) return known;
  const now = play(run);
  played.set(key, now);
  return now;
}

function play(run: Run) {
  const {
    aspect,
    far,
    side,
    tap,
    stick = 0,
    until = Infinity,
    then = stick,
    chases,
    bearing = 0,
  } = run;
  const sim = createSim({ seed: 'strike', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
  sim.addPlayer('p', { displayName: 'P' });
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0.02, z: 0, yaw: 0 });
  sim.giveItem('p', 'item.stick', 1);
  const club = sim.getInventory('p')!.slots.find((slot) => slot?.itemId === 'item.stick')!;
  sim.handleIntent('p', { type: 'EQUIP', itemInstanceId: club.instanceId, slot: 'MAIN_HAND' });
  for (let i = 0; i < 10; i++) sim.tickOnce();
  const size = aspect < 1 ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const safe =
    aspect < 1
      ? { top: 47, right: 0, bottom: 34, left: 0 }
      : { top: 0, right: 47, bottom: 21, left: 47 };
  const buttons = placeButtons(
    TOUCH_LAYOUTS[aspect < 1 ? 'PORTRAIT' : 'LANDSCAPE'],
    { ...size, safe },
    false,
  ).filter((b) => b.def.id !== 'interact');
  const state = (): PlayerMotionState => sim.getPlayerMotion('p')! as PlayerMotionState;
  const start = { ...state() };
  const id = sim.spawnCombatant({
    faction: 'HOLLOW',
    position: {
      x: start.x + Math.sin(bearing) * far,
      y: 0,
      z: start.z - Math.cos(bearing) * far,
    },
    yaw: Math.PI,
    healthMax: 5000,
  });
  let after: { x: number; z: number } | null = null;
  const foe = () => after ?? sim.snapshot().entities[id]!.transform!;
  const swingAhead = () => {
    const c = state().combat;
    if (c.attack && c.elapsed + 1 < c.attack.windup) return true;
    return c.buffered === 'LIGHT' || c.buffered === 'HEAVY';
  };
  const framing = new FightFraming();
  const fight = new FightView();
  const input = new PlayerInput(
    Object.assign(new EventTarget(), {
      ownerDocument: Object.assign(new EventTarget(), { defaultView: new EventTarget() }),
    }) as unknown as HTMLElement,
    () => ({ mouseSensitivity: 1, invertY: false }),
    () => {},
    {
      swingAhead,
      meleeAssist: () => Number.NaN,
      dodgedYaw: () => {
        if (!framing.past) return Number.NaN;
        const [m, f] = [state(), foe()];
        return Math.atan2(m.x - f.x, m.z - f.z);
      },
    },
  );
  const prediction = {
    get state() {
      return state();
    },
    get swingAhead() {
      return swingAhead();
    },
    previewAttack: (buttons: number) => sim.previewAttack('p', buttons),
  };
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const view: FramingView = { depth: 1, side: 0, halfWidth: 1, lens: 0, buttons: 1, clear: 1 };
  const cam: CameraInput = { focus: { ...start }, yaw: 0, pitch: 0, aiming: false, side: 1 };
  const out: ReturnType<typeof seen>[] = [];
  let events: string[] = [];
  const p = new Vector3();
  function seen(t: number, at: { x: number; z: number }) {
    const f = foe();
    const m = state();
    const yaw = input.state.look.yaw;
    const [ex, ez] = [f.x - at.x, f.z - at.z];
    const aside = Math.atan2(
      Math.cos(yaw) * ex - Math.sin(yaw) * ez,
      -Math.sin(yaw) * ex - Math.cos(yaw) * ez,
    );
    camera.camera.updateMatrixWorld(true);
    p.set(f.x, 1, f.z).project(camera.camera);
    const x = p.z < 1 ? p.x : Infinity;
    p.set(at.x, 1, at.z).project(camera.camera);
    const me = p.x;
    // Their body on the screen, against each button (px): how deep the two overlap.
    const across = (h: number, w: number) => {
      p.set(f.x + Math.cos(yaw) * w, h, f.z - Math.sin(yaw) * w).project(camera.camera);
      return [((p.x + 1) / 2) * size.width, ((1 - p.y) / 2) * size.height] as const;
    };
    const [left, feet] = across(0, -0.28);
    const [right] = across(0, 0.28);
    const [, top] = across(1.8, 0);
    const [, chest] = across(1.1, 0);
    let covered = 0;
    let upper = 0;
    for (const b of buttons) {
      const [cx, cy] = [Math.max(left, Math.min(right, b.x)), Math.max(top, Math.min(feet, b.y))];
      covered = Math.max(covered, b.size / 2 - Math.hypot(cx - b.x, cy - b.y));
      const high = Math.max(top, Math.min(chest, b.y));
      upper = Math.max(upper, b.size / 2 - Math.hypot(cx - b.x, high - b.y));
    }
    // The share of their breadth beyond the edge of the screen.
    const beyond = Math.max(-left, right - size.width);
    // The middle of the player's body, as shares of the picture from its left and its top.
    p.set(at.x, 0.9, at.z).project(camera.camera);
    const middle = [(p.x + 1) / 2, (1 - p.y) / 2] as const;
    // The ground 12 m ahead (share from the top), and where the picture's middle looks (degrees up).
    p.set(at.x - Math.sin(yaw) * 12, 0, at.z - Math.cos(yaw) * 12).project(camera.camera);
    const ground = (1 - p.y) / 2;
    p.set(0, 0, 0.5).unproject(camera.camera).sub(camera.camera.position).normalize();
    // (Up against ahead: a slide to the side is no tip.)
    const pitch = Math.atan2(p.y, -Math.sin(yaw) * p.x - Math.cos(yaw) * p.z) * DEG;
    return {
      ...{ covered, upper },
      ...{ middle, ground, pitch },
      boom: camera.boomLength,
      hair: 1 - (2 * top) / size.height,
      cut: Math.max(0, beyond / (right - left)),
      edges: [(left / size.width) * 2 - 1, (right / size.width) * 2 - 1] as const,
      ...{ t, yaw, x, me, aside: aside * DEG, far: Math.hypot(ex, ez) },
      under: underButtons(view, Math.hypot(ex, ez), aside),
      action: m.combat.action,
      speed: Math.hypot(m.vx, m.vz),
      // Off up-screen, to the right positive.
      heading: wrapAngle(Math.atan2(m.vx, -m.vz) + yaw) * DEG,
      body: wrapAngle(yaw - (m.yaw ?? 0)) * DEG,
      events: events.join(' '),
    };
  }
  let to = stick;
  let last = { ...start };
  for (let i = -20; i * DT < 3.5; i++) {
    const t = i * DT;
    if (events.some((e) => e.includes('DAMAGED'))) to = then;
    const pushed = i >= 0 && t < until;
    input.setTouchMove(
      pushed ? Math.sin(bearing + to) : 0,
      pushed ? Math.cos(bearing + to) : 0,
      false,
    );
    if (i === 0) input.touchAction('dodge', true);
    if (i === 1) input.touchAction('dodge', false);
    if (Math.abs(t - tap) < DT / 2) {
      input.touchAction('attackLight', true);
      input.touchAction('attackLight', false);
    }
    const cmd = input.sample(sim.tick + 1);
    const foes = [foe()];
    const step = attackStep(prediction, cmd, foes);
    if (step > 0) cmd.step = step;
    let round: 1 | -1 | 0 = 0;
    if (i === 0) {
      const bent = dodgePast(prediction, cmd, true, foes, side);
      expect(bent).not.toBeNull();
      round = passedOn(state(), cmd, foes);
      input.dodged(bent!);
    }
    if (chases && i > 0) {
      const [m, f] = [state(), foe()];
      const off = Math.hypot(m.x - f.x, m.z - f.z);
      const step = Math.max(0, Math.min(off - 1.1, 5.6 * DT)) / off;
      after = { x: f.x + (m.x - f.x) * step, z: f.z + (m.z - f.z) * step };
    }
    sim.applyInput('p', cmd);
    sim.tickOnce();
    events = sim.events
      .peek()
      .filter((e) => /DAMAGED|ATTACK_STARTED/.test(e.type))
      .map((e) => e.type);
    const m = state();
    const { action } = m.combat;
    const swinging = action === 'LIGHT_ATTACK';
    const dodging = action === 'DODGE';
    // Drawn back as the dodge lands (`LocalPrediction`), the blow shows before it is one.
    framing.watch(dodging, swinging || swingAhead(), round);
    for (let k = 1; k <= FRAMES; k++) {
      const at = {
        x: last.x + ((m.x - last.x) * k) / FRAMES,
        y: m.y,
        z: last.z + ((m.z - last.z) * k) / FRAMES,
      };
      const f = foe();
      const off = Math.hypot(f.x - at.x, f.z - at.z);
      const leaving = framing.leaving(view.buttons) && !swinging && !dodging && off > CHASED;
      const near = leaving ? Infinity : off;
      fight.update(near, !leaving, swinging, dodging, DT / FRAMES);
      camera.framing(at, input.state.look.yaw, view);
      if (framing.past) {
        if (swingAhead()) framing.strike(Math.atan2(at.x - f.x, at.z - f.z), input.pushingOn);
        else framing.struck();
        if (!swingAhead() && !fight.dodged) framing.settle();
      }
      if (!input.pushingOn) framing.ask();
      // Nobody is fought yet before the dodge.
      const by = framing.turn(
        view,
        input.state.look.yaw,
        at,
        m.vx,
        m.vz,
        i < 0 ? null : f,
        DT / FRAMES,
      );
      if (by !== 0) input.turnView(by);
      Object.assign(cam, { focus: at, yaw: input.state.look.yaw, fighting: fight.fighting });
      cam.past = framing.passed;
      cam.striking = swinging || swingAhead();
      cam.foe = { x: f.x, y: 0, z: f.z };
      camera.update(cam, DT / FRAMES);
      if (i >= 0) out.push(seen(t + (k * DT) / FRAMES, at));
    }
    last = { ...m };
  }
  input.dispose();
  return out;
}

// The physics and the content are read once, before the clock of the first test starts.
beforeAll(async () => {
  await initSim();
  strike({ aspect: 1, far: 1, side: 1, tap: 0.3 });
});

const TAPS = [0.1, 0.2, 0.3, 0.4, 0.5];
const FAR = [1, 1.3, 1.6, 1.9];
const each = (
  aspect: number,
  far: number,
  check: (r: ReturnType<typeof strike>, where: string) => void,
) => {
  for (const side of [1, -1] as const)
    for (const tap of TAPS)
      for (const stick of [0, 0.3, -0.3])
        check(
          strike({ aspect, far, side, tap, stick }),
          `${far} m, side ${side}, tapped at ${tap} s, stick ${stick}`,
        );
};

describe.each(Object.entries(PHONES))('dodge and strike, the phone %s', (_, aspect) => {
  it.each([0.8, ...FAR])(
    'hits from %s m, with the enemy in the picture and clear of the buttons',
    (far) => {
      each(aspect, far, (r, where) => {
        // Pressed that late from there, the player has run on out of reach.
        if (far < 1 && where.includes('at 0.5 s')) return;
        const hit = r.find((s) => s.events.includes('ENTITY_DAMAGED'));
        expect.soft(hit, where).toBeDefined();
        expect.soft(Math.abs(hit?.x ?? 9), `${where}: across the screen`).toBeLessThan(0.75);
        // At most the rim of one button, dodging round someone at arm's length.
        expect.soft(hit?.upper, `${where}: under a button (px)`).toBeLessThan(8);
      });
    },
  );

  // 0.8 m: a Hollowed fights at 1.1 m, and the stick brings the player nearer before they dodge.
  it.each([0.8, ...FAR])(
    'from %s m: they stay in the picture from the press to well after (the player goes first)',
    (far) => {
      each(aspect, far, (r, where) => {
        const press = r.findIndex((s) => s.t >= Number(/tapped at ([\d.]+)/.exec(where)![1]));
        const hit = r.findIndex((s) => s.events.includes('ENTITY_DAMAGED'));
        // Struck late from there the player has run on out of reach, and leaves them behind.
        if (hit < 0 && far < 1 && where.includes('at 0.5 s')) return;
        // The player keeps to the middle: dodged from arm's length, half an enemy may give way to that.
        // Pressed late, running on from past them, it takes the picture two frames to follow.
        for (const s of r.slice(press + (r[press]!.t < 0.35 ? 0 : 2), hit + 14))
          expect.soft(s.cut, `${where}, ${s.t}`).toBeLessThan(aspect < 1 && far <= 1 ? 0.5 : 0.05);
        for (const s of r)
          expect.soft(s.boom, `${where}: size`).toBeLessThan(aspect < 1 ? 5.4 : 3.9);
      });
    },
  );

  it('let go in or after the dodge: they are never a sliver at the edge', () => {
    for (const far of FAR.slice(1))
      for (const side of [1, -1] as const)
        for (const until of [0.1, 0.2, 0.3, 0.5, 0.75]) {
          const r = strike({ aspect, far, side, tap: Infinity, until });
          const where = `${far} m, side ${side}, let go at ${until} s`;
          // One who stays where they are is soon out of a run's picture; let go, they are back in it.
          const run = until > 0.5;
          const worst = Math.max(...r.filter((s) => s.t > 0.15).map((s) => s.cut));
          expect.soft(worst, where).toBeLessThan(run ? 1.75 : 0.5);
          for (const s of r.filter((v) => v.t > until + 0.7))
            expect.soft(s.cut, `${where}, ${s.t}`).toBeLessThan(0.15);
        }
  });

  it.each(FAR)(
    'from %s m, stick held: turns the view a little, one way, and stops at the blow',
    (far) => {
      each(aspect, far, (r, where) => {
        const turns = r.slice(1).map((s, i) => wrapAngle(s.yaw - r[i]!.yaw));
        expect
          .soft(Math.max(...turns.map(Math.abs)) / (DT / FRAMES), where)
          .toBeLessThan(EASY + 0.01);
        expect.soft(turns.some((v) => v > 1e-3) && turns.some((v) => v < -1e-3), where).toBe(false);
        const whole = Math.abs(r.at(-1)!.yaw) * DEG;
        expect.soft(whole, `${where}: turned (degrees)`).toBeLessThan(20);
        const hit = r.findIndex((s) => s.events.includes('ENTITY_DAMAGED'));
        const later = Math.abs(r.at(-1)!.yaw - r[hit]!.yaw) * DEG;
        expect.soft(later, `${where}: turned after the blow`).toBeLessThan(10);
      });
    },
  );

  it('runs the way the thumb points, the body too, a quarter second after the blow is over', () => {
    for (const stick of [0, 0.3, -0.3, 0.8])
      for (const side of [1, -1] as const)
        for (const tap of TAPS) {
          const r = strike({ aspect, far: 1.6, side, tap, stick: 0, then: stick });
          const over = r[r.map((s) => s.action).lastIndexOf('LIGHT_ATTACK')]!.t;
          const where = `side ${side}, tapped at ${tap} s, then ${stick}`;
          for (const s of r.filter((v) => v.t > over + 0.25)) {
            expect.soft(Math.abs(s.heading - stick * DEG), `${where}: way`).toBeLessThan(5);
            expect.soft(Math.abs(s.body - stick * DEG), `${where}: body`).toBeLessThan(5);
          }
        }
  });

  it('comes all the way round when the stick was let go before the blow', () => {
    for (const side of [1, -1] as const) {
      const end = strike({ aspect, far: 1.6, side, tap: 0.3, until: 0.2 }).at(-1)!;
      expect.soft(Math.abs(end.aside)).toBeLessThan(10);
    }
  });

  it('comes to rest beside one who came after the player, not behind their head', () => {
    for (const far of FAR)
      for (const side of [1, -1] as const)
        for (const until of [0.2, 0.5, 0.75]) {
          const r = strike({ aspect, far, side, tap: Infinity, until, chases: true });
          const end = r.at(-1)!;
          const where = `${far} m, side ${side}, let go at ${until} s`;
          expect.soft(end.far, where).toBeLessThan(1.2);
          expect.soft(Math.abs(end.aside), `${where}: off the look`).toBeLessThan(55);
          expect
            .soft(Math.abs(end.x - end.me), `${where}: beside`)
            .toBeGreaterThan(aspect < 1 ? 0.2 : 0.09);
          expect.soft(end.upper, `${where}: under a button (px)`).toBeLessThan(8);
        }
  });

  it.each([
    ['back, the stick at rest', Math.PI, 0],
    ['back', Math.PI, 0.2],
    ['to the right', Math.PI / 2, 0.2],
    ['to the left', -Math.PI / 2, 0.2],
  ])('a dodge %s: comes round the short way, and shows them', (_way, bearing, until) => {
    for (const far of FAR)
      for (const side of [1, -1] as const)
        for (const chases of [false, true]) {
          const r = strike({ aspect, far, side, tap: Infinity, until, chases, bearing });
          const where = `${far} m, side ${side}, ${chases ? 'after them' : 'still'}`;
          const most = Math.max(...r.map((s) => Math.abs(s.yaw))) * DEG;
          expect.soft(most, `${where}: turned (degrees)`).toBeLessThan(120);
          const end = r.at(-1)!;
          expect.soft(end.cut, `${where}: beyond the edge`).toBeLessThan(far > 1.3 ? 0.02 : 0.15);
          expect.soft(end.upper, `${where}: under a button (px)`).toBeLessThan(8);
          expect.soft(Math.abs(end.aside), `${where}: off the look`).toBeLessThan(55);
        }
  });

  it('chased, the stick held on: whoever is at the player’s back stays in the picture', () => {
    for (const far of FAR)
      for (const side of [1, -1] as const)
        for (const tap of [0.4, Infinity]) {
          const r = strike({ aspect, far, side, tap, chases: true });
          const where = `${far} m, side ${side}, tapped at ${tap} s`;
          for (const s of r.filter((v) => v.t > 0.5)) {
            const at = `${where}, ${s.t.toFixed(2)}`;
            expect.soft(s.cut, `${at}: beyond the edge`).toBeLessThan(0.05);
            expect.soft(s.hair, `${at}: their head, above the bottom`).toBeGreaterThan(-0.6);
            expect.soft(s.upper, `${at}: under a button (px)`).toBeLessThan(12);
          }
          expect.soft(Math.abs(r.at(-1)!.yaw) * DEG, `${where}: turned`).toBeLessThan(25);
        }
  });

  it.each([0.8, ...FAR])(
    'struck from %s m, they show as the blow lands, for a gentle turn',
    (far) => {
      each(aspect, far, (all, where) => {
        const r = all.filter((_s, i) => i % 2 === 1);
        const hit = r.findIndex((s) => s.events.includes('ENTITY_DAMAGED'));
        if (hit < 0) return;
        // Pressed that late from there they are out of the picture, and struck four frames later: no
        // turn as gentle as this one shows them in the first of those.
        const late = far === 1 && where.includes('at 0.5 s') && aspect < 1;
        for (let i = hit - (late ? 2 : 3); i <= hit + 6; i++)
          expect.soft(r[i]!.cut, `${where}, frame ${i - hit} from the hit`).toBeLessThan(0.2);
        const first = r[0]!.yaw;
        for (let i = 1; i <= hit + 6; i++) {
          const by = Math.abs(r[i]!.yaw - r[i - 1]!.yaw) * DEG;
          expect.soft(by, `${where}: turned in a frame`).toBeLessThanOrEqual(2);
          expect
            .soft(Math.abs(r[i]!.yaw - first) * DEG, `${where}: turned`)
            .toBeLessThanOrEqual(20);
        }
      });
    },
  );

  // One test for each distance: 5 of 20 dodges, 100 in all.
  it.each([0.8, ...FAR])(
    'the player comes first, from %s m: in the middle, and no nodding',
    (far) => {
      const runs: [string, ReturnType<typeof strike>][] = [];
      for (const side of [1, -1] as const)
        for (const chases of [true, false]) {
          for (const until of [0.2, 0.75, Infinity])
            runs.push([
              `${far} m, side ${side}, ${chases ? 'chased' : 'still'}, held to ${until}`,
              strike({ aspect, far, side, tap: Infinity, until, chases }),
            ]);
          for (const tap of [0.1, 0.4])
            runs.push([
              `${far} m, side ${side}, ${chases ? 'chased' : 'still'}, struck at ${tap}`,
              strike({ aspect, far, side, tap, chases }),
            ]);
        }
      for (const [where, all] of runs) {
        // 30 frames a second, as the films.
        const r = all.filter((_s, i) => i % 2 === 1);
        const out = r.filter(
          ({ middle: [x, y] }) => x < 0.25 || x > 0.75 || y < 0.3 || y > 0.72,
        ).length;
        expect.soft(out, `${where}: frames out of the middle`).toBeLessThanOrEqual(10);
        // A change of direction counts once it has gone a quarter of a degree back.
        let turns = 0;
        let way = 0;
        let quick = 0;
        let peak = r[0]!.pitch;
        for (let i = 1; i < r.length; i++) {
          const by = r[i]!.pitch - r[i - 1]!.pitch;
          quick = Math.max(quick, Math.abs(by));
          const from = r[i]!.pitch - peak;
          if (way === 0 ? Math.abs(from) > 0.25 : from * way < -0.25) {
            if (way !== 0) turns++;
            way = Math.sign(from);
          }
          if (way === 0 ? false : from * way > 0 || Math.abs(from) > 0.25) peak = r[i]!.pitch;
        }
        expect.soft(quick, `${where}: pitch in a frame (degrees)`).toBeLessThanOrEqual(0.6);
        expect.soft(turns, `${where}: changes of direction`).toBeLessThanOrEqual(1);
        if (aspect < 1)
          for (const s of r.filter((v) => v.action !== 'LIGHT_ATTACK'))
            expect
              .soft(s.ground, `${where}, ${s.t.toFixed(2)}: ground 12 m ahead`)
              .toBeGreaterThan(0.08);
      }
    },
  );

  it('comes in again as soon as they are in the picture, not after the blow', () => {
    for (const side of [1, -1] as const) {
      const r = strike({ aspect, far: 1.6, side, tap: Infinity, until: 0.2, chases: true });
      const rest = aspect < 1 ? 3.84 : 2.72;
      const came = r.find((s) => s.t > 0.4 && Math.abs(s.aside) < 55)!;
      const soon = r.find((s) => s.t > came.t + 0.7)!;
      expect.soft(soon.boom, `side ${side}`).toBeLessThan(rest * 1.12);
    }
  });

  it('comes to rest with them beside the player when the stick is let go', () => {
    for (const far of FAR)
      for (const side of [1, -1] as const)
        for (const until of [0.2, 0.5, 0.75]) {
          const end = strike({ aspect, far, side, tap: Infinity, until }).at(-1)!;
          const where = `${far} m, side ${side}, let go at ${until} s`;
          expect.soft(Math.abs(end.aside), `${where}: off the look`).toBeLessThan(55);
          expect
            .soft(Math.abs(end.x - end.me), `${where}: beside`)
            .toBeGreaterThan(aspect < 1 ? 0.25 : 0.09);
          expect.soft(end.upper, `${where}: under a button (px)`).toBeLessThan(1);
        }
  });
});

it('a blow asked for in a dodge is drawn back as that lands, and is the one that follows', () => {
  const still = { x: 0, y: 0.02, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0 };
  const predictor = new Predictor(
    { staticWorld: FLAT_GROUND },
    { ...still, grounded: true, stamina: 100 },
  );
  const item = { instanceId: 'i', itemId: 'item.stick' };
  predictor.setEquipment({ MAIN_HAND: item } as unknown as EquipmentState);
  const prediction = new LocalPrediction(predictor);
  const seen: { action: string; early: boolean | null; motion: string | null }[] = [];
  for (let i = 1; i <= 30; i++) {
    const buttons = i === 5 ? INPUT_BUTTON.DODGE : i === 7 ? INPUT_BUTTON.ATTACK_LIGHT : 0;
    prediction.predict({ ...emptyInput(i, i), buttons });
    const { action, swing } = prediction.render(1, DT);
    seen.push({ action, early: swing?.early ?? null, motion: swing?.motion ?? null });
  }
  const dodge = seen.filter((s) => s.action === 'DODGE');
  const drawn = dodge.findIndex((s) => s.early);
  // Only as the feet come down: the last 0.14 s.
  expect(dodge.length - drawn).toBeGreaterThanOrEqual(2);
  expect(dodge.length - drawn).toBeLessThanOrEqual(4);
  expect(dodge.slice(drawn).every((s) => s.early)).toBe(true);
  const next = seen[seen.lastIndexOf(dodge.at(-1)!) + 1]!;
  expect(next).toMatchObject({ action: 'LIGHT_ATTACK', early: false });
  expect(next.motion).toBe(dodge.at(-1)!.motion);
  prediction.dispose();
});

it('the camera knows where the fighting buttons begin', () => {
  for (const [name, size] of [
    ['upright', { width: 390, height: 844 }],
    ['sideways', { width: 844, height: 390 }],
  ] as const) {
    const layout = TOUCH_LAYOUTS[name === 'upright' ? 'PORTRAIT' : 'LANDSCAPE'];
    const safe = { top: 0, right: name === 'upright' ? 0 : 47, bottom: 0, left: 0 };
    const all = placeButtons(layout, { ...size, safe }, false).filter(
      (b) => b.def.id !== 'interact',
    );
    const at = (x: number, of: number) => (x / of) * 2 - 1;
    // Under the right thumb.
    const right = all.filter((b) => b.x > size.width / 2);
    const edge = Math.min(...right.map((b) => at(b.x - b.size / 2, size.width)));
    expect(Math.abs(BUTTONS_AT[name] - edge), `${name}: ${edge}`).toBeLessThan(0.12);
    // Beside the stick: inside the corner the camera keeps the player's body out of anyway.
    for (const b of all.filter((b) => b.x <= size.width / 2)) {
      expect(at(b.x + b.size / 2, size.width), `${name} ${b.def.id}`).toBeLessThan(
        -THUMBS[name].stick,
      );
      expect(-at(b.y - b.size / 2, size.height), `${name} ${b.def.id}`).toBeLessThan(
        THUMBS[name].stickTop + 0.1,
      );
    }
  }
});
