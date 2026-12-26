import {
  ChihuahuaType,
  RARITIES,
  SessionPresetType,
  ZoneType,
  loadGameContent,
  type ChihuahuaDef,
  type ChihuahuaEncounters,
  type Rarity,
  type ZoneDef,
} from '@fch/content';
import { PHASES, type Phase, type SimEvent } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import {
  createEncounters,
  meetableBy,
  pickChihuahua,
  spawnRuleFor,
  type EncounterPlayer,
  type EncounterWorld,
} from '../src/chihuahua/encounters';
import { EventBus } from '../src/events';

/**
 * Which wild chihuahua a player meets, and when (#64), with the real content: every chihuahua
 * type's spawn rules and every zone's rarity weights. The behaviour of one once met is in
 * wild-chihuahuas.test.ts.
 */

const CONTENT = loadGameContent();
const TYPES = CONTENT.all(ChihuahuaType);
const ZONES = CONTENT.all(ZoneType);
const PRESET: ChihuahuaEncounters = CONTENT.all(SessionPresetType)[0]!.chihuahuaEncounters;
const world = (phase: Phase, conditions: string[] = []): EncounterWorld => ({
  phase,
  conditions,
  flags: new Set(),
});

describe('picking a wild chihuahua (#64)', () => {
  const DRAWS = 10_000;

  for (const zone of ZONES) {
    for (const phase of PHASES) {
      it(`${zone.id} at ${phase}: rarities by the zone's weights, types only where and when they may appear`, () => {
        const rng = createRng(`pick:${zone.id}:${phase}`);
        const counts = new Map<Rarity, number>();
        for (let i = 0; i < DRAWS; i++) {
          const def = pickChihuahua(TYPES, zone, world(phase), rng);
          expect(def).not.toBeNull();
          // Only a type with a rule for this zone and phase (read straight from the content).
          expect(def!.spawn.some((r) => r.zone === zone.id && r.phases.includes(phase))).toBe(true);
          counts.set(def!.rarity, (counts.get(def!.rarity) ?? 0) + 1);
        }
        // The rarities that can appear now, and the share each should get.
        const open = RARITIES.filter(
          (r) =>
            (zone.chihuahuaRarityWeights[r] ?? 0) > 0 &&
            TYPES.some((t) => t.rarity === r && spawnRuleFor(t, zone.id, world(phase))),
        );
        const total = open.reduce((s, r) => s + zone.chihuahuaRarityWeights[r]!, 0);
        for (const r of RARITIES) {
          const p = open.includes(r) ? zone.chihuahuaRarityWeights[r]! / total : 0;
          const n = counts.get(r) ?? 0;
          const sigma = Math.sqrt(DRAWS * p * (1 - p));
          expect(Math.abs(n - DRAWS * p)).toBeLessThanOrEqual(3 * sigma + 1e-9);
        }
        // Nothing legendary before the heart of the forest.
        if (zone.ring <= 3) expect(counts.get('LEGENDARY') ?? 0).toBe(0);
      });
    }
  }

  it('keeps a type with a weather condition away until the weather holds', () => {
    const conditional = TYPES.flatMap((t) =>
      t.spawn.filter((r) => r.conditions.length > 0).map((r) => ({ t, r })),
    );
    expect(conditional.length).toBeGreaterThan(0);
    for (const { t, r } of conditional) {
      const zone = ZONES.find((z) => z.id === r.zone)!;
      const phase = r.phases[0]!;
      expect(spawnRuleFor(t, zone.id, world(phase))?.conditions ?? []).toEqual([]);
      expect(spawnRuleFor(t, zone.id, world(phase, [...r.conditions]))).toBeDefined();
    }
  });

  it('can ask for a type a new player can win near camp: a common, with a trial or an easy offering', () => {
    const rng = createRng('first');
    const options = {
      rarity: PRESET.first.rarity,
      maxRing: PRESET.first.maxRing,
      offerable: PRESET.first.offerableItems,
    };
    for (const zone of ZONES) {
      for (const phase of PHASES) {
        for (let i = 0; i < 200; i++) {
          const def = pickChihuahua(TYPES, zone, world(phase), rng, options);
          if (zone.ring > PRESET.first.maxRing) {
            expect(def).toBeNull();
            continue;
          }
          if (!def) continue;
          expect(def.rarity).toBe(PRESET.first.rarity);
          expect(meetableBy(def, PRESET.first.offerableItems)).toBe(true);
        }
      }
    }
    // Beyond the ring, nothing, even in a zone where commons may roam.
    const edge = ZONES.find((z) => z.ring === 1)!;
    const far = { ...edge, ring: PRESET.first.maxRing + 1 };
    for (let i = 0; i < 50; i++) {
      expect(pickChihuahua(TYPES, edge, world('DAY'), rng, options)).not.toBeNull();
      expect(pickChihuahua(TYPES, far, world('DAY'), rng, options)).toBeNull();
    }
    // An offering of marshmallows (camp supplies, not found in the woods) is not an easy ask.
    const marshmallowsOnly = TYPES.find(
      (t) =>
        t.recruitment.length === 1 &&
        t.recruitment[0]!.kind === 'OFFERING' &&
        t.recruitment[0]!.items.some((i) => i.item === 'item.marshmallow'),
    );
    if (marshmallowsOnly)
      expect(meetableBy(marshmallowsOnly, PRESET.first.offerableItems)).toBe(false);
  });
});

/** A world of fake deps: rings by direction, sight by a seeded coin, one tick at a time. */
function harness(seed: string, o: { enabled?: boolean; players?: EncounterPlayer[] } = {}) {
  const rng = createRng(`harness:${seed}`);
  const zoneById = new Map<string, ZoneDef>(ZONES.map((z) => [z.id, z]));
  // East of the player is the campground's edge, west whispering pines, north the drowned hollow.
  const zoneAt = (x: number, z: number) =>
    z < -Math.abs(x)
      ? 'zone.drowned-hollow'
      : x >= 0
        ? 'zone.campground-edge'
        : 'zone.whispering-pines';
  const spawned = new Map<number, { type: ChihuahuaDef; x: number; z: number; at: number }>();
  const gone = new Set<number>();
  const yielded = new Set<number>();
  let players: EncounterPlayer[] = o.players ?? [
    { id: 'p', eid: 1, x: 0, z: 0, sprinting: false, down: false },
  ];
  let tick = 0;
  let phase: Phase = 'DAY';
  let nextEid = 100;
  const events = new EventBus();
  const encounters = createEncounters({
    rng: createRng(seed),
    config: PRESET,
    dt: 0.05,
    events,
    types: TYPES,
    zone: (id) => zoneById.get(id),
    world: () => world(phase),
    day: () => 1,
    newGameSeconds: () => tick * 0.05,
    enabled: () => o.enabled ?? true,
    players: () => players,
    zoneAt,
    walkable: () => rng.next() > 0.2,
    // The player sees everything south of them.
    watched: (_x, z) => z > 0,
    spawn: (type, x, z) => {
      const eid = nextEid++;
      spawned.set(eid, { type, x, z, at: tick });
      return eid;
    },
    despawn: (eid) => gone.add(eid),
    position: (eid) => {
      const s = spawned.get(eid);
      return s && !gone.has(eid) ? { x: s.x, y: 0, z: s.z } : null;
    },
    yielded: (eid) => yielded.has(eid),
    provoked: () => false,
    provoke: () => {},
  });
  return {
    encounters,
    spawned,
    gone,
    yielded,
    zoneAt,
    zone: (id: string) => zoneById.get(id)!,
    get tick() {
      return tick;
    },
    setPhase(p: Phase) {
      phase = p;
    },
    setPlayers(p: EncounterPlayer[]) {
      players = p;
    },
    /** Ticks for `seconds`; returns the events. */
    run(seconds: number) {
      const out: SimEvent[] = [];
      for (let i = 0; i < Math.round(seconds / 0.05); i++) {
        encounters.step(tick++);
        out.push(...events.drain());
      }
      return out;
    },
  };
}

describe('the first wild chihuahua is guaranteed (#64)', () => {
  it('over many seeds: one turns up within the preset’s time, a common the player can win, near camp', () => {
    for (let s = 0; s < 200; s++) {
      const h = harness(`seed-${s}`);
      h.run(PRESET.first.afterSeconds - 0.1);
      expect(h.spawned.size, `seed ${s}: not before afterSeconds`).toBe(0);
      h.run(PRESET.first.withinSeconds - PRESET.first.afterSeconds + 1);
      expect(h.spawned.size, `seed ${s}`).toBe(1);
      const [eid, first] = [...h.spawned][0]!;
      expect(first.at * 0.05).toBeLessThanOrEqual(PRESET.first.withinSeconds + 0.5);
      expect(first.type.rarity).toBe(PRESET.first.rarity);
      expect(meetableBy(first.type, PRESET.first.offerableItems)).toBe(true);
      expect(h.zone(h.zoneAt(first.x, first.z)).ring).toBeLessThanOrEqual(PRESET.first.maxRing);
      const away = Math.hypot(first.x, first.z);
      expect(away).toBeGreaterThanOrEqual(PRESET.spawnMin - 1e-9);
      expect(away).toBeLessThanOrEqual(PRESET.spawnMax + 1e-9);
      // Out of the player's sight: it was not overdue.
      expect(first.z, `seed ${s}`).toBeLessThanOrEqual(0);
      expect(h.encounters.all().get(eid)).toEqual({ chihuahuaId: first.type.id, owner: 'p' });
    }
  });

  it('even at night, when some commons keep away', () => {
    for (let s = 0; s < 50; s++) {
      const h = harness(`night-${s}`);
      h.setPhase('NIGHT');
      h.run(PRESET.first.withinSeconds + 1);
      expect(h.spawned.size, `seed ${s}`).toBe(1);
    }
  });

  it('holds until one is recruited: met and left, another such comes after the short wait', () => {
    const h = harness('unmet');
    h.run(PRESET.first.withinSeconds + 1);
    expect(h.spawned.size).toBe(1);
    // The player walks right up to it, then off without recruiting it: it goes, and another first
    // comes after `first.retrySeconds`, not the cooldown.
    const [eid, dog] = [...h.spawned][0]!;
    h.setPlayers([{ id: 'p', eid: 1, x: dog.x, z: dog.z + 2, sprinting: false, down: false }]);
    h.run(1);
    h.setPlayers([{ id: 'p', eid: 1, x: 500, z: 0, sprinting: false, down: false }]);
    h.run(1);
    expect(h.gone.has(eid)).toBe(true);
    const leftAt = h.tick;
    h.run(PRESET.first.retrySeconds.min - 1);
    expect(h.spawned.size).toBe(1);
    h.run(PRESET.first.retrySeconds.max - PRESET.first.retrySeconds.min + 2);
    expect(h.spawned.size).toBe(2);
    const second = [...h.spawned.values()][1]!;
    expect((second.at - leftAt) * 0.05).toBeGreaterThanOrEqual(PRESET.first.retrySeconds.min - 0.5);
    expect(second.type.rarity).toBe(PRESET.first.rarity);
    expect(meetableBy(second.type, PRESET.first.offerableItems)).toBe(true);
  });

  it('ends once the first yields to the player: then the full cooldown', () => {
    const h = harness('yielded');
    h.run(PRESET.first.withinSeconds + 1);
    const [eid] = [...h.spawned][0]!;
    h.yielded.add(eid);
    h.run(1);
    h.setPlayers([{ id: 'p', eid: 1, x: 500, z: 0, sprinting: false, down: false }]);
    h.run(1);
    expect(h.gone.has(eid)).toBe(true);
    h.run(PRESET.cooldownSeconds.min - 5);
    expect(h.spawned.size).toBe(1);
  });

  it('waits for an owner who is down, and gives a downed player none', () => {
    const h = harness('down', {
      players: [{ id: 'p', eid: 1, x: 0, z: 0, sprinting: false, down: true }],
    });
    h.run(PRESET.first.withinSeconds + 1);
    expect(h.spawned.size).toBe(0);
    h.setPlayers([{ id: 'p', eid: 1, x: 0, z: 0, sprinting: false, down: false }]);
    h.run(PRESET.first.withinSeconds + 1);
    expect(h.spawned.size).toBe(1);
    const [eid, dog] = [...h.spawned][0]!;
    // Down right beside it, at a sprint as they fell: it stays, and does not growl at them.
    h.setPlayers([{ id: 'p', eid: 1, x: dog.x, z: dog.z + 1, sprinting: true, down: true }]);
    const events = h.run(60);
    expect(h.gone.has(eid)).toBe(false);
    expect(events.some((e) => e.type === 'CREATURE_WARNED')).toBe(false);
  });

  it('then one at a time per player, each after a cooldown once the last is gone', () => {
    const h = harness('cooldown', {
      players: [
        { id: 'a', eid: 1, x: 0, z: 0, sprinting: false, down: false },
        { id: 'b', eid: 2, x: 300, z: 0, sprinting: false, down: false },
      ],
    });
    h.run(PRESET.first.withinSeconds + 1);
    // One each, never two for one player.
    const owners = [...h.encounters.all().values()].map((e) => e.owner).sort();
    expect(owners).toEqual(['a', 'b']);
    h.run(60);
    expect(h.spawned.size).toBe(2);
    // A recruits theirs: it leaves the world, and A's next waits the full cooldown.
    const [aEid] = [...h.encounters.all()].find(([, e]) => e.owner === 'a')!;
    h.encounters.recruited(aEid, 'a', h.tick);
    expect(h.gone.has(aEid)).toBe(true);
    expect(h.encounters.all().has(aEid)).toBe(false);
    const leftAt = h.tick;
    h.run(PRESET.cooldownSeconds.min - 2);
    expect(h.spawned.size).toBe(2);
    h.run(PRESET.cooldownSeconds.max - PRESET.cooldownSeconds.min + 4);
    expect(h.spawned.size).toBe(3);
    const next = [...h.spawned.values()][2]!;
    expect((next.at - leftAt) * 0.05).toBeGreaterThanOrEqual(PRESET.cooldownSeconds.min - 0.5);
  });

  it('places nothing while switched off (every shipped preset)', () => {
    for (const p of CONTENT.all(SessionPresetType))
      expect(p.chihuahuaEncounters.enabled).toBe(false);
    const h = harness('off', { enabled: false });
    h.run(PRESET.first.withinSeconds * 3);
    expect(h.spawned.size).toBe(0);
  });
});
