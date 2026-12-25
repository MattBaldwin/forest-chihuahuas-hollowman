import {
  AGE_BANDS,
  BODY_FRAMES,
  DEFAULT_APPEARANCE,
  FACIAL_HAIR_STYLES,
  HAIR_STYLES,
  type Appearance,
} from '@fch/protocol';
import { BufferGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { appearanceScale, applyAppearance, type RigAppearance } from '../src/characters/appearance';
import { FEMALE_RIG, MALE_RIG, PLAYER_RIGS } from '../src/characters/rigs';
import { presetAppearance } from '../src/characters/presets';
import { presetOptions } from '../src/ui/screens/profile';

const MAP: RigAppearance = {
  baseHeight: 1.8,
  girth: { SLIGHT: 0.9, AVERAGE: 1, STURDY: 1.1, HEAVY: 1.2 },
  materials: { Shell: 'primary', Panel: 'skin' },
  faces: [{}, { Smile: 1 }, { Smile: 0.5, Frown: 0.5 }],
  parts: {
    hair: { SHORT: ['HairShort'], LONG: ['HairLong'] },
    facialHair: { BEARD: ['Beard'] },
  },
};

/** A tiny model: a body mesh with two materials and morphs, plus modular hair/beard meshes. */
function model(shared: { shell: MeshStandardMaterial; panel: MeshStandardMaterial }) {
  const root = new Group();
  const body = new Mesh(new BufferGeometry(), [shared.shell, shared.panel]);
  body.name = 'Body';
  body.morphTargetDictionary = { Smile: 0, Frown: 1 };
  body.morphTargetInfluences = [0, 0];
  root.add(body);
  for (const name of ['HairShort', 'HairLong', 'Beard', 'Hat']) {
    const part = new Mesh(new BufferGeometry(), shared.shell);
    part.name = name;
    root.add(part);
  }
  return root;
}

function materials() {
  const shell = new MeshStandardMaterial({ color: '#ff8800' });
  shell.name = 'Shell';
  const panel = new MeshStandardMaterial({ color: '#888888' });
  panel.name = 'Panel';
  return { shell, panel };
}

const look = (patch: Partial<Appearance>): Appearance => ({ ...DEFAULT_APPEARANCE, ...patch });

describe('applyAppearance', () => {
  it('tints per character, sets face morphs, shows modular parts and scales by height and build', () => {
    const shared = materials();
    const a = model(shared);
    const b = model(shared);
    const scale = applyAppearance(
      a,
      look({
        skinTone: '#123456',
        face: 2,
        height: 1.98,
        bodyType: 'HEAVY',
        hair: { style: 'LONG', color: '#000000' },
        facialHair: { style: 'BEARD', color: '#000000' },
        colors: { primary: '#abcdef', secondary: '#000000', accent: '#000000' },
      }),
      MAP,
    );
    applyAppearance(b, look({ skinTone: '#654321' }), MAP);

    const body = (m: Group) => m.getObjectByName('Body') as Mesh;
    const mats = (m: Group) => body(m).material as MeshStandardMaterial[];
    expect(mats(a)[0]!.color.getHexString()).toBe('abcdef');
    expect(mats(a)[1]!.color.getHexString()).toBe('123456');
    expect(mats(b)[1]!.color.getHexString()).toBe('654321');
    // A shade darkens its own material only, and applying it again doesn't darken it further.
    const worn = { ...MAP, shades: { [mats(b)[1]!.name]: 0.25 } };
    for (let i = 0; i < 2; i++) applyAppearance(b, look({ skinTone: '#ffffff' }), worn);
    expect(mats(b)[1]!.color.r).toBeCloseTo(0.25, 5);
    // The shared source materials are untouched (each character owns its copies).
    expect(shared.panel.color.getHexString()).toBe('888888');
    expect(body(a).morphTargetInfluences).toEqual([0.5, 0.5]);
    const visible = (m: Group, n: string) => m.getObjectByName(n)!.visible;
    expect([visible(a, 'HairShort'), visible(a, 'HairLong'), visible(a, 'Beard')]).toEqual([
      false,
      true,
      true,
    ]);
    expect(visible(a, 'Hat')).toBe(true); // not managed by the map
    expect(scale.y).toBeCloseTo(1.1);
    expect(scale.x).toBeCloseTo(1.1 * 1.2);

    // Applying again swaps the look without cloning materials again.
    const before = mats(a)[0];
    applyAppearance(a, look({ face: 1, hair: { style: 'SHORT', color: '#000000' } }), MAP);
    expect(mats(a)[0]).toBe(before);
    expect(body(a).morphTargetInfluences).toEqual([1, 0]);
    expect(visible(a, 'HairShort')).toBe(true);
    expect(visible(a, 'Beard')).toBe(false);
  });

  it('applies a rig surface override to every material without touching the source', () => {
    const shared = materials();
    shared.shell.roughness = 0.27;
    shared.shell.metalness = 0.4;
    const m = model(shared);
    applyAppearance(m, DEFAULT_APPEARANCE, { ...MAP, surface: { roughness: 0.9, metalness: 0 } });
    const mats = (m.getObjectByName('Body') as Mesh).material as MeshStandardMaterial[];
    for (const mat of mats) {
      expect(mat.roughness).toBe(0.9);
      expect(mat.metalness).toBe(0);
    }
    expect(shared.shell.metalness).toBe(0.4);
  });

  it('maps the player rigs: colour slots, at most one face per variant, girth per build', () => {
    const rig = MALE_RIG.appearance;
    // The bodies have no face morphs: every variant falls back to the neutral face.
    expect(rig.faces.length).toBeLessThanOrEqual(6);
    expect(new Set(Object.values(rig.materials))).toEqual(
      new Set(['skin', 'primary', 'secondary', 'accent', 'hair', 'facialHair']),
    );
    expect(appearanceScale(look({ height: 1.8 }), rig)).toEqual({ x: 1, y: 1, z: 1 });
  });

  it('gives both body frames one appearance map, one clip set and one animation source', () => {
    expect(Object.keys(PLAYER_RIGS).sort()).toEqual([...BODY_FRAMES].sort());
    expect(FEMALE_RIG.asset).not.toBe(MALE_RIG.asset);
    expect(FEMALE_RIG.appearance).toBe(MALE_RIG.appearance);
    expect(FEMALE_RIG.clips).toBe(MALE_RIG.clips);
    expect(FEMALE_RIG.animations).toEqual(MALE_RIG.animations);
  });

  it('has a mesh for every hairstyle and facial hair style, the same on either body, and filters nothing by frame', () => {
    for (const frame of BODY_FRAMES) {
      const parts = PLAYER_RIGS[frame].appearance.parts!;
      for (const style of HAIR_STYLES) {
        if (style === 'NONE') expect(parts.hair![style]).toBeUndefined();
        else expect(parts.hair![style]).toEqual([`Hair_${style}`]);
      }
      for (const style of FACIAL_HAIR_STYLES) {
        if (style === 'NONE') expect(parts.facialHair![style]).toBeUndefined();
        else expect(parts.facialHair![style]).toEqual([`FacialHair_${style}`]);
      }
    }
  });

  it('shows every hairstyle on both frames (same node, whatever the frame)', () => {
    const names = HAIR_STYLES.filter((s) => s !== 'NONE').map((s) => `Hair_${s}`);
    for (const frame of BODY_FRAMES) {
      for (const style of HAIR_STYLES) {
        const root = new Group();
        for (const name of names) {
          const mesh = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ name: 'Hair' }));
          mesh.name = name;
          root.add(mesh);
        }
        const appearance = look({ bodyFrame: frame, hair: { style, color: '#123456' } });
        applyAppearance(root, appearance, PLAYER_RIGS[frame].appearance);
        const shown = root.children.filter((c) => c.visible).map((c) => c.name);
        expect(shown).toEqual(style === 'NONE' ? [] : [`Hair_${style}`]);
      }
    }
  });
});

describe('preset picker', () => {
  it('lists the content presets with age bands and resolves their looks', () => {
    const options = presetOptions();
    expect(options.length).toBeGreaterThanOrEqual(8);
    expect(options.some((o) => o.label.includes('(Teen)'))).toBe(true);
    const bands = new Set(options.map((o) => presetAppearance(o.id).ageBand));
    expect(bands).toEqual(new Set(AGE_BANDS));
    expect(presetAppearance('appearance-preset.gone')).toEqual(DEFAULT_APPEARANCE);
  });

  it('mixes male and female presets evenly, both in the youngest and oldest half', () => {
    const looks = presetOptions().map((o) => presetAppearance(o.id));
    const count = (frame: string) => looks.filter((l) => l.bodyFrame === frame).length;
    expect(count('MASCULINE')).toBe(count('FEMININE'));
    const young = looks.filter((l) => l.ageBand === 'TEEN' || l.ageBand === 'YOUNG_ADULT');
    expect(new Set(young.map((l) => l.bodyFrame))).toEqual(new Set(BODY_FRAMES));
    const older = looks.filter((l) => l.ageBand !== 'TEEN' && l.ageBand !== 'YOUNG_ADULT');
    expect(new Set(older.map((l) => l.bodyFrame))).toEqual(new Set(BODY_FRAMES));
  });
});
