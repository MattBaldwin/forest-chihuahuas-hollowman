import type { Phase, SimEvent } from '@fch/protocol';
import { sanitizeDevCommand } from '@fch/protocol';
import type { IntentHandlers, IntentOutcome } from '../intents';

/**
 * The developer console's commands (#30). A command is data plus a `run`: it reads and changes
 * the game only through `DevContext`, so it works the same on the server and in the
 * single-player worker. Systems add their own with `DevCommandRegistry.register` (one file per
 * command); the console never special-cases one.
 */
export interface DevCommand {
  /** What is typed first: lowercase letters, digits and dashes (`DEV_COMMAND_NAME`). */
  readonly name: string;
  /** How to call it, for `help` (`tp <x> <z>`). */
  readonly usage: string;
  /** One line on what it does, for `help`. */
  readonly summary: string;
  run(ctx: DevContext, eid: number, args: readonly string[]): DevReply;
}

/** A command's answer: printed in the console of the player who typed it. */
export type DevReply = { ok: true; text: string } | { ok: false; text: string };

/** What a dev command may read and do. Built by `createSim` over its own state. */
export interface DevContext {
  readonly tick: number;
  /** The world's seed and this game's loot seed. */
  readonly seed: string | number;
  readonly lootSeed: string | number;
  readonly phase: Phase;
  /** Jump the day/night clock to the start of `phase` (as `Sim.skipToPhase`). */
  skipToPhase(phase: Phase): void;
  /** Where the entity stands, or null when it has no position. */
  position(eid: number): { x: number; y: number; z: number } | null;
  /** Put a player at (x, z) on the ground, standing still. False when (x, z) is outside the world. */
  teleport(eid: number, x: number, z: number): boolean;
  /** The id of the zone at (x, z), or null without a world. */
  zoneAt(x: number, z: number): string | null;
  /** Every registered command, by name (for `help`). */
  commands(): readonly DevCommand[];
}

/** The console's commands by name. Names are unique: registering one twice is a mistake. */
export class DevCommandRegistry {
  private readonly byName = new Map<string, DevCommand>();

  constructor(commands: readonly DevCommand[] = []) {
    for (const c of commands) this.register(c);
  }

  register(command: DevCommand): void {
    if (this.byName.has(command.name)) {
      throw new Error(`dev command "${command.name}" is registered twice`);
    }
    this.byName.set(command.name, command);
  }

  get(name: string): DevCommand | undefined {
    return this.byName.get(name);
  }

  list(): DevCommand[] {
    return [...this.byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  }
}

export interface DevConsoleOptions {
  /** The game was started in dev mode. Otherwise every command is refused (`DEV_MODE_OFF`). */
  devMode: boolean;
  registry: DevCommandRegistry;
  context: () => DevContext;
  /** The player id of a player entity (the answer's audience). */
  playerIdOf: (eid: number) => string | undefined;
  emit: (event: SimEvent) => void;
  tick: () => number;
}

/**
 * The `DEV_COMMAND` intent: refused outside dev mode, else the named command runs and its
 * answer goes back to the player alone as `DEV_OUTPUT`.
 */
export function devConsoleIntents(o: DevConsoleOptions): IntentHandlers {
  return {
    DEV_COMMAND: (eid, intent): IntentOutcome => {
      if (!o.devMode) return { ok: false, reason: 'DEV_MODE_OFF' };
      const cmd = sanitizeDevCommand(intent);
      if (!cmd) return { ok: false, reason: 'BAD_ARGS' };
      const line = [cmd.name, ...cmd.args].join(' ');
      const say = (ok: boolean, text: string) => {
        const audience = o.playerIdOf(eid);
        o.emit({
          type: 'DEV_OUTPUT',
          tick: o.tick(),
          command: line,
          ok,
          text,
          ...(audience === undefined ? {} : { audience }),
        });
      };
      const command = o.registry.get(cmd.name);
      if (!command) {
        say(false, `unknown command "${cmd.name}" (try help)`);
        return { ok: false, reason: 'UNKNOWN_COMMAND' };
      }
      const reply = command.run(o.context(), eid, cmd.args);
      say(reply.ok, reply.text);
      return reply.ok ? { ok: true } : { ok: false, reason: 'BAD_ARGS' };
    },
  };
}
