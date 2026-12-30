import type { DevCommand } from '../dev-commands';

/** `help`: every command with its usage and what it does. */
export const helpCommand: DevCommand = {
  name: 'help',
  usage: 'help',
  summary: 'list the commands',
  run: (ctx) => ({
    ok: true,
    text: ctx
      .commands()
      .map((c) => `${c.usage} — ${c.summary}`)
      .join('\n'),
  }),
};
