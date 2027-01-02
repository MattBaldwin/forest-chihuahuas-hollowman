/**
 * Combat presentation end to end on the real player body (#40): the authority's events in, the
 * pooled effects out. The gore decisions themselves are table-tested in `gore-treatment.test.ts`;
 * this checks that the presenter shows exactly what they decide, and nothing for a teen.
 */
import { combatFeedbackFor, GoreProfileType, gorePolicyFor, loadGameContent } from '@fch/content';
import type { AgeBand, EntityId, EntityState, SimEvent } from '@fch/protocol';
import {
  Color,
  type DataTexture,
  type InstancedMesh,
  type Material,
  Matrix4,
  type MeshStandardMaterial,
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { ghostRimUniforms } from '../src/characters/ghost-rim';
import {
  type CombatFeedback,
  CombatPresenter,
  type FighterGore,
  type PresentedFighter,
} from '../src/combat-fx/combat-presenter';
import { GoreLookup } from '../src/combat-fx/fighters';
import { blowFor } from '../src/combat-fx/swing-for';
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

const feedback = combatFeedbackFor(content);
const ATTACKER = 1 as EntityId;
const TARGET = 2 as EntityId;

async function setup(
  gore: FighterGore,
  settings: Partial<GoreSettings & ImpactSettings> = {},
  feedback?: CombatFeedback,
  random: () => number = () => 0.5,
) {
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
  const sounds: string[] = [];
  /** Whose figures are in the scene. */
  const drawn = new Set([ATTACKER, TARGET]);
  const presenter = new CombatPresenter({
    sound: (id) => sounds.push(id),
    fighter: (id) => (!drawn.has(id) ? null : id === ATTACKER ? attacker : target),
    fighterIds: () => drawn,
    localId: () => ATTACKER,
    groundAt: () => 0,
    settings: () => ({
      reduceGore: false,
      impactEffects: 'FULL',
      reducedMotion: false,
      ...settings,
    }),
    random,
    feedback,
    blowFor: (move, step) => blowFor(content, move, step),
  });
  const camera = new PerspectiveCamera();
  const run = (seconds: number) => {
    for (let t = 0; t < seconds; t += 0.05) presenter.update(0.05, camera);
  };
  return { presenter, attacker, target, run, camera, sounds, drawn };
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
  it('shows and sounds a blow on the frame its drawn weapon arrives, not before (#310)', async () => {
    const { presenter, attacker, camera, sounds } = await setup(fleshGore, {}, feedback);
    let striking = true;
    Object.defineProperty(attacker.character!, 'striking', { get: () => striking });
    presenter.handle([hit(20, 80)]);
    presenter.update(1 / 60, camera);
    presenter.update(1 / 60, camera);
    expect(presenter.stats.flashes).toBe(0);
    expect(presenter.stats.blood).toBe(0);
    expect(sounds).toEqual([]);
    striking = false;
    presenter.update(1 / 60, camera);
    expect(presenter.stats.flashes).toBe(1);
    expect(presenter.stats.blood).toBeGreaterThan(0);
    expect(sounds).toEqual([feedback.sounds!.blow]);
  });

  it('a blow on a body whose bones are nowhere still lands at a place (#310)', async () => {
    const { presenter, target, camera, attacker } = await setup(fleshGore, {}, feedback);
    const at: number[][] = [];
    Object.assign(presenter as unknown as { options: object }, {
      options: {
        ...(presenter as unknown as { options: object }).options,
        sound: (_: string, { x, y, z }: Vector3) => at.push([x, y, z]),
      },
    });
    const bones = target.character!.trunk!;
    for (const b of [bones.hips, bones.head]) b.matrixWorld.elements.fill(Number.NaN);
    target.character!.boneWorldPosition = (_, out) => out.set(Number.NaN, Number.NaN, Number.NaN);
    presenter.handle([hit(20, 80)]);
    presenter.update(1 / 60, camera);
    expect(at).toEqual([[0, 1.2, 0]]);
    // Not even where they stand is known: by the one who struck.
    target.root.position.x = Number.NaN;
    presenter.handle([hit(20, 60)]);
    presenter.update(1 / 60, camera);
    expect(at[1]).toEqual([attacker.root.position.x, 1.2, 0]);
  });

  it('a blow that cannot be shown is not tried again in every picture (#310)', async () => {
    const { presenter, attacker, camera, run, sounds } = await setup(fleshGore, {}, feedback);
    let striking = true;
    Object.defineProperty(attacker.character!, 'striking', { get: () => striking });
    presenter.handle([hit(20, 80)]);
    const own = presenter as unknown as { present(e: SimEvent): void };
    const { present } = own;
    own.present = () => {
      throw new Error('no');
    };
    striking = false;
    expect(() => presenter.update(1 / 60, camera)).toThrow('no');
    own.present = present;
    expect(() => run(0.5)).not.toThrow();
    expect(sounds).toEqual([]);
    // The next one is shown as ever.
    presenter.handle([hit(20, 60)]);
    expect(sounds).toHaveLength(1);
  });

  const attack = (move: string, step = 0, by = ATTACKER): SimEvent =>
    ({
      type: 'ATTACK_STARTED',
      tick: 1,
      entityId: by,
      move,
      step,
      windupMs: 100,
      activeMs: 100,
      recoveryMs: 300,
    }) as SimEvent;

  it.each([
    ['moveset.club:LIGHT', 0, hit(10, 50), 'stick-body-light'],
    ['moveset.club:LIGHT', 1, hit(10, 50), 'stick-body-light'],
    ['moveset.club:LIGHT', 2, hit(10, 50), 'stick-body-chain'],
    ['moveset.club:HEAVY', 0, hit(10, 50), 'stick-body-heavy'],
    ['moveset.club:LIGHT', 0, hit(10, 0), 'stick-body-kill'],
    ['moveset.fists:LIGHT', 0, hit(10, 50), 'fist-body-light'],
    ['moveset.hand-stone:LIGHT', 0, hit(10, 50), 'rock-body-light'],
    ['moveset.heavy-two-handed:HEAVY', 0, hit(10, 50), 'maul-body-heavy'],
    ['moveset.claws:LIGHT', 0, hit(10, 50, { blocked: true }), 'fist-body-light'],
  ])('%s (%i) sounds of what strikes and how hard (#487)', async (move, step, event, sound) => {
    const { presenter, sounds } = await setup(fleshGore, {}, feedback);
    presenter.handle([attack(move, step), event]);
    expect(sounds).toEqual([`sound.blow-${sound}`]);
  });

  it('sounds of what is struck: a player, a weapon held against it, wood (#487)', async () => {
    const { presenter, target, sounds } = await setup(fleshGore, {}, feedback);
    const blows = { struck: 'PLAYER', caught: 'GUARD', unarmed: 'FIST' };
    Object.assign(target, { blows });
    presenter.handle([attack('moveset.claws:LIGHT'), hit(10, 50), hit(2, 50, { blocked: true })]);
    presenter.handle([
      { type: 'ATTACK_PARRIED', tick: 1, entityId: TARGET, sourceId: ATTACKER } as SimEvent,
    ]);
    Object.assign(target, { blows: { ...blows, struck: 'WOOD' } });
    presenter.handle([attack('moveset.club:LIGHT'), hit(10, 50)]);
    expect(sounds).toEqual(
      ['claw-player-light', 'guard-wood-light', 'guard-wood-light', 'stick-wood-light'].map(
        (s) => `sound.blow-${s}`,
      ),
    );
  });

  it('keeps the sound of its own attack for a blow shown after the next began (#487)', async () => {
    const { presenter, attacker, camera, sounds } = await setup(fleshGore, {}, feedback);
    let striking = true;
    Object.defineProperty(attacker.character!, 'striking', { get: () => striking });
    presenter.handle([attack('moveset.club:HEAVY'), hit(20, 80)]);
    presenter.handle([attack('moveset.club:LIGHT')]);
    striking = false;
    presenter.update(1 / 60, camera);
    expect(sounds).toEqual(['sound.blow-stick-body-heavy']);
  });

  it('without a weapon of its own a dog bites and a person punches (#487)', async () => {
    const { presenter, attacker, sounds } = await setup(fleshGore, {}, feedback);
    const of = { struck: 'FLESH', caught: 'ARMS' };
    Object.assign(attacker, { blows: { ...of, unarmed: 'TEETH' } });
    presenter.handle([attack('moveset.unarmed:LIGHT'), hit(5, 50)]);
    Object.assign(attacker, { blows: { ...of, unarmed: 'FIST' } });
    presenter.handle([attack('moveset.unarmed:LIGHT'), hit(5, 40)]);
    expect(sounds).toEqual(['sound.blow-bite-body-light', 'sound.blow-fist-body-light']);
  });

  it('is heard to fall once it lies, and only then (#487)', async () => {
    const { presenter, target, camera, sounds } = await setup(fleshGore, {}, feedback);
    presenter.handle([hit(20, 0), defeated]);
    target.defeated = true;
    const hips = target.character!.trunk!.hips;
    const lying = (now: boolean) => {
      target.character!.root.updateWorldMatrix(true, true);
      const at = hips.getWorldPosition(new Vector3());
      target.character!.root.position.y += (now ? 0.1 : 0.9) - at.y;
    };
    const falls = () => sounds.filter((s) => s === feedback.sounds!.fall).length;
    lying(false);
    presenter.update(0.1, camera);
    expect(falls()).toBe(0);
    lying(true);
    presenter.update(0.1, camera);
    presenter.update(0.1, camera);
    expect(falls()).toBe(1);
  });

  it('a miss is only its swing (#487)', async () => {
    const { presenter, sounds, run } = await setup(fleshGore, {}, feedback);
    presenter.handle([attack('moveset.club:LIGHT')]);
    run(1);
    expect(sounds.filter((s) => s !== feedback.sounds!.swing)).toEqual([]);
  });

  it.each([
    ['on the far side is drawn over the body it is on', 3, 0],
    ['on the near side stays where it is', -3, -1],
  ])('a wound %s (#372)', async (_, from, nearest) => {
    const { presenter, camera } = await setup(fleshGore, {}, feedback);
    camera.position.set(from, 1.2, 0);
    camera.updateMatrixWorld();
    presenter.update(1 / 60, camera);
    presenter.handle([hit(20, 80)]); // struck from x = -1, standing at 0
    presenter.update(1 / 60, camera);
    const flash = presenter.root.getObjectByName('block-flash') as InstancedMesh;
    expect(flash.count).toBe(1);
    const x = flash.instanceMatrix.array[12]!;
    // Past the body's own front, or (seen from there) between the skin and the one who struck.
    if (from > 0) expect(x).toBeGreaterThan(0.3);
    else expect(x).toBeLessThan(0);
    expect(x).toBeGreaterThan(nearest);
  });

  it.each([
    ['blood-drops', fleshGore],
    ['blood', playerGore('TEEN')],
  ] as const)(
    'struck from the front and seen from behind, the %s leave beside the body and never lie on its back (#310)',
    async (name, gore) => {
      let seed = 5;
      const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      const { presenter, camera } = await setup(gore, {}, feedback, random);
      camera.position.set(3, 1.2, 0);
      camera.updateMatrixWorld();
      presenter.update(1 / 60, camera);
      presenter.handle([hit(30, 70)]); // from x = -1, on one who stands at 0
      const mesh = presenter.root.getObjectByName(name) as InstancedMesh;
      let beside = 0;
      for (let f = 0; f < 30; f++) {
        presenter.update(1 / 60, camera);
        const m = mesh.instanceMatrix.array;
        for (let i = 0; i < mesh.count; i++) {
          const [x, z] = [m[i * 16 + 12]!, m[i * 16 + 14]!];
          if (Math.abs(z) > 0.25) beside++;
          else expect(x, `picture ${f}: in front of its back`).toBeLessThan(0.05);
        }
      }
      expect(beside, 'drops seen beside the body').toBeGreaterThan(0);
    },
  );

  it('never holds a blow back for long, and thuds only when one lands', async () => {
    const { presenter, attacker, run, sounds } = await setup(fleshGore, {}, feedback);
    Object.defineProperty(attacker.character!, 'striking', { get: () => true });
    presenter.handle([hit(20, 80)]);
    run(0.25);
    expect(sounds).toHaveLength(1);
    presenter.handle([hit(4, 76, { blocked: true })]);
    run(0.25);
    expect(sounds).toHaveLength(1);
  });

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

  it('throws a severed part off flat: never up over the head, and down within 0.9 s (#372)', async () => {
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 6; i++) {
      const { presenter, target, run } = await setup(fleshGore, {}, undefined, random);
      const head = target.character!.boneWorldPosition('Head', new Vector3())!.y;
      const before = new Set(presenter.root.children);
      presenter.handle([hit(40, 0), defeated]);
      const piece = presenter.root.children.find((c) => !before.has(c))!;
      const from = piece.position.clone();
      let top = -Infinity;
      for (let t = 0; t < 0.9; t += 1 / 30) {
        run(1 / 30);
        top = Math.max(top, piece.position.y);
      }
      expect(top - from.y, 'rises (m)').toBeLessThan(0.06);
      expect(top, 'under the head').toBeLessThan(head);
      expect(piece.position.y, 'on the ground').toBeLessThan(0.35);
      expect(Math.hypot(piece.position.x - from.x, piece.position.z - from.z)).toBeGreaterThan(0.8);
    }
  });

  it('sprays adult blood from the struck surface, as drops after the flash, gone within 0.6 s', async () => {
    // A seeded spread of random draws (the default 0.5 would make every drop alike).
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    const { presenter, target, run } = await setup(fleshGore, {}, undefined, random);
    const chest = target.character!.boneWorldPosition('Chest', new Vector3())!;
    presenter.handle([hit(30, 70)]);
    expect(presenter.stats.sprays).toBe(1);
    const drops = presenter.root.getObjectByName('blood-drops') as InstancedMesh;
    const mist = presenter.root.getObjectByName('blood-mist') as InstancedMesh;
    // The flash first: no drop is drawn yet (each waits a moment, drawn at zero size).
    presenter.update(0.005, new PerspectiveCamera());
    const m = drops.instanceMatrix.array;
    const drawn = () =>
      Array.from({ length: drops.count }, (_, k) => k).filter((k) => m[k * 16 + 15] !== 0);
    expect(drops.count).toBeGreaterThan(16);
    expect(drawn()).toEqual([]);
    run(0.1);
    expect(drawn().length).toBe(drops.count);
    expect(drops.count).toBeLessThanOrEqual(32);
    expect(mist.count).toBeGreaterThan(0);
    for (const k of drawn()) {
      const x = m[k * 16 + 12]!;
      const y = m[k * 16 + 13]!;
      const z = m[k * 16 + 14]!;
      // Near the chest, at about its height, a short way out (not hanging far off in the air)...
      expect(Math.hypot(x - chest.x, y - chest.y, z - chest.z)).toBeLessThan(0.5);
      // ...and off the body, not inside it.
      expect(Math.hypot(x - chest.x, z - chest.z)).toBeGreaterThan(0.08);
    }
    // Sizes vary: mostly small drops, a few bigger streaks (widths in the instance matrices).
    const widths = drawn().map((k) => Math.hypot(m[k * 16]!, m[k * 16 + 1]!, m[k * 16 + 2]!));
    expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThan(1.8);
    run(0.6);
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

  it('a downed player who can still be revived stays nearly solid; the dead fade deep', async () => {
    // #296 round 12 review: at the old single floor (0.22) a teammate to save read as a head and
    // a faint outline. The treatment is still the fade (no gore added); only how far it goes.
    const down = await setup(playerGore('TEEN'));
    down.presenter.handle([hit(60, 0), defeated]);
    Object.assign(down.target, { defeated: true, revivable: true });
    down.run(3);
    expect(down.presenter.treating(TARGET)).toBe('FADE');
    // Faded, never solid: bible non-negotiable 8 (TEEN downed states use cut-away or fade).
    expect(down.target.character!.opacity).toBeGreaterThanOrEqual(0.879);
    expect(down.target.character!.opacity).toBeLessThan(1);
    // Their bleed-out ends (dead): the same body fades on to the deep floor.
    Object.assign(down.target, { revivable: false });
    down.run(0.1);
    expect(down.target.character!.opacity).toBeCloseTo(0.22, 2);

    const dead = await setup(fleshGore, { reduceGore: true });
    dead.presenter.handle([hit(60, 0), defeated]);
    (dead.target as { defeated: boolean }).defeated = true;
    dead.run(3);
    expect(dead.target.character!.opacity).toBeCloseTo(0.22, 2);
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

  it('lets a pool come out from under a body and go on spreading for seconds', async () => {
    const { presenter, run } = await setup(fleshGore);
    presenter.handle([defeated]);
    const mesh = presenter.root.getObjectByName('blood-decals') as InstancedMesh;
    const wide = () => Math.hypot(...Array.from(mesh.instanceMatrix.array).slice(0, 3));
    run(0.8);
    expect(wide(), 'not before the body lies').toBe(0);
    run(1.2);
    const early = wide();
    expect(early).toBeGreaterThan(0.2);
    run(2);
    const later = wide();
    expect(later).toBeGreaterThan(early * 1.3);
    run(5);
    expect(wide()).toBeGreaterThan(later * 1.1);
  });

  it('has the pool come out from under the chest, wherever that comes down (#326)', async () => {
    const { presenter, target, run } = await setup(fleshGore);
    const chest = new Vector3(0.7, 1.2, -0.4);
    target.character!.boneWorldPosition = (_: string, out: Vector3) => out.copy(chest);
    presenter.handle([defeated]);
    run(0.3);
    chest.set(1.1, 0.2, -0.9);
    run(2);
    const mesh = presenter.root.getObjectByName('blood-decals') as InstancedMesh;
    const at = () => [mesh.instanceMatrix.array[12], mesh.instanceMatrix.array[14]];
    expect(at()[0]).toBeCloseTo(1.1);
    expect(at()[1]).toBeCloseTo(-0.9);
    // Once it is to be seen it lies still, whatever becomes of the body.
    chest.set(3, 0.2, 3);
    run(1);
    expect(at()[0]).toBeCloseTo(1.1);
  });

  it('keeps blood on the ground dark red, never black, in the light of the moon or a fire', async () => {
    const { presenter } = await setup(fleshGore);
    presenter.handle([defeated]);
    const mesh = presenter.root.getObjectByName('blood-decals') as InstancedMesh;
    const { map, metalness } = mesh.material as MeshStandardMaterial;
    const texels = (map as DataTexture).image.data as Uint8Array;
    const shade = new Color();
    let darkest = 1;
    for (let i = 0; i < texels.length; i += 4)
      if (texels[i + 3]! > 128)
        darkest = Math.min(darkest, shade.setRGB(texels[i]! / 255, 0, 0, SRGBColorSpace).r);
    const own = new Color().fromArray(mesh.instanceColor!.array).multiplyScalar(darkest);
    const blood = own.clone().multiplyScalar(1 - metalness);
    // What it gives back of each light, matte and as sheen. (The ground gives back about a tenth.)
    const sheen = (of: number) => 0.04 * (1 - metalness) + of * metalness;
    const back = { r: blood.r + sheen(own.r), b: blood.b + sheen(own.b) };
    expect(back.r).toBeGreaterThan(0.1);
    expect(back.r).toBeLessThan(0.24);
    // Moonlight has three times as much blue as red. A white sheen took it, and it was magenta.
    expect(back.r / 3).toBeGreaterThan(back.b * 1.2);
  });

  describe('phone readability (#251)', () => {
    /** The widest drawn quad of a pool (its instance matrix's side axis). */
    const widest = (presenter: CombatPresenter, name: string) => {
      const mesh = presenter.root.getObjectByName(name) as InstancedMesh;
      const m = mesh.instanceMatrix.array;
      let w = 0;
      for (let i = 0; i < mesh.count; i++) {
        w = Math.max(w, Math.hypot(m[i * 16]!, m[i * 16 + 1]!, m[i * 16 + 2]!));
      }
      return w;
    };

    it('flashes where a blow meets a block, even one that absorbs it all, sized on the screen', async () => {
      const { presenter, camera } = await setup(fleshGore, {}, feedback);
      presenter.setViewport(390);
      camera.position.set(0, 1.6, 4);
      camera.updateMatrixWorld();
      presenter.handle([hit(0, 100, { blocked: true })]);
      expect(presenter.stats.sparks).toBeGreaterThan(0);
      expect(presenter.stats.flashes).toBe(1);
      presenter.update(0.001, camera);
      // About `px` of a 390 px tall view at ~4 m (the fade swells it a little from 70%).
      const perPx = (2 * Math.tan((camera.fov * Math.PI) / 360)) / 390;
      const flash = widest(presenter, 'block-flash');
      expect(flash).toBeGreaterThan(feedback.blockFlash.px * perPx * 3.5 * 0.65);
      expect(flash).toBeLessThan(feedback.blockFlash.px * perPx * 4.5);
      // It is a flash: gone within its time.
      presenter.update(feedback.blockFlash.seconds + 0.01, camera);
      expect(presenter.stats.flashes).toBe(0);
    });

    it('without feedback, no flash and no floor (the presenter stays generic)', async () => {
      const { presenter } = await setup(fleshGore);
      presenter.handle([hit(5, 95, { blocked: true })]);
      expect(presenter.stats.flashes).toBe(0);
    });

    it('keeps droplets readable far from the camera, by blood level, and a teen spatter stays small', async () => {
      const far = async (gore: FighterGore) => {
        // A spread of draws, so the adult spray has its few drops at the level's floor.
        let seed = 5;
        const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
        const { presenter, camera } = await setup(gore, {}, feedback, random);
        presenter.setViewport(390);
        camera.position.set(0, 1.2, 12);
        camera.updateMatrixWorld();
        presenter.handle([hit(30, 70)]);
        presenter.update(0.1, camera);
        const w = Math.max(widest(presenter, 'blood'), widest(presenter, 'blood-drops'));
        return { w, count: presenter.stats.blood, camera };
      };
      const adult = await far(fleshGore);
      const teen = await far(playerGore('TEEN'));
      const perPx = (2 * Math.tan((adult.camera.fov * Math.PI) / 360)) / 390;
      // 12 m out, a 3-4 cm droplet would be about a pixel; the floor holds it at its level's size.
      expect(adult.w).toBeGreaterThanOrEqual(feedback.bloodMinPx.FULL * perPx * 11 * 0.9);
      expect(teen.w).toBeLessThan(adult.w);
      // The floor sizes what the policy allows; it never adds droplets.
      expect(teen.count).toBeLessThanOrEqual(4);
      expect(teen.count).toBeLessThan(adult.count);
    });

    it('gives a faded body a rim, only while faded, in its own program variant', async () => {
      const { presenter, target, run } = await setup(playerGore('TEEN'), {}, feedback);
      const material = () => {
        let m: { customProgramCacheKey(): string; userData: Record<string, unknown> } | null = null;
        target.character!.body.traverse((o) => {
          const mat = (o as { material?: { isMeshStandardMaterial?: boolean } }).material;
          if (!m && mat?.isMeshStandardMaterial) m = mat as never;
        });
        return m!;
      };
      // Its own materials, as a player's appearance gives it (the test rig's clones share theirs).
      target.character!.body.traverse((o) => {
        const mesh = o as { material?: Material | Material[] };
        if (mesh.material && !Array.isArray(mesh.material)) mesh.material = mesh.material.clone();
      });
      const standing = material().customProgramCacheKey();
      expect(ghostRimUniforms.uFchGhost.value.x).toBeCloseTo(feedback.fadeRim.strength);
      presenter.handle([hit(100, 0), defeated]);
      (target as { defeated: boolean }).defeated = true;
      run(3);
      const faded = material().customProgramCacheKey();
      expect(faded).not.toBe(standing);
      expect(faded.endsWith('|ghost')).toBe(true);
      presenter.revive(TARGET);
      // Standing again: exactly the program it had (nothing new compiles mid-play).
      expect(material().customProgramCacheKey()).toBe(standing);
    });

    /** Every blood instance drawn (droplets, mist, ground marks): matrices and colours. */
    const bloodDrawn = (presenter: CombatPresenter) =>
      ['blood', 'blood-mist', 'blood-decals'].map((name) => {
        const mesh = presenter.root.getObjectByName(name) as InstancedMesh;
        return {
          name,
          count: mesh.count,
          matrices: Array.from(mesh.instanceMatrix.array),
          colors: Array.from(mesh.instanceColor!.array),
        };
      });
    const goreOf = (band: AgeBand) =>
      new GoreLookup(content).forEntity({
        kind: 'PLAYER',
        player: { appearance: { ageBand: band } },
      } as unknown as EntityState);
    /** The gore a fighter had before #251's air colour and entry splash. */
    const asOnMain = (g: FighterGore): FighterGore => ({
      rules: g.rules,
      bloodColor: g.bloodColor,
      woundColor: g.woundColor,
    });
    const bleed = async (gore: FighterGore, settings: Partial<GoreSettings> = {}) => {
      const { presenter, camera } = await setup(gore, settings, feedback);
      presenter.setViewport(390);
      camera.position.set(0, 1.6, 4);
      camera.updateMatrixWorld();
      presenter.handle([hit(30, 70)]);
      for (let i = 0; i < 6; i++) presenter.update(0.04, camera);
      return { presenter, camera, stats: presenter.stats, drawn: bloodDrawn(presenter) };
    };

    it('REQUIRED: a TEEN bleeds exactly as on main: same droplets, colour and ground marks', async () => {
      const teen = goreOf('TEEN');
      // Real content gives the teen the adult profile's air colour and splash...
      expect(teen.sprayColor).toBeDefined();
      expect(teen.entrySplash).toBeGreaterThan(0);
      const now = await bleed(teen);
      const main = await bleed(asOnMain(teen));
      // ...and none of it reaches a teen's MINIMAL blood.
      expect(now.stats.blood).toBeGreaterThan(0);
      // None of it in adult blood's pool.
      expect((now.presenter.root.getObjectByName('blood-drops') as InstancedMesh).count).toBe(0);
      expect(now.stats.blood).toBe(main.stats.blood);
      expect(now.stats.decals).toBe(main.stats.decals);
      expect(now.drawn).toEqual(main.drawn);
    });

    it('Reduce gore keeps an adult at MINIMAL blood exactly as on main too', async () => {
      const adult = goreOf('ADULT');
      const now = await bleed(adult, { reduceGore: true });
      const main = await bleed(asOnMain(adult), { reduceGore: true });
      expect(now.drawn).toEqual(main.drawn);
    });

    it("an adult's spray is the profile's air colour, and a share leaves back out of the entry", async () => {
      const adult = goreOf('ADULT');
      expect(adult.rules.bloodLevel === 'LIGHT' || adult.rules.bloodLevel === 'FULL').toBe(true);
      const { presenter, camera } = await setup(adult, {}, feedback);
      presenter.handle([hit(30, 70)]);
      const mesh = presenter.root.getObjectByName('blood-drops') as InstancedMesh;
      const xs = () =>
        Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.array[i * 16 + 12]!);
      presenter.update(0.08, camera);
      const a = xs();
      presenter.update(0.02, camera);
      const b = xs();
      // The attacker stands at -x: droplets moving that way are the entry splash.
      const back = a.filter((x, i) => b[i]! < x).length;
      expect(back).toBe(Math.round(mesh.count * adult.entrySplash!));
      expect(back).toBeLessThan(mesh.count / 2);
      // Redder in the air (the palette's blood) than a teen's spatter, which keeps the dark red.
      const teenRed = (await bleed(goreOf('TEEN'))).drawn[0]!.colors[0]!;
      expect(mesh.instanceColor!.array[0]!).toBeGreaterThan(teenRed * 1.2);
      // Not greyed: with no screen hook, the profile's spray colour (each drop a shade of it).
      const want = new Color(adult.sprayColor!);
      const c = mesh.instanceColor!.array;
      expect(c[1]! / c[0]!).toBeCloseTo(want.g / want.r, 5);
      expect(c[0]!).toBeLessThanOrEqual(want.r + 1e-6);
      expect(c[0]!).toBeGreaterThanOrEqual(want.r * feedback.adultDrops.shadeMin - 1e-6);
    });

    it('throws a FULL spray of mixed drops at phone size, not confetti: widths span 2.5x', async () => {
      let seed = 11;
      const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      const { presenter, camera } = await setup(fleshGore, {}, feedback, random);
      presenter.setViewport(390);
      // The follow camera's distance, about 3.5 m from the target.
      camera.position.set(-3.2, 1.6, 1.2);
      camera.lookAt(0, 1.3, 0);
      camera.updateMatrixWorld();
      presenter.handle([hit(30, 70)]);
      presenter.update(0.07, camera);
      const mesh = presenter.root.getObjectByName('blood-drops') as InstancedMesh;
      const m = mesh.instanceMatrix.array;
      const widths: number[] = [];
      const lengths: number[] = [];
      for (let k = 0; k < mesh.count; k++) {
        if (m[k * 16 + 15] === 0) continue;
        widths.push(Math.hypot(m[k * 16]!, m[k * 16 + 1]!, m[k * 16 + 2]!));
        lengths.push(Math.hypot(m[k * 16 + 4]!, m[k * 16 + 5]!, m[k * 16 + 6]!));
      }
      expect(widths.length).toBeGreaterThan(30);
      expect(Math.max(...widths) / Math.min(...widths)).toBeGreaterThanOrEqual(2.5);
      // Streaks read as streaks at their floor: some drops are much longer than wide.
      const aspects = widths.map((w, i) => lengths[i]! / w);
      expect(aspects.filter((a) => a >= 2.5).length).toBeGreaterThan(0);
      // A streak is never wider than the fine floor unless its own world size is (no fat ovals).
      const dist = camera.position.distanceTo(new Vector3(0, 1.3, 0));
      const perPx = (2 * Math.tan((camera.fov * Math.PI) / 360)) / 390;
      const fine = feedback.adultDrops.smallMaxPx * perPx * dist * 1.25;
      const maxStreakWorld = 0.028;
      aspects.forEach((a, i) => {
        if (a >= 2.5) expect(widths[i]!).toBeLessThanOrEqual(Math.max(fine, maxStreakWorld));
      });
      // Shades vary, so overlapping drops don't merge into one patch.
      const reds = Array.from({ length: mesh.count }, (_, k) => mesh.instanceColor!.array[k * 3]!);
      expect(Math.min(...reds) / Math.max(...reds)).toBeLessThan(0.8);
    });

    it('leaves drops of many sizes on the ground, none as long as a leaf: no petals (#310)', async () => {
      let seed = 5;
      const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
      const { presenter } = await setup(fleshGore, {}, feedback, random);
      for (let blow = 0; blow < 5; blow++) {
        presenter.handle([hit(30, 70)]);
        for (let i = 0; i < 30; i++) presenter.update(0.05, new PerspectiveCamera());
      }
      const mesh = presenter.root.getObjectByName('blood-decals') as InstancedMesh;
      const m = new Matrix4();
      const size = new Vector3();
      const wide: number[] = [];
      const long: number[] = [];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        size.setFromMatrixScale(m);
        if (size.x === 0) continue;
        wide.push(size.x);
        long.push(size.z / size.x);
      }
      expect(wide.length).toBeGreaterThan(9);
      expect(Math.max(...wide) / Math.min(...wide)).toBeGreaterThan(2.5);
      expect(Math.max(...long) - Math.min(...long)).toBeGreaterThan(0.1);
      expect(Math.max(...long)).toBeLessThan(1.4);
    });

    it('flashes small and pale where a blow lands, for every age band, and not on a miss', async () => {
      for (const band of ['TEEN', 'ADULT'] as const) {
        const { presenter, camera } = await setup(goreOf(band), {}, feedback);
        presenter.setViewport(390);
        camera.position.set(0, 1.6, 4);
        camera.updateMatrixWorld();
        presenter.handle([hit(20, 80)]);
        expect(presenter.stats.flashes).toBe(1);
        presenter.update(0.001, camera);
        const perPx = (2 * Math.tan((camera.fov * Math.PI) / 360)) / 390;
        const flash = widest(presenter, 'block-flash');
        expect(flash).toBeLessThan(feedback.blockFlash.px * perPx * 3.5 * 0.65);
        expect(flash).toBeGreaterThan(feedback.hitFlash.px * perPx * 3.5 * 0.5);
        presenter.update(feedback.hitFlash.seconds + 0.01, camera);
        expect(presenter.stats.flashes).toBe(0);
        presenter.handle([hit(0, 80)]);
        expect(presenter.stats.flashes).toBe(0);
      }
    });

    it('flashes a blow the player takes smaller and redder than one they give', async () => {
      const seen = [];
      for (const [entityId, sourceId] of [
        [TARGET, ATTACKER],
        [ATTACKER, TARGET],
      ]) {
        const { presenter, camera } = await setup(fleshGore, {}, feedback);
        presenter.setViewport(390);
        camera.position.set(-0.5, 1.6, 4);
        camera.updateMatrixWorld();
        presenter.handle([hit(20, 80, { entityId, sourceId } as Partial<SimEvent>)]);
        presenter.update(0.001, camera);
        const mesh = presenter.root.getObjectByName('block-flash') as InstancedMesh;
        const [r, , b] = mesh.instanceColor!.array;
        seen.push({ wide: widest(presenter, 'block-flash'), red: r! / b! });
      }
      const [given, taken] = seen as [(typeof seen)[0], (typeof seen)[0]];
      expect(taken.wide).toBeGreaterThan(0);
      expect(taken.wide).toBeLessThan(given.wide * 0.85);
      expect(taken.red).toBeGreaterThan(given.red * 4);
    });
  });
});

/** Each leaves the target lying there with no word of it to come: the word came to nobody (#326). */
const missed = {
  'down before their figure is there': ({ presenter, target, run, drawn }: Stage) => {
    drawn.delete(TARGET);
    run(0.2);
    target.defeated = true;
    presenter.handle([hit(40, 0), defeated]);
    run(0.2);
    drawn.add(TARGET);
  },
  'back in range while down': ({ presenter, target, run, drawn }: Stage) => {
    run(0.2);
    drawn.delete(TARGET);
    presenter.forget(TARGET);
    target.defeated = true;
    presenter.handle([hit(40, 0), defeated]);
    run(0.2);
    drawn.add(TARGET);
  },
  'down long before one joins': ({ target }: Stage) => {
    target.defeated = true;
  },
};
type Stage = Awaited<ReturnType<typeof setup>>;

describe('someone down whose fall was not seen (#326)', () => {
  const names = Object.keys(missed) as (keyof typeof missed)[];

  it.each(names)('a teen fades, with no blood and no pool: %s', async (how) => {
    const all = await setup(playerGore('TEEN'));
    missed[how](all);
    all.run(0.05);
    // (At once: it is over already.)
    expect(all.presenter.treating(TARGET)).toBe('FADE');
    expect(all.target.character!.opacity).toBeLessThan(0.3);
    all.run(3);
    expect(all.presenter.treating(TARGET)).toBe('FADE');
    const { blood, decals, pieces } = all.presenter.stats;
    expect({ blood, decals, pieces }).toEqual({ blood: 0, decals: 0, pieces: 0 });
  });

  it.each(names)('an adult keeps the treatment of their own rules: %s', async (how) => {
    const seen = await setup(playerGore('ADULT'));
    seen.presenter.handle([defeated]);
    const own = seen.presenter.treating(TARGET);
    expect(own).not.toBe('NONE');
    const all = await setup(playerGore('ADULT'));
    missed[how](all);
    all.run(0.05);
    expect(all.presenter.treating(TARGET)).toBe(own);
    expect(all.presenter.stats.decals).toBe(0);
  });

  it('a creature lies there as one that was seen to fall, with no new pool', async () => {
    const all = await setup(fleshGore);
    missed['down long before one joins'](all);
    all.run(1);
    expect(all.presenter.treating(TARGET)).toBe('COLLAPSE');
    expect(all.target.character!.opacity).toBe(1);
    expect(all.presenter.stats.decals).toBe(0);
  });

  it('revived, then down again with the word of it, a teen fades afresh', async () => {
    const { presenter, target, run } = await setup(playerGore('TEEN'));
    target.defeated = true;
    run(0.1);
    expect(presenter.treating(TARGET)).toBe('FADE');
    target.defeated = false;
    run(0.1);
    expect(presenter.treating(TARGET)).toBe('NONE');
    expect(target.character!.opacity).toBe(1);
    target.defeated = true;
    presenter.handle([defeated]);
    run(0.3);
    // The fade starts over: not yet on its way.
    expect(presenter.treating(TARGET)).toBe('FADE');
    expect(target.character!.opacity).toBe(1);
    run(2);
    expect(target.character!.opacity).toBeLessThan(0.3);
  });

  it('seen standing, one waits a moment for the word, which then shows the fall', async () => {
    const { presenter, target, run } = await setup(playerGore('TEEN'));
    run(0.2);
    target.defeated = true;
    run(0.2);
    expect(presenter.treating(TARGET)).toBe('NONE');
    presenter.handle([defeated]);
    run(0.2);
    expect(target.character!.opacity).toBe(1);
  });

  it('seen standing, and the word lost: it fades all the same, and a late word changes nothing', async () => {
    const { presenter, target, run } = await setup(playerGore('TEEN'));
    run(0.2);
    target.defeated = true;
    run(0.8);
    expect(presenter.treating(TARGET)).toBe('FADE');
    presenter.handle([defeated]);
    run(0.05);
    expect(target.character!.opacity).toBeLessThan(0.3);
  });
});
