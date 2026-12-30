import type { DevCommand } from '../dev-commands';

/** `tp <x> <z>`: put the player who typed it on the ground at (x, z). */
export const tpCommand: DevCommand = {
  name: 'tp',
  usage: 'tp <x> <z>',
  summary: 'move yourself to a point on the ground',
  run(ctx, eid, args) {
    const [x, z] = args.map(Number);
    if (args.length !== 2 || !Number.isFinite(x) || !Number.isFinite(z)) {
      return { ok: false, text: `usage: ${this.usage}` };
    }
    if (!ctx.teleport(eid, x as number, z as number)) {
      return { ok: false, text: `(${x}, ${z}) is outside the world` };
    }
    const p = ctx.position(eid);
    return {
      ok: true,
      text: p ? `at ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)}` : 'moved',
    };
  },
};
