import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import StartScenarioType, { checkStartScenarios } from '../src/types/start-scenario';

const content = loadGameContent();

/** A scenario as the rule reads it, from a few fields. */
const scenario = (over: {
  level?: number;
  xp?: number;
  equipped?: string[];
  description?: string;
  crew?: string[];
}) => ({
  id: 'start-scenario.test',
  description: over.description ?? 'One line.',
  player: { level: over.level ?? 1, ...(over.xp === undefined ? {} : { xp: over.xp }) },
  equipped: over.equipped ?? [],
  crew: (over.crew ?? []).map((name) => ({ name })),
});
const check = (over: Parameters<typeof scenario>[0]) =>
  checkStartScenarios([scenario(over)], content).map((v) => v.message);

describe('start scenarios (#306)', () => {
  it('ships scratch, midway, endgame and a failing flashlight, in that menu order, all valid', () => {
    const all = content.all(StartScenarioType).sort((a, b) => a.order - b.order);
    expect(all.map((s) => s.id)).toEqual([
      'start-scenario.scratch',
      'start-scenario.midway',
      'start-scenario.endgame',
      'start-scenario.failing-flashlight',
    ]);
    expect(checkStartScenarios(all, content)).toEqual([]);
  });

  it('defaults every field to a new game, so scratch is exactly one', () => {
    const scratch = content.require(StartScenarioType, 'start-scenario.scratch');
    expect(scratch).toMatchObject({
      day: 1,
      phase: 'DAY',
      start: { type: 'CAMP' },
      player: { level: 1 },
      equipped: [],
      inventory: [],
      stash: [],
      flashlightCharge: 1,
    });
    expect(scratch.player.xp).toBeUndefined();
  });

  it('gets further along with each stage', () => {
    const [scratch, midway, endgame] = ['scratch', 'midway', 'endgame'].map((n) =>
      content.require(StartScenarioType, `start-scenario.${n}`),
    );
    expect(scratch!.day).toBeLessThan(midway!.day);
    expect(midway!.day).toBeLessThan(endgame!.day);
    expect(scratch!.player.level).toBeLessThan(midway!.player.level);
    expect(midway!.player.level).toBeLessThan(endgame!.player.level);
    expect(midway!.equipped.length).toBeGreaterThan(0);
    expect(endgame!.equipped.length).toBeGreaterThanOrEqual(midway!.equipped.length);
  });

  it('rejects a level and XP the progression curve does not agree with', () => {
    expect(check({ level: 2, xp: 60 })).toEqual([]);
    expect(check({ level: 2, xp: 179 })).toEqual([]);
    expect(check({ level: 2, xp: 59 })).toEqual(['59 XP is not level 2 (60–179 XP)']);
    expect(check({ level: 2, xp: 180 })).toEqual(['180 XP is not level 2 (60–179 XP)']);
    expect(check({ level: 20, xp: 9000 })).toEqual([]);
    expect(check({ level: 21 })).toEqual(["level 21 is past the progression's last level (20)"]);
  });

  it('rejects gear that is not player gear or does not fit the slots', () => {
    expect(check({ equipped: ['item.wood'] })).toEqual(['item.wood is not player gear']);
    expect(check({ equipped: ['item.stick', 'item.rock'] })).toEqual(['too many MAIN_HAND items']);
    expect(check({ equipped: ['item.lucky-acorn', 'item.lucky-acorn'] })).toEqual([]);
    expect(
      check({ equipped: ['item.lucky-acorn', 'item.lucky-acorn', 'item.lucky-acorn'] }),
    ).toEqual(['too many TRINKET items']);
    expect(check({ equipped: ['item.splitting-maul', 'item.torch'] })).toEqual([
      'a two-handed weapon leaves no hand for an OFF_HAND item',
    ]);
    expect(check({ equipped: ['item.stick', 'item.torch'] })).toEqual([]);
  });

  it('rejects a crew with two of the same name, as a party is never given (#465)', () => {
    expect(check({ crew: ['Pip', 'pip'] })).toEqual(['two of the crew are pip']);
    expect(check({ crew: ['Pip', 'Spike'] })).toEqual([]);
  });

  it('keeps the menu line to one line', () => {
    expect(check({ description: 'Two\nlines' })).toEqual(['the description is one line']);
  });

  it('fails content validation for an unknown item or zone, and an out-of-range charge', () => {
    const base = content.require(StartScenarioType, 'start-scenario.midway');
    const parse = (over: object) =>
      StartScenarioType.schema.safeParse({ ...base, ...over }).success;
    expect(parse({ flashlightCharge: 1.5 })).toBe(false);
    expect(parse({ day: 0 })).toBe(false);
    expect(parse({ phase: 'NOON' })).toBe(false);
    expect(parse({ inventory: [{ item: 'item.wood', count: 0 }] })).toBe(false);
    expect(parse({ start: { type: 'ZONE', zone: 'landmark.drowned-mill' } })).toBe(false);
  });
});
