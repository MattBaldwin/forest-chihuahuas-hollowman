import { describe, expect, it } from 'vitest';
import { InfiltratorArcType, type InfiltratorArcDef, type InfiltratorStageDef } from '@fch/content';
import { defaultContent } from '../src/content';
import type { SimEvent } from '@fch/protocol';
import { createComms } from '../src/comms/comms';
import {
  Infiltrator,
  createInfiltrator,
  nightsBegun,
  type InfiltratorContext,
  type InfiltratorTurn,
} from '../src/infiltrator/infiltrator';
import {
  meetsPhraseGroups,
  normalizeForMatch,
  phraseMatcher,
  similarity,
} from '../src/infiltrator/phrases';

type Chat = Extract<SimEvent, { type: 'CHAT_MESSAGE' }>;

const PERSONA = {
  revealName: 'THE HOLLOWMAN',
  usernames: { patterns: ['{thing}{n}{n}'], words: { thing: ['acorn', 'stump'] } },
  reactionPhrases: ['who are you'],
  distressPhrases: ['actually scared', 'please stop'],
};

function stage(key: string, over: Partial<InfiltratorStageDef> = {}): InfiltratorStageDef {
  return {
    key,
    brief: `${key} brief text`,
    tells: [`${key} tell a`, `${key} tell b`],
    fallbackLines: [`${key} line one`, `${key} line two`, `${key} line three`],
    maxLines: 3,
    minGapSeconds: 1,
    replyChance: 1,
    unpromptedSeconds: 5,
    speaksOnEntry: true,
    enter: {},
    display: { name: 'NONE', text: 'NONE', revealName: false },
    ...over,
  };
}

const QUIET = stage('QUIET', { maxLines: 0, tells: [], fallbackLines: [], speaksOnEntry: false });

/** A small arc: quiet, then two speaking stages and a reveal. */
function testArc(): Pick<InfiltratorArcDef, 'stages'> {
  return {
    stages: [
      QUIET,
      stage('ONE', { enter: { minReactions: 1 } }),
      stage('TWO', { enter: { minLinesInPrevious: 2 } }),
      stage('END', {
        enter: { minLinesInPrevious: 2 },
        display: { name: 'REVEALED', text: 'WHISPER', revealName: true },
      }),
    ],
  };
}

/** A room-like harness: a clock, comms, a chat log, and the infiltrator. */
function harness(
  arc = testArc(),
  seed = 'seed-1',
  make = (s: string) => new Infiltrator(arc, PERSONA, s),
) {
  const comms = createComms(undefined, { chatBurst: 1000 });
  const inf = make(seed);
  inf.setEnabled(true);
  const log: Chat[] = [];
  let nowMs = 0;
  let tick = 0;
  const ctx = (over: Partial<InfiltratorContext> = {}): InfiltratorContext => ({
    nowMs,
    tick,
    day: 1,
    phase: 'DAY',
    campTier: 1,
    ...over,
  });
  return {
    inf,
    comms,
    log,
    ctx,
    advance(ms: number) {
      nowMs += ms;
      tick += Math.round(ms / 50);
    },
    say(playerId: string, text: string) {
      const r = comms.chat(playerId, playerId.toUpperCase(), text, { nowMs, tick });
      if (!r.ok) throw new Error(r.reason);
      const e = r.events[0] as Chat;
      log.push(e);
      inf.observe(e);
      return e;
    },
    /** Update; if a turn is due, deliver its fallback line (or `text`). */
    step(over: Partial<InfiltratorContext> = {}, text?: string): InfiltratorTurn | null {
      const turn = inf.update(ctx(over));
      if (!turn) return null;
      const words = text ?? turn.fallback;
      const e = inf.deliver(
        turn.turnId,
        words,
        text === undefined ? 'FALLBACK' : 'MODEL',
        { nowMs, tick },
        comms,
      );
      if (e) {
        log.push(e as Chat);
        inf.observe(e);
      }
      return turn;
    },
  };
}

describe('Infiltrator', () => {
  it('is silent while off and gathers no chat', () => {
    const h = harness();
    h.inf.setEnabled(false);
    h.say('ana', 'who are you');
    h.advance(10_000);
    expect(h.inf.update(h.ctx())).toBeNull();
    expect(h.inf.state().reactions).toBe(0);
  });

  it('stays in the silent first stage until a trigger holds, then speaks on entry', () => {
    const h = harness();
    h.say('ana', 'anyone got wood?');
    h.advance(60_000);
    expect(h.step()).toBeNull();
    expect(h.inf.state().stage).toBe('QUIET');
    h.say('bo', 'WHO are you??');
    h.advance(1000);
    const turn = h.step();
    expect(h.inf.state().stage).toBe('ONE');
    expect(turn?.replyTo).toBeNull(); // the entry line is unprompted
    expect(turn?.fallback).toMatch(/^ONE line/);
    expect(h.log.at(-1)?.playerId).toBe(h.inf.speakerId);
  });

  it('is deterministic per seed, and differs between seeds', () => {
    const run = (seed: string) => {
      const h = harness(testArc(), seed);
      const out: string[] = [h.inf.state().speaker.displayName, h.inf.speakerId];
      h.say('ana', 'who are you');
      for (let i = 0; i < 20; i++) {
        h.advance(1500);
        h.say(i % 2 ? 'ana' : 'bo', `line ${i}`);
        const t = h.step();
        if (t) out.push(`${t.stage}|${t.tell}|${t.replyTo?.text}|${t.fallback}`);
      }
      return out;
    };
    expect(run('a')).toEqual(run('a'));
    expect(run('a')).not.toEqual(run('b'));
  });

  it('looks like a player: a 9-character id and an ordinary generated name', () => {
    const inf = new Infiltrator(testArc(), PERSONA, 'x');
    expect(inf.speakerId).toMatch(/^[A-Za-z0-9_-]{9}$/);
    expect(inf.state().speaker.displayName).toMatch(/^(acorn|stump)\d\d$/);
  });

  it('keeps the minimum gap and the per-stage cap', () => {
    const h = harness({
      stages: [QUIET, stage('ONE', { enter: { minReactions: 1 }, minGapSeconds: 10, maxLines: 2 })],
    });
    h.say('ana', 'who are you');
    h.advance(100);
    expect(h.step()).not.toBeNull(); // entry
    h.say('ana', 'hello?');
    h.advance(5000);
    expect(h.step()).toBeNull(); // inside the gap
    h.advance(5000);
    expect(h.step()).not.toBeNull();
    for (let i = 0; i < 5; i++) {
      h.say('bo', `more ${i}`);
      h.advance(20_000);
      expect(h.step()).toBeNull(); // the stage's cap is spent
    }
    expect(h.inf.state().linesInStage).toBe(2);
  });

  it('answers a line that reacts to him over ordinary chatter', () => {
    const arc = {
      stages: [QUIET, stage('ONE', { speaksOnEntry: false, enter: { minReactions: 1 } })],
    };
    let reactionsPicked = 0;
    for (let seed = 0; seed < 20; seed++) {
      const h = harness(arc, `pick-${seed}`);
      h.say('ana', 'who are you');
      h.advance(10);
      h.step(); // enters ONE
      h.say('bo', 'wood is low');
      h.say('cy', 'seriously who are you');
      h.say('bo', 'gonna get sticks');
      h.advance(2000);
      const t = h.step();
      expect(t?.replyTo).not.toBeNull();
      if (t?.replyTo?.text === 'seriously who are you') reactionsPicked++;
    }
    expect(reactionsPicked).toBeGreaterThan(12);
  });

  it('draws tells and fallback lines without replacement, then falls silent', () => {
    const h = harness({
      stages: [QUIET, stage('ONE', { enter: { minReactions: 1 }, maxLines: 10 })],
    });
    h.say('ana', 'who are you');
    const tells: (string | null)[] = [];
    const lines: string[] = [];
    for (let i = 0; i < 6; i++) {
      h.advance(2000);
      h.say('bo', `talk ${i}`);
      const t = h.step();
      tells.push(t?.tell ?? null);
      if (t?.fallback) lines.push(t.fallback);
    }
    expect(new Set(tells.filter(Boolean)).size).toBe(2);
    expect(tells.slice(2).every((t) => t === null)).toBe(true);
    expect(new Set(lines).size).toBe(3);
    expect(lines).toHaveLength(3);
    // A turn with no fallback left and no words: nothing is sent.
    expect(h.log.filter((e) => e.playerId === h.inf.speakerId)).toHaveLength(3);
  });

  it('keeps a fallback line for later when the model wrote the words', () => {
    const h = harness();
    h.say('ana', 'who are you');
    h.advance(100);
    const first = h.step({}, 'a generated line');
    h.advance(2000);
    h.say('bo', 'huh');
    const second = h.step();
    expect(second?.fallback).toBe(first?.fallback);
  });

  it('runs through every stage to the reveal, with tells only once they show', () => {
    const h = harness();
    h.say('ana', 'who are you');
    for (let i = 0; i < 30 && h.inf.state().stage !== 'END'; i++) {
      h.advance(1500);
      h.say('bo', `hey ${i}`);
      h.step();
    }
    h.advance(1500);
    h.say('bo', 'last');
    h.step();
    const his = h.log.filter((e) => e.playerId === h.inf.speakerId);
    const early = his.filter((e) => !e.text.startsWith('END'));
    const late = his.filter((e) => e.text.startsWith('END'));
    expect(early.length).toBeGreaterThanOrEqual(4);
    expect(late.length).toBeGreaterThan(0);
    // Before the reveal, his messages carry exactly a player's fields.
    const player = h.log.find((e) => e.playerId === 'bo')!;
    for (const e of early) expect(Object.keys(e).sort()).toEqual(Object.keys(player).sort());
    for (const e of late) {
      expect(e.displayName).toBe('THE HOLLOWMAN');
      expect(e.style).toEqual({ name: 'REVEALED', text: 'WHISPER' });
      expect(e.playerId).toBe(early[0]!.playerId);
    }
  });

  it('always lands the reveal beat in his first revealed line, across seeds and voices', () => {
    for (const arcId of ['infiltrator-arc.rehearsal', 'infiltrator-arc.standard']) {
      const reveal = defaultContent().get(InfiltratorArcType, arcId)!.stages.at(-1)!;
      for (let n = 0; n < 20; n++) {
        // MISS: the model writes lines without the beat; HIT: it writes one with it.
        for (const voice of ['FALLBACK', 'MISS', 'HIT'] as const) {
          const h = harness(undefined, `seed-${n}`, (seed) =>
            createInfiltrator(seed, { arcId, config: {} }),
          );
          const day = { day: 9, phase: 'NIGHT' as const, campTier: 1 };
          const hit = 'you woke me and now i am crawling out to come for you';
          let turn: InfiltratorTurn | null = null;
          for (let i = 0; i < 400 && !h.log.some((e) => e.displayName === 'THE HOLLOWMAN'); i++) {
            h.advance(30_000);
            h.say('ana', i % 2 ? 'who are you' : `wood ${i}`);
            // Like the server: the words are written for the turn the rules asked for.
            const t = h.inf.update(h.ctx(day));
            if (t) {
              const words =
                voice === 'FALLBACK'
                  ? t.fallback
                  : voice === 'HIT' && t.stage === reveal.key
                    ? hit
                    : `ordinary words number ${i}`;
              const at = { nowMs: h.ctx().nowMs, tick: h.ctx().tick };
              const source = voice === 'FALLBACK' ? 'FALLBACK' : 'MODEL';
              const e = h.inf.deliver(t.turnId, words, source, at, h.comms);
              if (e) h.log.push(e as Chat);
            }
            if (t?.stage === reveal.key) turn ??= t;
          }
          expect(turn?.beat?.mustInclude).toEqual(reveal.entryMustInclude);
          const first = h.log.find((e) => e.displayName === 'THE HOLLOWMAN')!;
          expect(meetsPhraseGroups(first.text, reveal.entryMustInclude!)).toBe(true);
          if (voice === 'HIT') expect(first.text).toMatch(/crawling out/);
          else expect(reveal.entryLines).toContain(first.text);
        }
      }
    }
  });

  it('carries a beat only on the first line of a stage that has one', () => {
    const beat = {
      entryBrief: 'say the whole beat now',
      entryMustInclude: [['woke'], ['find you']],
      entryLines: ['you woke me and i will find you'],
    };
    const arc = testArc();
    arc.stages[3] = { ...arc.stages[3]!, ...beat };
    const h = harness(arc);
    h.say('ana', 'who are you');
    const turns: InfiltratorTurn[] = [];
    for (let i = 0; i < 40; i++) {
      h.advance(1500);
      h.say('bo', `hey ${i}`);
      const t = h.step();
      if (t) turns.push(t);
    }
    const withBeat = turns.filter((t) => t.beat !== null);
    expect(withBeat).toHaveLength(1);
    expect(withBeat[0]!.stage).toBe('END');
    expect(withBeat[0]!.fallback).toBe('you woke me and i will find you');
    expect(turns.filter((t) => t.stage === 'END').length).toBeGreaterThan(1);
  });

  it('goes silent for the rest of the session on real distress, dropping an open turn', () => {
    const h = harness();
    h.say('ana', 'who are you');
    h.advance(100);
    const turn = h.inf.update(h.ctx());
    expect(turn).not.toBeNull();
    h.say('bo', "ok i'm ACTUALLY scared now");
    expect(h.inf.silenced).toBe(true);
    expect(
      h.inf.deliver(turn!.turnId, 'hello', 'MODEL', { nowMs: 0, tick: 0 }, h.comms),
    ).toBeNull();
    for (let i = 0; i < 10; i++) {
      h.advance(10_000);
      h.say('ana', `who are you ${i}`);
      expect(h.inf.update(h.ctx())).toBeNull();
    }
  });

  it('keeps the arc waiting while a turn is open', () => {
    const h = harness();
    h.say('ana', 'who are you');
    h.advance(100);
    const turn = h.inf.update(h.ctx())!;
    h.advance(60_000);
    expect(h.inf.update(h.ctx())).toBeNull();
    expect(h.inf.state().pendingTurn).toBe(turn.turnId);
    // A stale or unknown turn id changes nothing.
    expect(h.inf.deliver(999, 'x', 'MODEL', { nowMs: 0, tick: 0 }, h.comms)).toBeNull();
    expect(h.inf.state().pendingTurn).toBe(turn.turnId);
  });

  it('treats gates as all-of and triggers as any-of, after a seeded delay', () => {
    const arc = {
      stages: [
        QUIET,
        stage('LATE', {
          enter: { minSecondsInPrevious: 30, minNight: 2, minCampTier: 2, jitterSeconds: 10 },
        }),
      ],
    };
    const h = harness(arc);
    h.advance(1);
    h.step();
    h.advance(60_000);
    expect(h.step({ day: 1, phase: 'NIGHT' })).toBeNull(); // no trigger yet
    expect(h.inf.state().stage).toBe('QUIET');
    h.step({ day: 1, phase: 'NIGHT', campTier: 2 }); // the tier triggers; the delay starts
    h.advance(10_001);
    h.step({ day: 1, phase: 'NIGHT', campTier: 2 });
    expect(h.inf.state().stage).toBe('LATE');

    const g = harness(arc);
    g.advance(1);
    g.step();
    g.advance(10_000);
    g.step({ day: 2, phase: 'NIGHT' }); // trigger, but the 30 s gate is not met
    g.advance(11_000);
    g.step({ day: 2, phase: 'NIGHT' });
    expect(g.inf.state().stage).toBe('QUIET');
  });

  it('runs an arc with a stage added in content alone', () => {
    const base = testArc();
    const h = harness({
      stages: [
        ...base.stages.slice(0, 2),
        stage('EXTRA', { enter: { minLinesInPrevious: 1 }, tells: ['brand new tell'] }),
        ...base.stages.slice(2),
      ],
    });
    h.say('ana', 'who are you');
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      h.advance(1500);
      h.say('bo', `x ${i}`);
      const t = h.step();
      if (t) seen.add(t.stage);
    }
    expect([...seen]).toEqual(['ONE', 'EXTRA', 'TWO', 'END']);
  });

  it('reads the game content: the standard arc waits for Night 2 or a camp tier-up', () => {
    const inf = createInfiltrator('room-seed');
    inf.setEnabled(true);
    const ctx = (nowMs: number, day: number, phase: InfiltratorContext['phase']) => ({
      nowMs,
      tick: 0,
      day,
      phase,
      campTier: 1,
    });
    expect(inf.update(ctx(0, 1, 'DAY'))).toBeNull();
    expect(inf.update(ctx(600_000, 2, 'DUSK'))).toBeNull();
    expect(inf.state().stage).toBe('DORMANT');
    let turn: InfiltratorTurn | null = null;
    for (let t = 600_000; t < 900_000 && !turn; t += 1000) turn = inf.update(ctx(t, 2, 'NIGHT'));
    expect(inf.state().stage).toBe('LURKER');
    expect(turn?.stage).toBe('LURKER');
    expect(turn?.situation).toBe('Night 2. Camp tier 1.');
    expect(createInfiltrator('x', { arcId: 'infiltrator-arc.rehearsal' }).state().stage).toBe(
      'DORMANT',
    );
  });

  it('counts nights from the NIGHT phase', () => {
    expect(nightsBegun({ day: 1, phase: 'DAY' })).toBe(0);
    expect(nightsBegun({ day: 1, phase: 'NIGHT' })).toBe(1);
    expect(nightsBegun({ day: 2, phase: 'DAWN' })).toBe(2);
  });
});

describe('chat phrase matching', () => {
  it('ignores case, accents, punctuation and apostrophes, and matches whole words', () => {
    const match = phraseMatcher(["i'm actually scared", 'fag', 'an ai']);
    expect(match('IM... actually   SCARED!!')).toBe("i'm actually scared");
    expect(match('the fagus tree')).toBeNull();
    expect(match('rain again')).toBeNull();
    expect(match('is he an AI?')).toBe('an ai');
    expect(normalizeForMatch('Café—Ñandú')).toBe('cafe nandu');
  });

  it('scores near-duplicates high and different lines low', () => {
    expect(similarity('the fire is going out', 'The fire is going out!')).toBe(1);
    expect(similarity('the fire is going out', 'the fire is going out now')).toBeGreaterThan(0.7);
    expect(similarity('the fire is going out', 'i will find you')).toBeLessThan(0.2);
  });
});
