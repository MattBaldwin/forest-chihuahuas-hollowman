/**
 * A whole fight without a browser (#310): the single-player authority with its real enemies, the
 * session, prediction and touch input, the real bodies and the combat presenter, joined as the game
 * scene joins them. For tests that ask what a viewer sees, frame by frame.
 */
import { combatFeedbackFor, type ContentRegistry } from '@fch/content';
import {
  type Appearance,
  DEFAULT_APPEARANCE,
  type EntityId,
  type EventsMessage,
  INPUT_BUTTON,
  type ServerMessage,
  type SnapshotMessage,
  TICK_MS,
  type WelcomeMessage,
} from '@fch/protocol';
import { createSim, FLAT_GROUND, initSim, Predictor } from '@fch/sim';
import { Group, Object3D, PerspectiveCamera, Vector3 } from 'three';
import { FlashlightHold } from '../../src/characters/flashlight-hold';
import { gripFrame } from '../../src/characters/grip';
import { PlayerView } from '../../src/characters/player-view';
import { HOLLOWED_STAND_IN } from '../../src/characters/stand-ins';
import { CombatPresenter } from '../../src/combat-fx/combat-presenter';
import { DrawnFighter, GoreLookup } from '../../src/combat-fx/fighters';
import { type AimTarget, aimStrike, runsIn, PLAYER_HEIGHT } from '../../src/combat-fx/swing-aim';
import { seversWith, strikeFor, swingFor } from '../../src/combat-fx/swing-for';
import { gameContent } from '../../src/content';
import { createFlashlightModel } from '../../src/engine/lighting/flashlight-model';
import { TickClock } from '../../src/engine/tick-clock';
import { PlayerInput } from '../../src/input/player-input';
import { touchMeleeAssist } from '../../src/input/touch/assist-source';
import type { Trunk } from '../../src/characters/arm-stop';
import { attackStep } from '../../src/net/attack-step';
import { dodgePast } from '../../src/net/dodge-past';
import { GameSession } from '../../src/net/game-session';
import { LocalGameHost } from '../../src/net/local-host';
import { SnapshotReceiver } from '../../src/net/snapshot-receiver';
import type { GameTransport } from '../../src/net/transport';
import { EntityDrawer } from '../../src/scenes/entity-drawer';
import { gameStore } from '../../src/state/game-store';
import { playedContent } from './tuning';
import { loadRealRig } from './real-rig';
import { trialRigs } from './trial-rigs';
import { standOn } from '../../src/scenes/look-trial/footing';
import { NewPeople } from '../../src/scenes/look-trial/people';

export interface Stage {
  /** Where the enemies stand (m ahead of the player, and to the right). */
  foes: { ahead: number; right: number }[];
  foe?: string;
  /** The target's: how hard a hit reads, and how long its pause is, goes by it. */
  health?: number;
  appearance?: Appearance;
  weapon?: string | null;
  fps?: number;
  /** Blows turn to whoever is at hand, as they do for a thumb in the game (`touchMeleeAssist`). */
  assist?: boolean;
  /** Content for the sim alone (the game's otherwise), e.g. an enemy at another pace. */
  simContent?: ContentRegistry;
  /**
   * The player's light, switched on right after spawn as these fights were made (the default), or
   * left as the game starts it (`false`: off, by day, since #397).
   */
  light?: boolean;
  /** Both as the game draws them in the look trial: their own sculpts on the same bones. */
  trial?: boolean;
  /**
   * The flashlight in the left hand and what is held in the right, as the game puts them there: what lets an
   * arm hang goes by them. Without them a bare left wrist turned by half a circle, which nobody ever saw.
   */
  hands?: boolean;
  /** How high the ground is as drawn (m; the rules' own is level). */
  ground?: (x: number, z: number) => number;
}

export interface Seen {
  readonly id: EntityId;
  readonly kind: string;
  readonly view: PlayerView;
  readonly action: string;
}

const LATENCY_MS = 8;
/** How far what is held reaches past the fist, where that is not a stick's (m). */
const LENGTHS: Readonly<Record<string, number>> = { 'item.rock': 0.1 };

/** What is held, in the fist as `HeldItem` puts it there: a line from the middle of the grip to its end. */
function inFist(view: PlayerView, weapon: string): Object3D {
  const grip = gripFrame(view.character!.body)!;
  const held = new Group();
  held.name = 'held-item';
  held.position.copy(grip.point);
  held.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), grip.axis);
  const hand = view.character!.body.getObjectByName('HandR')!;
  hand.updateWorldMatrix(true, false);
  held.scale.setScalar(1 / hand.getWorldScale(new Vector3()).y);
  const end = new Object3D();
  end.name = 'held-end';
  end.position.y = LENGTHS[weapon] ?? 0.61;
  held.add(end);
  return held;
}

export async function fightStage(stage: Stage) {
  const {
    foes,
    foe,
    appearance = DEFAULT_APPEARANCE,
    weapon = 'item.stick',
    fps = 30,
    assist = false,
    simContent = playedContent(),
    light = true,
    trial = false,
    hands = false,
    ground = () => 0,
    health = 1000,
  } = stage;
  const bodies = {
    MASCULINE: await loadRealRig('MASCULINE'),
    FEMININE: await loadRealRig('FEMININE'),
  };
  const { rigs, theirs } = trial ? trialRigs(bodies) : { rigs: bodies, theirs: bodies };
  const content = gameContent();
  let now = 0;
  if (trial) standOn(ground);
  const snapshots = new Set<(m: SnapshotMessage) => void>();
  const events = new Set<(m: EventsMessage) => void>();
  let welcome: WelcomeMessage | null = null;
  let toHost: { at: number; run: () => void }[] = [];
  let toPage: { at: number; message: ServerMessage }[] = [];
  const host = new LocalGameHost(
    {
      seed: 'fight',
      lootSeed: 'fight',
      displayName: 'P',
      appearance,
      staticWorld: FLAT_GROUND,
      ...(weapon ? { starterKit: [{ itemId: weapon, count: 1 }] } : {}),
      sparring: {
        targetHealth: health,
        targetAhead: foes[0]!.ahead,
        others: foes.slice(1),
        ...(foe ? { foe } : {}),
      },
    },
    (message) => toPage.push({ at: now + LATENCY_MS, message }),
    () => now,
  );
  const receiver = new SnapshotReceiver(() => {});
  const send = (run: () => void) => toHost.push({ at: now + LATENCY_MS, run });
  const never = () => () => {};
  const transport: GameTransport = {
    connect: async () => {
      const create: typeof createSim = simContent
        ? (options) => createSim({ content: simContent, ...options })
        : createSim;
      await host.start({ initSim, createSim: create }, false);
      pump(Infinity);
      return welcome!;
    },
    sendInput: (commands) => {
      const ackTick = receiver.takeAck();
      const copy = structuredClone(commands) as typeof commands;
      send(() =>
        host.receive({
          type: 'INPUT',
          commands: [...copy],
          ...(ackTick === undefined ? {} : { ackTick }),
        }),
      );
    },
    sendIntent: (intent) => {
      host.receive({ type: 'INTENT', requestId: 1, intent });
      return 1;
    },
    requestResync: () => send(() => host.receive({ type: 'RESYNC' })),
    onSnapshot: (h) => (snapshots.add(h), () => snapshots.delete(h)),
    onEvent: (h) => (events.add(h), () => events.delete(h)),
    onIntentResult: never,
    onLobby: never,
    onConnectionChange: never,
    onDisconnect: never,
    disconnect: () => host.stop(),
  };
  function pump(until: number) {
    const due = toPage.filter((m) => m.at <= until);
    toPage = toPage.filter((m) => m.at > until);
    for (const { message: m } of due) {
      if (m.type === 'WELCOME') welcome = m;
      else if (m.type === 'ROSTER') receiver.roster(m);
      else if (m.type === 'MOTION') receiver.exactMotion(m);
      else if (m.type === 'EVENTS') for (const h of events) h(m);
      else if (m.type === 'SNAPSHOT') {
        const s = receiver.snapshot(m.bytes);
        if (s) for (const h of snapshots) h(s);
      }
    }
  }
  const session = new GameSession(transport, { interpolationDelayMs: TICK_MS, now: () => now });
  const drawer = new EntityDrawer<PlayerView>();
  const fighters = new Map<EntityId, DrawnFighter>();
  const gores = new GoreLookup(content);
  const presenter = new CombatPresenter({
    fighter: (id) => fighters.get(id) ?? null,
    fighterIds: () => fighters.keys(),
    localId: () => session.welcome?.entityId,
    groundAt: () => 0,
    settings: () => ({ reduceGore: false, impactEffects: 'FULL', reducedMotion: false }),
    feedback: combatFeedbackFor(content),
    swingFor: (move, step) => swingFor(content, move, step),
    seversWith: (move) => seversWith(content, move),
    strikeFor: (e) => strikeFor(content, e),
    random: () => 0.5,
  });
  const foesOf = (id: EntityId): (AimTarget & { id: EntityId; trunk: Trunk | null })[] => {
    const kind = session.mirror.get(id)?.kind;
    let behind = false;
    return [...fighters.values()].flatMap((f) => {
      behind ||= f.id === id;
      const e = session.mirror.get(f.id);
      if (f.id === id || e?.kind === kind) return [];
      if (f.defeated && fighters.get(id)?.character?.strikesAt !== f.id) return [];
      const { x, y, z } = f.root.position;
      const { radius, height } = e?.combat?.body ?? {};
      const reeling = e?.combat?.action === 'STAGGER';
      const trunk = f.character?.trunk ?? null;
      const at = { x: 0, y: 0, z: 0, yaw: 0 };
      const truth = f.id === session.welcome?.entityId ? session.transformInto(f.id, at) : null;
      const own = id === session.welcome?.entityId ? fighters.get(id)! : null;
      const mine = own?.root.position;
      const soon =
        mine && runsIn(mine, e?.transform, e?.velocity, { x: 0, z: 0 }, own?.character?.windsUp);
      const velocity = e?.velocity;
      return [
        {
          id: f.id,
          x,
          y,
          z,
          radius,
          height,
          reeling,
          trunk,
          velocity,
          behind,
          truth: truth ?? soon,
        },
      ];
    });
  };
  const torches = new Map<EntityId, { torch: FlashlightHold; view: PlayerView }>();
  const [aim, lens, beam] = [new Vector3(), new Vector3(), new Vector3()];
  const sync = () => {
    for (const id of session.mirror.ids()) {
      const e = session.mirror.get(id)!;
      if (drawer.has(id) || (e.kind !== 'PLAYER' && !e.combat)) continue;
      const view = new PlayerView(e.kind === 'PLAYER' ? rigs : theirs);
      view.groundAt = ground;
      if (trial) NewPeople.follow(view);
      view.bodiesNear = () => foesOf(id);
      view.swingAim = (strike, closing, keep) =>
        aimStrike(
          strike,
          view.root.position,
          view.root.rotation.y,
          foesOf(id),
          session.mirror.get(id)?.combat?.body?.height,
          closing,
          keep,
        );
      view.setAppearance(e.kind === 'PLAYER' ? appearance : HOLLOWED_STAND_IN);
      if (e.kind !== 'PLAYER' && e.combat?.body)
        view.root.scale.setScalar(e.combat.body.height / PLAYER_HEIGHT);
      if (e.kind !== 'PLAYER') view.character?.useClaws();
      if (e.kind === 'PLAYER' && weapon) view.character?.setWeaponLength(LENGTHS[weapon] ?? 0.61);
      drawer.add(id, view);
      if (hands && e.kind === 'PLAYER') {
        const torch = new FlashlightHold(createFlashlightModel(8));
        torch.bind(view.character!.body, 'L');
        torches.set(id, { torch, view });
        if (weapon) view.character!.body.getObjectByName('HandR')!.add(inFist(view, weapon));
      }
      fighters.set(id, new DrawnFighter(id, view, (i) => session.mirror.get(i), gores));
    }
  };
  session.onEvents((e) => presenter.handle(e));
  session.enablePrediction((spawn) => new Predictor({ staticWorld: FLAT_GROUND }, spawn));
  await session.start();
  transport.sendIntent({ type: 'TOGGLE_FLASHLIGHT', on: light });
  const input = new PlayerInput(
    Object.assign(new EventTarget(), {
      ownerDocument: Object.assign(new EventTarget(), { defaultView: new EventTarget() }),
    }) as unknown as HTMLElement,
    () => ({ mouseSensitivity: 1, invertY: false }),
    () => {},
    {
      swingAhead: () => session.prediction?.swingAhead ?? false,
      meleeAssist: (yaw, stick) =>
        assist
          ? touchMeleeAssist(yaw, session.prediction?.stepReach, stick, session.prediction?.blowYaw)
          : Number.NaN,
      dodgedYaw: () => Number.NaN,
    },
  );
  const clock = new TickClock(20);
  const camera = new PerspectiveCamera();
  const dt = 1 / fps;
  let before = 0;
  let frame = 0;

  /** One frame of the game. */
  const step = () => {
    now += dt * 1000;
    const due = toHost.filter((m) => m.at <= now);
    toHost = toHost.filter((m) => m.at > now);
    for (const m of due) m.run();
    host.update();
    pump(now);
    session.reconcilePending();
    sync();
    const me = session.welcome!.entityId;
    for (let i = clock.advance(dt); i > 0; i--) {
      const cmd = input.sample(session.mirror.tick + 1);
      if (session.prediction) {
        const near = foesOf(me);
        const by = attackStep(session.prediction, cmd, near);
        if (by > 0) cmd.step = by;
        const dodge = (cmd.buttons & ~before & INPUT_BUTTON.DODGE) !== 0;
        const bent = dodgePast(session.prediction, cmd, dodge, near, 1);
        if (dodge) input.dodged(bent ?? 0);
      }
      before = cmd.buttons;
      session.sendInput(cmd);
    }
    session.prediction?.press(input.pending, input.pendingYaw);
    drawer.draw(session, clock.alpha, dt);
    for (const [id, { torch, view }] of torches) {
      const { player } = session.mirror.get(id) ?? {};
      const yaw = view.root.rotation.y;
      aim.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      const loose = view.character?.freesLightArm ?? 0;
      torch.update(aim, yaw, player?.light?.on === true, dt, lens, beam, loose);
    }
    presenter.update(dt, camera);
    for (const f of fighters.values()) f.root.updateMatrixWorld(true);
    frame++;
  };
  if (weapon) {
    const slots = gameStore.getState().inventory?.slots ?? [];
    const held = slots.find((s) => s?.itemId === weapon);
    if (held)
      transport.sendIntent({ type: 'EQUIP', itemInstanceId: held.instanceId, slot: 'MAIN_HAND' });
  }
  for (let i = 0; i < fps; i++) step();
  frame = 0;
  return {
    input,
    step,
    session,
    presenter,
    get t() {
      return frame / fps;
    },
    get me() {
      return session.welcome!.entityId;
    },
    seen: (): Seen[] =>
      [...fighters.values()].map((f) => {
        const e = session.mirror.get(f.id)!;
        const mine = f.id === session.welcome!.entityId ? session.prediction?.state : undefined;
        const action = mine?.combat.action ?? e.combat?.action ?? 'NONE';
        return { id: f.id, kind: e.kind, view: drawer.get(f.id)!, action };
      }),
    dispose() {
      session.stop();
      drawer.clear((v) => v.dispose());
      presenter.dispose();
    },
  };
}
