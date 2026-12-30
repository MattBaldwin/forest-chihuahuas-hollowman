import {
  MAX_PARTY_SIZE,
  type EntityState,
  type Intent,
  type Party,
  type SimEvent,
} from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  chihuahuaStore,
  chooseSendHome,
  missingText,
  pressMethod,
  receiveChihuahuaEvents,
  resetChihuahuaState,
  skipNaming,
} from '../src/state/chihuahua-store';
import { bindIntentSink, publishGameState, resetGameState } from '../src/state/game-store';
import {
  ChihuahuaHudView,
  PartyChips,
  cueAngle,
  isCalm,
  nearestWild,
} from '../src/ui/screens/chihuahuas/ChihuahuaHud';
import { gameStore } from '../src/state/game-store';

/** The HUD as it would draw now, derived as `ChihuahuaHud` does. */
const ChihuahuaHud = () => {
  const g = gameStore.getState();
  const state = chihuahuaStore.getState();
  const self = g.localEntityId === null ? undefined : g.entities[g.localEntityId];
  return (
    <ChihuahuaHudView
      state={state}
      near={nearestWild(self, g.entities, state.wild, 3)}
      calm={!!self && isCalm(self, g.entities)}
      inventory={g.inventory}
      cueShown
      noticeShown
      self={self?.transform ?? null}
      dogAt={state.trial ? (g.entities[state.trial.dog]?.transform ?? null) : null}
    />
  );
};

const ME = 7;
const DOG = 20;
const TYPE = 'chihuahua.standard';
const at = (x: number, z: number, yaw = 0) => ({ x, y: 0, z, yaw });
const player = (x = 0, z = 0, patch: Partial<EntityState> = {}): EntityState => ({
  kind: 'PLAYER',
  transform: at(x, z),
  combat: { health: 100, healthMax: 100 } as EntityState['combat'],
  ...patch,
});
const ev = (e: Record<string, unknown>) => ({ tick: 1, ...e }) as unknown as SimEvent;
const party = (...names: string[]): Party => ({
  version: 1,
  owner: 'me',
  members: names.map((name, i) => ({
    version: 1,
    instanceId: `chihuahua-${i + 1}`,
    chihuahuaId: TYPE,
    name,
    named: name !== 'Standard',
    level: 1,
    joinedDay: 1,
  })),
});

let sent: Intent[] = [];
beforeEach(() => {
  sent = [];
  let id = 0;
  bindIntentSink({
    sendIntent: (intent) => {
      sent.push(intent);
      return ++id;
    },
  });
  publishGameState({
    localEntityId: ME,
    localPlayerId: 'me',
    entities: { [ME]: player(), [DOG]: { kind: 'CHIHUAHUA', transform: at(0, -1.5) } },
  });
});
afterEach(() => {
  bindIntentSink(null);
  resetGameState();
  resetChihuahuaState();
});

describe('the chihuahua HUD (#64)', () => {
  it('draws nothing while no wild chihuahua is known: encounters off (every shipped preset)', () => {
    // The authority sent no wild list, the player has no party, nothing barked: even with a
    // chihuahua-kind entity in reach, no offer, trial, cue, name prompt or party shows (#64).
    const html = renderToStaticMarkup(<ChihuahuaHud />);
    expect(html).toMatch(/^<div class="[^"]*anchor[^"]*"><\/div>$/); // the empty layout anchor
    expect(html).not.toMatch(/<button|data-testid|role=/);
    expect(renderToStaticMarkup(<PartyChips members={[]} />)).not.toContain('<button');
  });

  it('says what is missing, with counts', () => {
    expect(missingText([{ itemId: 'item.marshmallow', needed: 2, have: 1 }])).toBe(
      '2 MARSHMALLOW, YOU HAVE 1',
    );
  });

  it('learns wild types from the authority; a full list replaces what it knew', () => {
    receiveChihuahuaEvents([
      ev({ type: 'WILD_CHIHUAHUAS', full: false, chihuahuas: [{ entity: 3, chihuahuaId: TYPE }] }),
    ]);
    receiveChihuahuaEvents([
      ev({ type: 'WILD_CHIHUAHUAS', full: true, chihuahuas: [{ entity: DOG, chihuahuaId: TYPE }] }),
    ]);
    expect([...chihuahuaStore.getState().wild]).toEqual([[DOG, TYPE]]);
  });

  it('a crew member’s body is never taken for a wild one, even on an id a wild one had (#465)', () => {
    receiveChihuahuaEvents([
      ev({ type: 'WILD_CHIHUAHUAS', full: true, chihuahuas: [{ entity: DOG, chihuahuaId: TYPE }] }),
    ]);
    receiveChihuahuaEvents([
      ev({
        type: 'CREW_MEMBERS',
        full: true,
        members: [
          { entity: DOG, owner: 'p2', instanceId: 'i1', chihuahuaId: TYPE, state: 'FOLLOW' },
        ],
      }),
    ]);
    expect(chihuahuaStore.getState().wild.size).toBe(0);
  });

  it('offers each method on a button; missing items keep it tappable and say what is missing', () => {
    receiveChihuahuaEvents([
      ev({ type: 'WILD_CHIHUAHUAS', full: true, chihuahuas: [{ entity: DOG, chihuahuaId: TYPE }] }),
    ]);
    const html = renderToStaticMarkup(<ChihuahuaHud />);
    expect(html).toContain('data-testid="chihuahua-methods"');
    expect(html).toContain('NEEDS 1 MARSHMALLOW, YOU HAVE 0');
    expect(html).not.toContain('disabled');
    expect(html).toContain('TRIAL: DEFEND IT FROM THE FOREST');
  });

  it('finds only a wild chihuahua in reach (a reused id that is no longer one does not count)', () => {
    const wild = new Map([[DOG, TYPE]]);
    const me = player();
    expect(
      nearestWild(me, { [DOG]: { kind: 'CHIHUAHUA', transform: at(0, -2) } }, wild, 3),
    ).toEqual({
      eid: DOG,
      chihuahuaId: TYPE,
    });
    expect(nearestWild(me, { [DOG]: { kind: 'ENEMY', transform: at(0, -2) } }, wild, 3)).toBeNull();
    expect(
      nearestWild(me, { [DOG]: { kind: 'CHIHUAHUA', transform: at(0, -4) } }, wild, 3),
    ).toBeNull();
  });

  it('with a full party, opens the chooser first; nobody is sent home unless the player picks', () => {
    pressMethod(DOG, 0, MAX_PARTY_SIZE, MAX_PARTY_SIZE);
    expect(sent).toEqual([]);
    expect(chihuahuaStore.getState().choosing).toEqual({ dog: DOG, method: 0 });
    chooseSendHome('chihuahua-2');
    expect(sent).toEqual([
      { type: 'RECRUIT', targetEntity: DOG, method: 0, sendHome: 'chihuahua-2' },
    ]);
    pressMethod(DOG, 0, MAX_PARTY_SIZE, MAX_PARTY_SIZE);
    chooseSendHome(null);
    expect(sent).toHaveLength(1);
    pressMethod(DOG, 1, 1, MAX_PARTY_SIZE);
    expect(sent[1]).toEqual({ type: 'RECRUIT', targetEntity: DOG, method: 1 });
  });

  it('draws names as text, never markup', () => {
    receiveChihuahuaEvents([
      ev({ type: 'PARTY_CHANGED', reason: 'SYNC', party: party('<img src=x onerror=alert(1)>') }),
    ]);
    const html = renderToStaticMarkup(
      <PartyChips members={chihuahuaStore.getState().party!.members} />,
    );
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
  });

  it('asks for a name only when it is calm, and "Later" puts it away', () => {
    receiveChihuahuaEvents([
      ev({ type: 'PARTY_CHANGED', reason: 'RECRUITED', party: party('Standard') }),
    ]);
    expect(renderToStaticMarkup(<ChihuahuaHud />)).toContain('data-testid="name-prompt"');
    // Hurt: no prompt (the party list still shows the member under its type name).
    publishGameState({
      entities: {
        [ME]: player(0, 0, { combat: { health: 60, healthMax: 100 } as EntityState['combat'] }),
      },
    });
    let html = renderToStaticMarkup(<ChihuahuaHud />);
    expect(html).not.toContain('name-prompt');
    // A foe near: no prompt either.
    publishGameState({
      entities: { [ME]: player(), 30: { kind: 'ENEMY', transform: at(0, -8) } },
    });
    expect(renderToStaticMarkup(<ChihuahuaHud />)).not.toContain('name-prompt');
    publishGameState({ entities: { [ME]: player() } });
    skipNaming('chihuahua-1');
    html = renderToStaticMarkup(<ChihuahuaHud />);
    expect(html).not.toContain('name-prompt');
  });

  it('says why a recruitment was refused; a growl at me is a cue from its direction', () => {
    receiveChihuahuaEvents([
      ev({
        type: 'RECRUIT_REFUSED',
        entityId: ME,
        chihuahuaEntity: DOG,
        reason: 'MISSING_ITEMS',
        missing: [{ itemId: 'item.marshmallow', needed: 2, have: 1 }],
      }),
    ]);
    expect(chihuahuaStore.getState().notice?.text).toBe('Needs 2 MARSHMALLOW, YOU HAVE 1');
    receiveChihuahuaEvents([
      ev({ type: 'CREATURE_WARNED', entityId: DOG, targetId: 99, seconds: 1.5 }),
    ]);
    expect(chihuahuaStore.getState().cue).toBeNull();
    receiveChihuahuaEvents([
      ev({ type: 'CREATURE_WARNED', entityId: DOG, targetId: ME, seconds: 1.5 }),
    ]);
    expect(chihuahuaStore.getState().cue).toMatchObject({ kind: 'GROWL', x: 0, z: -1.5 });
  });

  it('follows its own trial: started, progress, ended', () => {
    const trial = { entityId: ME, playerId: 'me', chihuahuaEntity: DOG };
    receiveChihuahuaEvents([
      ev({ type: 'TRIAL_STARTED', ...trial, challenge: 'FOLLOW', players: 1 }),
    ]);
    receiveChihuahuaEvents([
      ev({ type: 'TRIAL_PROGRESS', entityId: ME, chihuahuaEntity: DOG, progress: 0.5 }),
    ]);
    expect(chihuahuaStore.getState().trial).toEqual({
      dog: DOG,
      challenge: 'FOLLOW',
      progress: 0.5,
    });
    const html = renderToStaticMarkup(<ChihuahuaHud />);
    expect(html).toContain('width:50%');
    // A pointer to it, with the distance, while the trial runs.
    expect(html).toContain('data-testid="trial-pointer"');
    expect(html).toContain('↑</span>2 m');
    receiveChihuahuaEvents([ev({ type: 'TRIAL_ENDED', ...trial, outcome: 'FAILED' })]);
    expect(chihuahuaStore.getState().trial).toBeNull();
    expect(chihuahuaStore.getState().notice?.tone).toBe('REFUSED');
  });

  it('places a sound by where the player faces: ahead is up, right is clockwise', () => {
    expect(cueAngle(at(0, 0, 0), { x: 0, z: -5 })).toBeCloseTo(0);
    expect(cueAngle(at(0, 0, 0), { x: 5, z: 0 })).toBeCloseTo(Math.PI / 2);
    expect(Math.abs(cueAngle(at(0, 0, 0), { x: 0, z: 5 }))).toBeCloseTo(Math.PI);
    // Turned to face +X (yaw −π/2): a sound at +X is ahead.
    expect(cueAngle(at(0, 0, -Math.PI / 2), { x: 5, z: 0 })).toBeCloseTo(0);
  });
});
