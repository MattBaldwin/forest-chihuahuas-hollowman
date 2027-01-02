import {
  INPUT_BUTTON,
  SERVER_TICK_HZ,
  TICK_MS,
  isInteractionTarget,
  sameTarget,
  type InteractionOutcome,
  type InteractionRefusal,
  type InteractionTarget,
  type InteractionTargetKind,
} from '@fch/protocol';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { InteractionConfig } from './config';

/** Where a target stands, and how big it is (its reach is measured from its edge). */
export interface TargetPlace {
  x: number;
  y: number;
  z: number;
  radius: number;
  /**
   * Used facing any way: a craft at a station the player stands at (#362), where the screen, not
   * the view, picked it; a downed teammate, a pack on the ground or a resource node within reach (#397).
   */
  anyFacing?: boolean;
}

export type BeginResult = { ok: true; seconds: number } | { ok: false; reason: InteractionRefusal };

/**
 * One kind of thing players can interact with (resource nodes, world items; later containers,
 * revives, structures, recruitment). The interaction runtime owns everything they share (look-at,
 * reach, the channel, interruptions, events); a provider only answers for its own targets.
 * Providers never look at content IDs: their rules come from their content's data.
 */
export interface InteractionProvider {
  readonly kind: InteractionTargetKind;
  /** Where target `id` is, or null if there is no such target. */
  locate(id: number): TargetPlace | null;
  /** Whether `eid` may start on target `id` now, and how many seconds the channel takes. */
  begin(eid: number, id: number): BeginResult;
  /** Mid-channel: null while the target can still be finished, else why not. */
  blocked(id: number): InteractionRefusal | null;
  /** The channel ran its full time: do the thing (grant items, open the container, ...). */
  complete(eid: number, id: number): void;
  /** Once per tick before channels advance (respawns and other upkeep). */
  update?(tick: number): void;
}

/** A player's channel in progress. */
export interface Channel {
  target: InteractionTarget;
  startTick: number;
  /** The tick on which it completes. */
  endTick: number;
  /** Health when it began: losing any interrupts it. */
  health: number;
}

export interface InteractionDeps {
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly config: InteractionConfig;
}

export interface InteractionRuntime {
  /** Add a provider for one target kind (one per kind). */
  register(provider: InteractionProvider): void;
  /** Validate and start a channel (the `BEGIN_INTERACTION` intent). */
  begin(eid: number, target: InteractionTarget): IntentOutcome;
  /** Stop `eid`'s channel, if any, as `CANCELLED`. */
  cancel(eid: number): void;
  /** Drop `eid`'s channel without an event (the entity is leaving the sim). */
  forget(eid: number): void;
  /** A copy of `eid`'s channel, or undefined. */
  channelOf(eid: number): Channel | undefined;
  /** Whether `eid` is close enough to `at` to begin a channel there (the rule `begin` uses). */
  inReach(eid: number, at: TargetPlace): boolean;
  /** Run providers' upkeep, then advance, interrupt or complete every channel. */
  update(tick: number): void;
  readonly intents: IntentHandlers;
}

const refuse = (reason: InteractionRefusal): IntentOutcome => ({ ok: false, reason });

/**
 * The generic interaction channel (#34): look at a target, press the prompt, channel for its
 * time, interruptible. Every rule that does not depend on what the target is lives here.
 */
export function createInteractions(deps: InteractionDeps): InteractionRuntime {
  const { c, events, config } = deps;
  const providers = new Map<InteractionTargetKind, InteractionProvider>();
  const channels = new Map<number, Channel>();

  const free = (eid: number): boolean =>
    (c.Combat.state[eid]?.action ?? 'NONE') === 'NONE' && (c.Health.current[eid] ?? 1) > 0;

  /** Horizontal distance from `eid` to the target's edge. */
  const gap = (eid: number, at: TargetPlace): number =>
    Math.hypot((c.Transform.x[eid] ?? 0) - at.x, (c.Transform.z[eid] ?? 0) - at.z) - at.radius;

  function facing(eid: number, at: TargetPlace): boolean {
    const dx = at.x - (c.Transform.x[eid] ?? 0);
    const dz = at.z - (c.Transform.z[eid] ?? 0);
    const d = Math.hypot(dx, dz);
    if (d <= config.facingFreeDistance) return true;
    const yaw = c.Look.yaw[eid] ?? c.Transform.yaw[eid] ?? 0;
    // Forward is (−sin yaw, −cos yaw), as for movement.
    const cos = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d;
    return cos >= Math.cos(config.facingHalfAngle);
  }

  /**
   * A channel turns the body (never the look) to its target (#397), so a thing worked facing any
   * way is worked face on. Standing still keeps the body's facing, so it stays turned.
   */
  function turnTo(eid: number, at: TargetPlace): void {
    const dx = at.x - (c.Transform.x[eid] ?? 0);
    const dz = at.z - (c.Transform.z[eid] ?? 0);
    if (Math.hypot(dx, dz) < 1e-3) return;
    // Forward is (−sin yaw, −cos yaw).
    c.Transform.yaw[eid] = Math.atan2(-dx, -dz);
  }

  function end(
    eid: number,
    channel: Channel,
    outcome: InteractionOutcome,
    reason?: InteractionRefusal,
  ): void {
    channels.delete(eid);
    events.emit({
      type: 'INTERACTION_ENDED',
      tick: deps.tick(),
      entityId: eid,
      target: { ...channel.target },
      outcome,
      ...(reason ? { reason } : {}),
    });
  }

  /** Why `eid`'s channel cannot go on this tick, or null. */
  function interruption(eid: number, channel: Channel): InteractionRefusal | null {
    if (c.Player.playerId[eid] !== undefined && c.Player.connected[eid] !== true) {
      return 'DISCONNECTED';
    }
    if ((c.Health.current[eid] ?? channel.health) < channel.health) return 'DAMAGED';
    if (!free(eid)) return 'OCCUPIED';
    const cmd = c.PlayerInput.current[eid];
    if (
      cmd &&
      (Math.hypot(cmd.moveX, cmd.moveY) > config.moveInterrupt ||
        (cmd.buttons & INPUT_BUTTON.JUMP) !== 0)
    ) {
      return 'MOVED';
    }
    const provider = providers.get(channel.target.kind);
    const at = provider?.locate(channel.target.id);
    if (!provider || !at) return 'NO_TARGET';
    if (gap(eid, at) > config.reach + config.reachSlack) return 'OUT_OF_RANGE';
    return provider.blocked(channel.target.id);
  }

  function begin(eid: number, target: InteractionTarget): IntentOutcome {
    if (!isInteractionTarget(target)) return refuse('INVALID_INTENT');
    const provider = providers.get(target.kind);
    const at = provider?.locate(target.id);
    if (!provider || !at) return refuse('NO_TARGET');
    const current = channels.get(eid);
    if (current && sameTarget(current.target, target)) return refuse('BUSY');
    if (!free(eid)) return refuse('OCCUPIED');
    if (gap(eid, at) > config.reach) return refuse('OUT_OF_RANGE');
    if (!at.anyFacing && !facing(eid, at)) return refuse('NOT_FACING');
    const result = provider.begin(eid, target.id);
    if (!result.ok) return refuse(result.reason);
    // Starting something else gives up what the player was doing.
    if (current) end(eid, current, 'CANCELLED');
    const ticks = Math.max(1, Math.ceil(result.seconds * SERVER_TICK_HZ - 1e-9));
    const tick = deps.tick();
    const channel: Channel = {
      target: { kind: target.kind, id: target.id },
      startTick: tick,
      endTick: tick + ticks,
      health: c.Health.current[eid] ?? 0,
    };
    channels.set(eid, channel);
    turnTo(eid, at);
    events.emit({
      type: 'INTERACTION_STARTED',
      tick,
      entityId: eid,
      target: { ...channel.target },
      durationMs: ticks * TICK_MS,
    });
    return { ok: true };
  }

  const runtime: InteractionRuntime = {
    register(provider) {
      if (providers.has(provider.kind)) {
        throw new Error(`An interaction provider for ${provider.kind} is already registered`);
      }
      providers.set(provider.kind, provider);
    },
    begin,
    cancel(eid) {
      const channel = channels.get(eid);
      if (channel) end(eid, channel, 'CANCELLED');
    },
    forget(eid) {
      channels.delete(eid);
    },
    inReach: (eid, at) => gap(eid, at) <= config.reach,
    channelOf(eid) {
      const channel = channels.get(eid);
      return channel && { ...channel, target: { ...channel.target } };
    },
    update(tick) {
      for (const provider of providers.values()) provider.update?.(tick);
      if (channels.size === 0) return;
      // Entity order, so two players finishing on the same node on the same tick always
      // resolve the same way.
      for (const eid of [...channels.keys()].sort((a, b) => a - b)) {
        const channel = channels.get(eid);
        if (!channel) continue;
        const why = interruption(eid, channel);
        if (why) {
          end(eid, channel, 'INTERRUPTED', why);
          continue;
        }
        if (tick < channel.endTick) continue;
        const provider = providers.get(channel.target.kind) as InteractionProvider;
        channels.delete(eid);
        provider.complete(eid, channel.target.id);
        end(eid, channel, 'COMPLETED');
      }
    },
    intents: {
      BEGIN_INTERACTION: (eid, intent) => begin(eid, intent.target),
      CANCEL_INTERACTION: (eid) => {
        runtime.cancel(eid);
        return { ok: true };
      },
    },
  };
  return runtime;
}
