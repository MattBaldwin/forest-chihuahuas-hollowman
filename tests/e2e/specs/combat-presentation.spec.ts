import { TICK_MS } from '@fch/protocol';
import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';
import { lockPointer } from '../support/pointer-lock';

/**
 * #40: combat presentation on the sparring ground (`?spar=1`, test builds only). Blocking the
 * duelist throws sparks; hitting the target draws blood and its killing blow severs a part with a
 * stick in the hand (its gore profile allows it), and none with bare fists (#310); the sparring teen,
 * downed by the executioner, fades and is never dismembered (the teen gore policy). None of it
 * compiles a shader after the warm-up.
 */

interface CombatHandle {
  stats(): {
    blood: number;
    sprays: number;
    sparks: number;
    decals: number;
    pieces: number;
  } | null;
  treating(id: number): string;
  opacity(id: number): number | null;
}
interface Fighter {
  id: number;
  kind: string;
  local: boolean;
  teen: boolean;
  healthMax: number;
  action: string;
}

// Small: nothing here reads pixels, and on a software renderer (CI) each frame costs time in
// proportion to them. Headless Chromium composites in software, so every frame copies the WebGL
// canvas back to the CPU and waits for SwiftShader to finish drawing it (#241); at the default
// size a loaded machine took seconds a frame, and each step of the test waits for a frame.
test.use({ viewport: { width: 640, height: 360 } });

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo);
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

const stats = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __FCH_COMBAT__: CombatHandle }).__FCH_COMBAT__.stats(),
  );
/** What `watchSparks` has seen so far. */
interface SparkWatch {
  /** Frames that drew sparks. */
  frames: number;
  /** Blows that reached the local player: damage (blocked or not), a parry or an evade. */
  blows: number;
  /** The last few of those, for the diagnostics. */
  log: string[];
  /** The local player's combat actions, as seen each frame. */
  actions: string[];
}

/**
 * Count, every frame from now on, the frames that drew sparks, and the blows that reach the local
 * player. Returns a function that waits, blow by blow, until a frame has drawn sparks (#299).
 * Paced by the sim, not the clock (#241): a loaded software renderer can run a second a frame at a
 * quarter of a second of game time each, and the duelist swings every 2.5 s of game time. Sparks
 * live under a second, too short to poll for, so the page counts the frames that drew them.
 */
async function watchSparks(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __FCH_COMBAT__: CombatHandle;
      __FCH_SESSION__: SessionHandle;
      __sparkWatch: SparkWatch;
    };
    const s = w.__FCH_SESSION__;
    const me = s.welcome.entityId;
    const watch: SparkWatch = { frames: 0, blows: 0, log: [], actions: [] };
    w.__sparkWatch = watch;
    const blows = new Set(['ENTITY_DAMAGED', 'ATTACK_PARRIED', 'ATTACK_EVADED']);
    s.onEvents((events) => {
      for (const e of events as readonly {
        type: string;
        entityId?: number;
        sourceId?: number | null;
        blocked?: boolean;
      }[]) {
        if (e.entityId !== me || !blows.has(e.type)) continue;
        watch.blows++;
        const blocked = e.blocked === undefined ? '' : e.blocked ? ' blocked' : ' UNBLOCKED';
        watch.log = [...watch.log, `tick ${s.mirror.tick} ${e.type}${blocked}`].slice(-8);
      }
    });
    const frame = () => {
      const action = s.mirror.toRecord()[me]?.combat?.action;
      if (action && !watch.actions.includes(action)) watch.actions.push(action);
      if ((w.__FCH_COMBAT__.stats()?.sparks ?? 0) > 0) watch.frames++;
      if (watch.frames === 0) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  const seen = () =>
    page.evaluate(() => (window as unknown as { __sparkWatch: SparkWatch }).__sparkWatch);
  return async () => {
    // The blow under way as the block goes up may beat it; the next ones meet it (a blocked blow
    // and a parry both throw sparks).
    for (let blow = 0; blow < 3; blow++) {
      const before = await seen();
      if (before.frames > 0) {
        note(`sparks after ${before.blows} blow(s): ${before.log.join(' | ')}`);
        return;
      }
      await page
        .waitForFunction(
          (blows) => {
            const watch = (window as unknown as { __sparkWatch: SparkWatch }).__sparkWatch;
            return watch.frames > 0 || watch.blows > blows;
          },
          before.blows,
          { timeout: 20_000 },
        )
        .catch(() => {});
    }
    const after = await seen();
    if (after.frames === 0) {
      note(`no sparks; local actions seen: ${after.actions.join(', ') || 'none'}`);
      note(`no sparks; blows: ${after.log.join(' | ') || 'none'}`);
    }
    expect(after.frames, "a frame drew sparks within three of the duelist's blows").toBeGreaterThan(
      0,
    );
  };
}

const programs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __FCH_SHADERS__: { programs(): number } }).__FCH_SHADERS__.programs(),
  );
const fighters = (page: Page): Promise<Fighter[]> =>
  page.evaluate(() => {
    const s = (window as unknown as { __FCH_SESSION__: SessionHandle }).__FCH_SESSION__;
    const local = s.welcome.entityId;
    return Object.entries(s.mirror.toRecord()).map(([id, e]) => ({
      id: Number(id),
      kind: e.kind,
      local: Number(id) === local,
      teen: e.player?.appearance?.ageBand === 'TEEN',
      healthMax: e.combat?.healthMax ?? 0,
      action: e.combat?.action ?? 'NONE',
    }));
  });
/**
 * What the sim has said about one fighter, counted from its events as the session receives them
 * (`onEvents`). Counters and the tick only grow, so a check made once a frame cannot miss them,
 * however long a frame takes; a fighter's `combat.action` can start and end between two frames.
 */
interface SparTracker {
  /** `ATTACK_STARTED` events. */
  started: number;
  /** `ENTITY_STAGGERED` events. */
  staggered: number;
  /** The first sim tick at which the fighter is free again: its last attack or stagger is over. */
  busyUntil: number;
}
type SparWindow = { __FCH_SESSION__: SessionHandle; __FCH_SPAR_TRACK__: SparTracker };

/** Count `id`'s attacks and staggers from now on (`window.__FCH_SPAR_TRACK__`). */
function trackFighter(page: Page, id: number): Promise<void> {
  return page.evaluate(
    ({ id, tickMs }) => {
      const w = window as unknown as SparWindow;
      const s = w.__FCH_SESSION__;
      const t: SparTracker = { started: 0, staggered: 0, busyUntil: 0 };
      // Two ticks of slack: the events land with the snapshot of the tick they happened in.
      const until = (ms: number) => s.mirror.tick + Math.ceil(ms / tickMs) + 2;
      s.onEvents((events) => {
        for (const e of events) {
          if (e.entityId !== id) continue;
          if (e.type === 'ATTACK_STARTED') {
            t.started++;
            t.busyUntil = Math.max(t.busyUntil, until(e.windupMs + e.activeMs + e.recoveryMs));
          } else if (e.type === 'ENTITY_STAGGERED') {
            t.staggered++;
            t.busyUntil = Math.max(t.busyUntil, until(e.durationMs));
          }
        }
      });
      w.__FCH_SPAR_TRACK__ = t;
    },
    { id, tickMs: TICK_MS },
  );
}

/** A fighter's combat action as the client's mirror of the sim has it. */
const actionOf = (page: Page, id: number): Promise<string | undefined> =>
  page.evaluate(
    (id) => (window as unknown as SparWindow).__FCH_SESSION__.mirror.toRecord()[id]?.combat?.action,
    id,
  );

interface SessionHandle {
  welcome: { entityId: number };
  onEvents(
    listener: (
      events: readonly {
        type: string;
        entityId?: number;
        windupMs: number;
        activeMs: number;
        recoveryMs: number;
        durationMs: number;
      }[],
    ) => void,
  ): () => void;
  mirror: {
    tick: number;
    toRecord(): Record<
      string,
      {
        kind: string;
        player?: { appearance?: { ageBand?: string } };
        combat?: { healthMax: number; action: string };
      }
    >;
  };
}

/** Take `itemId` from the kit (`?kit=1`) into the hand, by the command the pack's own button sends. */
async function takeInHand(page: Page, itemId: string): Promise<void> {
  type Slots = ({ itemId: string; instanceId: string } | null)[];
  interface Kit {
    __FCH__: {
      game: {
        getState(): {
          inventory: { slots: Slots } | null;
          equipment: Record<string, { itemId: string } | null | undefined> | null;
        };
      };
    };
    __FCH_SESSION__: { transport: { sendIntent(intent: object): void } };
  }
  await page.waitForFunction(
    (id) =>
      (window as unknown as Kit).__FCH__.game
        .getState()
        .inventory?.slots.some((slot) => slot?.itemId === id),
    itemId,
  );
  await page.evaluate((id) => {
    const w = window as unknown as Kit;
    const held = w.__FCH__.game.getState().inventory!.slots.find((slot) => slot?.itemId === id)!;
    w.__FCH_SESSION__.transport.sendIntent({
      type: 'EQUIP',
      itemInstanceId: held.instanceId,
      slot: 'MAIN_HAND',
    });
  }, itemId);
  await page.waitForFunction(
    (id) => (window as unknown as Kit).__FCH__.game.getState().equipment?.MAIN_HAND?.itemId === id,
    itemId,
  );
}

/**
 * Beat `target` (just ahead) down with light or heavy blows. Each swing is paced by the sim, not the clock
 * (#241): the sim starts an attack on a fresh press while the fighter is free (a press during the last
 * swing's recovery is dropped once its input buffer runs out), and on a software renderer one frame can
 * take seconds, so fixed sleeps between taps waste most of them. Needs `trackFighter`.
 */
async function beatDown(page: Page, target: Fighter, blows: 'LIGHT' | 'HEAVY'): Promise<void> {
  const press = () => (blows === 'HEAVY' ? page.keyboard.down('KeyR') : page.mouse.down());
  const letGo = () => (blows === 'HEAVY' ? page.keyboard.up('KeyR') : page.mouse.up());
  // At most this many swings: three blows kill the target; the rest is slack for a press
  // the duelist's blows swallow with a stagger.
  for (let swing = 0; swing < 8; swing++) {
    // Free (by sim time), the counts so far, and whether the target is down: one round trip.
    const before = (await (
      await page.waitForFunction(
        (targetId) => {
          const w = window as unknown as SparWindow;
          const t = w.__FCH_SPAR_TRACK__;
          const s = w.__FCH_SESSION__;
          const down = s.mirror.toRecord()[targetId]?.combat?.action === 'DEFEATED';
          return s.mirror.tick >= t.busyUntil && { ...t, down };
        },
        target.id,
        { timeout: 20_000 },
      )
    ).jsonValue()) as SparTracker & { down: boolean };
    if (before.down) break;
    await press();
    // Held until the sim has taken the press: an attack, or a stagger that swallowed it.
    await page.waitForFunction(
      (b) => {
        const t = (window as unknown as SparWindow).__FCH_SPAR_TRACK__;
        return t.started > b.started || t.staggered > b.staggered;
      },
      before,
      { timeout: 20_000 },
    );
    await letGo();
  }
  // The last blow lands after its wind-up; DEFEATED stays, so a frame cannot miss it.
  await expect.poll(() => actionOf(page, target.id)).toBe('DEFEATED');
  note('the target is down');
}

// Also with the look trial (#353): in single player it skips the stand-in bodies, and the warm-up
// once skipped the wound cap and the hit particles with them.
for (const [look, search] of [
  ['', '/?spar=1&kit=1'],
  [', with the look trial', '/?spar=1&kit=1&look=trial'],
] as const) {
  test(`sparks on a block, blood and a severed part on the target, a fading teen; no compiles${look}`, async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const page = await openPlayer(browser, 'Spar', search);
    opened.push(page);
    // CI renders on SwiftShader, where the game skips the warm-up; this test checks it covers
    // every combat effect.
    await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
    await page.waitForFunction(() => '__FCH_COMBAT__' in window, null, { timeout: 60_000 });
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const start = await programs(page);
    note(`programs after loading: ${start}`);
    await lockPointer(page, { x: 0.5, y: 0.5 });

    // Bare fists take nothing off (the test after this one): what severs is a weapon.
    await takeInHand(page, 'item.stick');

    // Block the duelist's blows: sparks, no blood.
    const sparked = await watchSparks(page);
    await page.keyboard.down('KeyQ');
    await sparked();
    await page.keyboard.up('KeyQ');

    const fightersNow = await fighters(page);
    const target = fightersNow.find((f) => f.kind === 'ENEMY' && f.healthMax <= 20)!;
    const me = fightersNow.find((f) => f.local)!;
    expect(target).toBeDefined();
    await trackFighter(page, me.id);
    // Light ones: a heavy blow with the stick takes over 60 % of the target's health, and an arm with
    // it before the target is down. What is looked at here is the killing blow.
    await beatDown(page, target, 'LIGHT');
    expect((await stats(page))?.sprays, 'blood sprays from a hit').toBeGreaterThan(0);
    await expect.poll(async () => (await stats(page))?.pieces ?? 0).toBeGreaterThan(0);
    const handle = (id: number) =>
      page.evaluate((id) => {
        const c = (window as unknown as { __FCH_COMBAT__: CombatHandle }).__FCH_COMBAT__;
        return { treating: c.treating(id), opacity: c.opacity(id) };
      }, id);
    // A creature's graphic death: shown in full, never faded.
    await expect.poll(async () => (await handle(target.id)).treating).toBe('COLLAPSE');
    expect((await handle(target.id)).opacity).toBe(1);

    // A dodge, held until the sim has taken it: the last of what a fight draws (#310). Counted from
    // the sim's events: a dodge lasts 0.4 s, and one slow frame can span all of it.
    await page.evaluate((id) => {
      const w = window as unknown as SparWindow & { __FCH_DODGED__?: boolean };
      w.__FCH_SESSION__.onEvents((events) => {
        if (events.some((e) => e.type === 'DODGE_STARTED' && e.entityId === id)) {
          w.__FCH_DODGED__ = true;
        }
      });
    }, me.id);
    await expect(async () => {
      await page.keyboard.down('KeyX');
      try {
        await page.waitForFunction(() => '__FCH_DODGED__' in window, null, { timeout: 4_000 });
      } finally {
        await page.keyboard.up('KeyX');
      }
    }).toPass({ timeout: 40_000 });
    note('dodged');

    // The sparring teen goes down: a fade, no gore.
    const teen = (await fighters(page)).find((f) => f.teen && !f.local)!;
    expect(teen).toBeDefined();
    await expect
      .poll(async () => (await fighters(page)).find((f) => f.id === teen.id)?.action, {
        timeout: 40_000,
      })
      .toBe('DEFEATED');
    note('the teen is down');
    await expect.poll(async () => (await handle(teen.id)).treating).toBe('FADE');
    // Revivable, the teen fades only to 0.88 and stays a person (#296 round 12 reviews: a
    // teammate who can still be saved never fades to the dead body's 0.22).
    await expect.poll(async () => (await handle(teen.id)).opacity ?? 1).toBeLessThan(0.89);
    expect((await handle(teen.id)).opacity).toBeGreaterThanOrEqual(0.879);
    // Only the target lost a part: the teen's body was never cut.
    expect((await stats(page))?.pieces).toBe(1);

    note(`programs after the fight: ${await programs(page)}`);
    expect(await programs(page)).toBe(start);
  });
}

test('a target beaten down with bare fists bleeds and loses no part (#310)', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const page = await openPlayer(browser, 'Spar', '/?spar=1');
  opened.push(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => '__FCH_COMBAT__' in window, null, { timeout: 60_000 });
  await lockPointer(page, { x: 0.5, y: 0.5 });
  const fightersNow = await fighters(page);
  const target = fightersNow.find((f) => f.kind === 'ENEMY' && f.healthMax <= 20)!;
  expect(target).toBeDefined();
  await trackFighter(page, fightersNow.find((f) => f.local)!.id);
  await beatDown(page, target, 'HEAVY');
  expect((await stats(page))?.sprays, 'blood sprays from a hit').toBeGreaterThan(0);
  // (With a weapon the part comes off with the collapse: once that shows, none is still to come.)
  await expect
    .poll(() =>
      page.evaluate(
        (id) => (window as unknown as { __FCH_COMBAT__: CombatHandle }).__FCH_COMBAT__.treating(id),
        target.id,
      ),
    )
    .toBe('COLLAPSE');
  expect((await stats(page))?.pieces).toBe(0);
});
