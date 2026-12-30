import type { DevCommand } from '../dev-commands';

/** `seed`: the world's seed and this game's loot seed. */
export const seedCommand: DevCommand = {
  name: 'seed',
  usage: 'seed',
  summary: "show the world's seed and the loot seed",
  run: (ctx) => ({ ok: true, text: `world ${ctx.seed} · loot ${ctx.lootSeed}` }),
};
