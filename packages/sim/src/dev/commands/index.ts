import type { DevCommand } from '../dev-commands';
import { helpCommand } from './help';
import { phaseCommand } from './phase';
import { seedCommand } from './seed';
import { tpCommand } from './tp';

/**
 * The commands every game's console starts with (#30). A system with its own commands registers
 * them on `sim.devCommands` instead of growing this list.
 */
export const BUILT_IN_DEV_COMMANDS: readonly DevCommand[] = [
  helpCommand,
  phaseCommand,
  seedCommand,
  tpCommand,
];
