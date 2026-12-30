import { PHASES, type Phase } from '@fch/protocol';
import type { DevCommand } from '../dev-commands';

/** `phase` prints the phase; `phase set NIGHT` jumps the day/night clock to that phase's start. */
export const phaseCommand: DevCommand = {
  name: 'phase',
  usage: `phase [set ${PHASES.join('|')}]`,
  summary: 'show the phase, or jump to the start of one',
  run(ctx, _eid, args) {
    if (args.length === 0) return { ok: true, text: `phase ${ctx.phase}` };
    const want = args[1]?.toUpperCase();
    if (args[0] !== 'set' || args.length !== 2 || !PHASES.includes(want as Phase)) {
      return { ok: false, text: `usage: ${this.usage}` };
    }
    ctx.skipToPhase(want as Phase);
    return { ok: true, text: `phase ${ctx.phase}` };
  },
};
