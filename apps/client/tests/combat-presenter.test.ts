/**
 * Combat presentation end to end on the real player body (#40): the authority's events in, the
 * pooled effects out. The gore decisions themselves are table-tested in `gore-treatment.test.ts`;
 * this checks that the presenter shows exactly what they decide, and nothing for a teen.
 */
import { GoreProfileType, gorePolicyFor, loadGameContent } from '@fch/content';
import type { AgeBand, EntityId, SimEvent } from '@fch/protocol';
import { type InstancedMesh, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import {
  CombatPresenter,
  type FighterGore,
  type PresentedFighter,
} from '../src/combat-fx/combat-presenter';
import type { GoreSettings } from '../src/combat-fx/gore-treatment';
import type { ImpactSettings } from '../src/combat-fx/impact-feel';
import { loadRealRig } from './fixtures/real-rig';

const content = loadGameContent();
const flesh = content.get(GoreProfileType, 'gore-profile.flesh')!;
const fleshGore: FighterGore = { rules: flesh, bloodColor: '#6e0d0d', woundColor: '#4a0a0c' };
const playerGore = (band: AgeBand): FighterGore => ({
  ...fleshGore,
  rules: gorePolicyFor(content, band),
});

const ATTACKER = 1 as EntityId;
const TARGET = 2 as EntityId;

async function setup(gore: FighterGore, settings: Partial<GoreSettings & ImpactSettings> = {}) {
  const rig = await loadRealRig('MASCULINE');
  const make = () =>
    new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips, undefined, rig.combatClips);
  const fighter = (character: CharacterView, x: number, g: FighterGore) => {
    character.root.position.set(x, 0, 0);
    const f = { root: character.root, character, rig: PLAYER_RIGS.MASCULINE, gore: g };
    return { ...f, healthMax: 100, defeated: false } as PresentedFighter & { defeated: boolean };
  };
  const attacker = fighter(make(), -1, playerGore('ADULT'));
  const target = fighter(make(), 0, gore);
  for (const c of [attacker.character!, target.character!])
    c.update({ mode: 'IDLE', speed: 0, vy: 0 }, 0.1);
  const presenter = new CombatPresenter({
    fighter: (id) => (id === ATTACKER ? attacker : id === TARGET ? target : null),
    localId: () => ATTACKER,
    groundAt: () => 0,
    settings: () => ({
      reduceGore: false,
      impactEffects: 'FULL',
      reducedMotion: false,
      ...settings,
    }),
    random: () => 0.5,
  });
  const camera = new PerspectiveCamera();
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) presenter.update(0.05, camera);
  };
  return { presenter, target, run };
}

const hit = (amount: number, health: number, extra: Partial<SimEvent> = {}): SimEvent =>
  ({
    type: 'ENTITY_DAMAGED',
    tick: 1,
    entityId: TARGET,
    sourceId: ATTACKER,
    amount,
    damageType: 'PHYSICAL',
    hitLocation: 'TORSO',
    blocked: false,
    health,
    ...extra,
  }) as SimEvent;
const defeated: SimEvent = {
  type: 'ENTITY_DEFEATED',
  tick: 1,
  entityId: TARGET,
  sourceId: ATTACKER,
};

describe('CombatPresenter', () => {
  it('sparks off a block, and no blood', async () => {
    const { presenter } = await setup(fleshGore);
    presenter.handle([hit(5, 95, { blocked: true })]);
    expect(presenter.stats.sparks).toBeGreaterThan(0);
    expect(presenter.stats.blood).toBe(0);
    expect(presenter.stats.decals).toBe(0);
  });

  it('bleeds a creature by its profile, and a killing blow severs a part', async () => {
    const { presenter, target, run } = await setup(fleshGore);
    presenter.handle([hit(10, 90)]);
    expect(presenter.stats.blood).toBeGreaterThan(0);
    // A few small marks where droplets come down, not one big splat.
    expect(presenter.stats.decals).toBeGreaterThanOrEqual(1);
    expect(presenter.stats.decals).toBeLessThanOrEqual(3);
    presenter.handle([hit(40, 0), defeated]);
    (target as { defeated: boolean }).defeated = true;
    expect(presenter.stats.pieces).toBe(1);
    expect(
      target.character!.isSevered('UpperArm.L') || target.character!.isSevered('UpperArm.R'),
    ).toBe(true);
    run(3);
    // A graphic death: the body is shown, with a pool under it; never faded.
    expect(presenter.treating(TARGET)).toBe('COLLAPSE');
    expect(target.character!.opacity).toBe(1);
  });

  it('sprays from the struck surface, on along the blow, and is gone within 0.35 s', async () => {
    const { presenter, target, run } = await setup(fleshGore);
    const chest = target.character!.boneWorldPosition('Chest', new Vector3())!;
    presenter.handle([hit(30, 70)]);
    expect(presenter.stats.sprays).toBe(1);
    const drops = presenter.root.getObjectByName('blood') as InstancedMesh;
    const mist = presenter.root.getObjectByName('blood-mist') as InstancedMesh;
    run(0.05);
    expect(drops.count).toBeGreaterThan(0);
    expect(drops.count).toBeLessThanOrEqual(16);
    expect(mist.count).toBeGreaterThan(0);
    const m = drops.instanceMatrix.array;
    for (let k = 0; k < drops.count; k++) {
      const x = m[k * 16 + 12]!;
      const y = m[k * 16 + 13]!;
      // The attacker stands at -x: the spray starts on the chest's front and glances off round
      // the body, a short way, at chest height (not hanging in the air away from it).
      expect(x).toBeGreaterThan(chest.x - 0.14);
      expect(x).toBeLessThan(chest.x + 0.3);
      expect(Math.abs(y - chest.y)).toBeLessThan(0.25);
      expect(Math.abs(m[k * 16 + 14]! - chest.z)).toBeLessThan(0.25);
      // Off the body, not inside it (the chest's surface is about 0.12 m out from the bone).
      expect(Math.hypot(x - chest.x, m[k * 16 + 14]! - chest.z)).toBeGreaterThan(0.12);
    }
    run(0.35);
    expect(presenter.stats.blood).toBe(0);
    expect(mist.count).toBe(0);
  });

  it('REQUIRED: a downed TEEN never shows dismemberment or heavy blood, and fades', async () => {
    const { presenter, target, run } = await setup(playerGore('TEEN'));
    presenter.handle([hit(10, 90), hit(60, 0, { hitLocation: 'HEAD' }), defeated]);
    (target as { defeated: boolean }).defeated = true;
    run(3);
    expect(presenter.stats.pieces).toBe(0);
    expect(presenter.stats.decals).toBe(0);
    for (const bone of ['Head', 'UpperArm.L', 'UpperArm.R', 'LowerLeg.L', 'LowerLeg.R'])
      expect(target.character!.isSevered(bone)).toBe(false);
    expect(presenter.treating(TARGET)).toBe('FADE');
    expect(target.character!.opacity).toBeLessThan(0.5);
  });

  it('Reduce gore: an adult enemy fades, and nothing is severed or pooled', async () => {
    const { presenter, target, run } = await setup(fleshGore, { reduceGore: true });
    presenter.handle([hit(60, 0, { hitLocation: 'HEAD' }), defeated]);
    (target as { defeated: boolean }).defeated = true;
    run(3);
    expect(presenter.stats.pieces).toBe(0);
    expect(presenter.stats.decals).toBe(0);
    expect(presenter.treating(TARGET)).toBe('FADE');
    expect(target.character!.opacity).toBeLessThan(0.5);
  });

  it('undoes the treatment when the fighter is up again', async () => {
    const { presenter, target, run } = await setup(fleshGore);
    presenter.handle([hit(40, 0), defeated]);
    (target as { defeated: boolean }).defeated = true;
    run(1);
    (target as { defeated: boolean }).defeated = false;
    run(0.2);
    expect(presenter.treating(TARGET)).toBe('NONE');
    expect(
      target.character!.isSevered('UpperArm.L') || target.character!.isSevered('UpperArm.R'),
    ).toBe(false);
  });
});
