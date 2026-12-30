import { loadGameContent } from '@fch/content';
import type { Intent, SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import type { DevCommand } from '../src/dev/dev-commands';
import { createSim } from '../src/sim';
import { ringOneWorld } from './ring-one-world';

/**
 * #30: the developer console. A command is a `DEV_COMMAND` intent the authority runs only in a
 * game started in dev mode; its answer is a private `DEV_OUTPUT` for the player who typed it.
 */
const content = loadGameContent();

function setup(devMode: boolean, world = false) {
  const sim = createSim({
    seed: 'dev-console',
    lootSeed: 'dev-loot',
    mode: 'MULTIPLAYER',
    content,
    devMode,
    ...(world ? { world: ringOneWorld(content, 'dev-console') } : {}),
  });
  sim.addPlayer('p1', { displayName: 'P1' });
  sim.addPlayer('p2', { displayName: 'P2' });
  sim.events.drain();
  const run = (line: string, who = 'p1') => {
    const [name = '', ...args] = line.split(' ');
    return sim.handleIntent(who, { type: 'DEV_COMMAND', name, args } as Intent);
  };
  const output = () =>
    sim.events
      .drain()
      .filter((e): e is Extract<SimEvent, { type: 'DEV_OUTPUT' }> => e.type === 'DEV_OUTPUT');
  return { sim, run, output };
}

describe('dev console (#30)', () => {
  it('refuses every command in a game not started in dev mode, and changes nothing', () => {
    const { sim, run, output } = setup(false);
    expect(run('phase set NIGHT')).toEqual({ ok: false, reason: 'DEV_MODE_OFF' });
    expect(run('seed')).toEqual({ ok: false, reason: 'DEV_MODE_OFF' });
    expect(sim.phase).toBe('DAY');
    expect(output()).toEqual([]);
  });

  it('jumps the phase on `phase set`, announced as the clock does, answered to the typist alone', () => {
    const { sim, run } = setup(true);
    expect(run('phase set night')).toEqual({ ok: true });
    expect(sim.phase).toBe('NIGHT');
    const events = sim.events.drain();
    expect(events.filter((e) => e.type === 'PHASE_CHANGED').length).toBeGreaterThan(0);
    const out = events.filter((e) => e.type === 'DEV_OUTPUT');
    expect(out).toEqual([
      expect.objectContaining({
        command: 'phase set night',
        ok: true,
        text: 'phase NIGHT',
        audience: 'p1',
      }),
    ]);
  });

  it('prints the seeds', () => {
    const { run, output } = setup(true);
    expect(run('seed')).toEqual({ ok: true });
    expect(output()[0]?.text).toBe('world dev-console · loot dev-loot');
  });

  it('moves only the player who typed `tp`, onto the ground', () => {
    const { sim, run, output } = setup(true, true);
    const before = sim.getPlayerMotion('p2')!;
    expect(run('tp 12 -7')).toEqual({ ok: true });
    const p1 = sim.getPlayerMotion('p1')!;
    expect(p1.x).toBe(12);
    expect(p1.z).toBe(-7);
    expect(output()[0]?.text).toMatch(/^at 12\.0 -?\d+\.\d -7\.0$/);
    // Standing still there a moment later: on the ground, not falling through it.
    for (let i = 0; i < 20; i++) sim.tickOnce();
    const settled = sim.getPlayerMotion('p1')!;
    expect(Math.abs(settled.x - 12)).toBeLessThan(0.05);
    expect(Math.abs(settled.y - p1.y)).toBeLessThan(0.5);
    expect(sim.getPlayerMotion('p2')!.x).toBeCloseTo(before.x, 1);
  });

  it('answers bad arguments and unknown commands with how to use them', () => {
    const { sim, run, output } = setup(true, true);
    expect(run('tp 1')).toEqual({ ok: false, reason: 'BAD_ARGS' });
    expect(run('tp 1e9 0')).toEqual({ ok: false, reason: 'BAD_ARGS' });
    expect(run('phase set NOON')).toEqual({ ok: false, reason: 'BAD_ARGS' });
    expect(run('fly')).toEqual({ ok: false, reason: 'UNKNOWN_COMMAND' });
    expect(output().map((e) => [e.ok, e.text])).toEqual([
      [false, 'usage: tp <x> <z>'],
      [false, '(1000000000, 0) is outside the world'],
      [false, 'usage: phase [set DAY|DUSK|NIGHT|DAWN]'],
      [false, 'unknown command "fly" (try help)'],
    ]);
    expect(sim.phase).toBe('DAY');
  });

  it('refuses a malformed payload from an untrusted client', () => {
    const { sim } = setup(true);
    for (const bad of [
      { type: 'DEV_COMMAND', name: '__proto__', args: [] },
      { type: 'DEV_COMMAND', name: 'seed' },
      { type: 'DEV_COMMAND', name: 'seed', args: [7] },
    ]) {
      expect(sim.handleIntent('p1', bad as unknown as Intent)).toEqual({
        ok: false,
        reason: 'BAD_ARGS',
      });
    }
  });

  it('runs a command a system registers, listed by help', () => {
    const { sim, run, output } = setup(true);
    const echo: DevCommand = {
      name: 'echo',
      usage: 'echo <words>',
      summary: 'say the words back',
      run: (_ctx, _eid, args) => ({ ok: true, text: args.join(' ') }),
    };
    sim.devCommands.register(echo);
    expect(() => sim.devCommands.register(echo)).toThrow(/registered twice/);
    expect(run('echo hello there')).toEqual({ ok: true });
    expect(output()[0]?.text).toBe('hello there');
    expect(run('help')).toEqual({ ok: true });
    const help = output()[0]?.text.split('\n') ?? [];
    expect(help.map((l) => l.split(' ')[0])).toEqual(['echo', 'help', 'phase', 'seed', 'tp']);
  });
});
