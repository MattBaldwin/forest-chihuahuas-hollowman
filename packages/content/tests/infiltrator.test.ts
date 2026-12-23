import { describe, expect, it } from 'vitest';
import { loadGameContent } from '../src/game-content';
import { meetsPhraseGroups } from '../src/phrases';
import InfiltratorArcType, { checkInfiltratorArcs } from '../src/types/infiltrator-arc';
import InfiltratorPersonaType, { checkUsernameSlots } from '../src/types/infiltrator-persona';

const content = loadGameContent();

describe('the Hollowman in chat (#230)', () => {
  it('ships one persona and a default standard arc running dormant to revealed', () => {
    const persona = content.get(InfiltratorPersonaType, 'infiltrator-persona.hollowman');
    expect(persona?.revealName).toBe('THE HOLLOWMAN');
    const arcs = content.all(InfiltratorArcType);
    expect(checkInfiltratorArcs(arcs)).toEqual([]);
    const standard = arcs.find((a) => a.default);
    expect(standard?.id).toBe('infiltrator-arc.standard');
    expect(standard?.stages.map((s) => s.key)).toEqual([
      'DORMANT',
      'LURKER',
      'UNCANNY',
      'SLIPPING',
      'REVEALED',
    ]);
    for (const arc of arcs) {
      expect(content.get(InfiltratorPersonaType, arc.persona)).toBeDefined();
      for (const stage of arc.stages.slice(1)) {
        expect(stage.fallbackLines.length).toBeGreaterThanOrEqual(stage.maxLines);
      }
    }
  });

  it('keeps his early stages indistinguishable from a player', () => {
    const standard = content.get(InfiltratorArcType, 'infiltrator-arc.standard')!;
    for (const stage of standard.stages.slice(0, 3)) {
      expect(stage.display).toEqual({ name: 'NONE', text: 'NONE', revealName: false });
    }
    expect(standard.stages.at(-1)?.display.revealName).toBe(true);
  });

  it('rules: one default arc, a silent first stage, distinct keys, known username slots', () => {
    const stage = content.get(InfiltratorArcType, 'infiltrator-arc.standard')!.stages[1]!;
    const arc = (id: string, over: object = {}) => ({
      id,
      default: true,
      stages: [{ ...stage, key: 'A', maxLines: 0 }, stage],
      ...over,
    });
    expect(checkInfiltratorArcs([arc('infiltrator-arc.a')])).toEqual([]);
    expect(
      checkInfiltratorArcs([arc('infiltrator-arc.a'), arc('infiltrator-arc.b')])[0]?.message,
    ).toMatch(/found 2/);
    expect(
      checkInfiltratorArcs([arc('infiltrator-arc.a', { stages: [stage, stage] })]).map(
        (v) => v.message,
      ),
    ).toEqual(['The first stage is silent', 'Stage LURKER twice']);
    expect(
      checkUsernameSlots([
        { id: 'infiltrator-persona.x', usernames: { patterns: ['{foo}{n}'], words: {} } },
      ]),
    ).toEqual([
      {
        id: 'infiltrator-persona.x',
        path: ['usernames', 'patterns', 0],
        message: 'No word list for {foo}',
      },
    ]);
  });

  it('ends on the required beat: his first revealed line says they woke him and he is coming', () => {
    for (const arc of content.all(InfiltratorArcType)) {
      const last = arc.stages.at(-1)!;
      expect(last.speaksOnEntry).toBe(true);
      expect(last.entryMustInclude?.length).toBeGreaterThanOrEqual(2);
      expect(last.entryLines!.length).toBeGreaterThanOrEqual(3);
      for (const line of last.entryLines!) {
        expect(meetsPhraseGroups(line, last.entryMustInclude!)).toBe(true);
      }
    }
    const groups = content
      .get(InfiltratorArcType, 'infiltrator-arc.standard')!
      .stages.at(-1)!.entryMustInclude!;
    expect(meetsPhraseGroups('you woke me. i am getting out of the game to find you', groups)).toBe(
      true,
    );
    expect(meetsPhraseGroups('i am getting out of the game to find you', groups)).toBe(false);
    expect(meetsPhraseGroups('you woke me. i will find you', groups)).toBe(false);
  });

  it('rules: an entry beat comes whole, on a stage that speaks on entry, and its lines land it', () => {
    const base = content.get(InfiltratorArcType, 'infiltrator-arc.standard')!;
    const last = base.stages.at(-1)!;
    const withLast = (over: object) => ({
      ...base,
      stages: [...base.stages.slice(0, -1), { ...last, ...over }],
    });
    expect(checkInfiltratorArcs([withLast({})])).toEqual([]);
    expect(
      checkInfiltratorArcs([withLast({ entryLines: [...last.entryLines!, 'i will find you'] })]),
    ).toEqual([
      {
        id: base.id,
        path: ['stages', 4, 'entryLines', 4],
        message: 'Entry line "i will find you" misses part of entryMustInclude',
      },
    ]);
    expect(
      checkInfiltratorArcs([withLast({ speaksOnEntry: false, entryBrief: undefined })]).map(
        (v) => v.message,
      ),
    ).toEqual([
      'An entry beat needs speaksOnEntry',
      'An entry beat needs entryBrief, entryMustInclude and entryLines together',
    ]);
  });

  it('validates the schema: lower-case phrases and chat-sized lines', () => {
    const persona = content.get(InfiltratorPersonaType, 'infiltrator-persona.hollowman')!;
    expect(
      InfiltratorPersonaType.schema.safeParse({ ...persona, bannedPhrases: ['Upper'] }).success,
    ).toBe(false);
    const arc = content.get(InfiltratorArcType, 'infiltrator-arc.standard')!;
    const long = structuredClone(arc);
    long.stages[1]!.fallbackLines = ['x'.repeat(141)];
    expect(InfiltratorArcType.schema.safeParse(long).success).toBe(false);
  });
});
