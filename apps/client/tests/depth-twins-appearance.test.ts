import { DEFAULT_APPEARANCE, type Appearance } from '@fch/protocol';
import { Mesh, type Material, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/** Shown all the way up: the part and every parent. */
const drawn = (node: Object3D): boolean => {
  for (let n: Object3D | null = node; n; n = n.parent) if (!n.visible) return false;
  return true;
};

/** The opaque parts drawn now, each with whether a twin beside it is drawn too. */
function parts(view: CharacterView): { name: string; twinned: boolean }[] {
  const out: { name: string; twinned: boolean }[] = [];
  view.root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh || node.userData.fchDepthTwin === true || !drawn(mesh)) return;
    const list = mesh.material as Material | Material[];
    const own = (m: Material) =>
      (m.userData.fchTransparent as boolean | undefined) ?? m.transparent;
    if ((Array.isArray(list) ? list : [list]).some(own)) return;
    const twin = mesh.parent?.children.find(
      (c) => c !== mesh && c.userData.fchDepthTwin === true && c.name === `${mesh.name}_depth`,
    );
    out.push({ name: mesh.name, twinned: !!twin && drawn(twin) });
  });
  return out;
}

/** The twins drawn now whose own part is not drawn (they would hide the ground for nothing). */
function strayTwins(view: CharacterView): string[] {
  const out: string[] = [];
  view.root.traverse((node) => {
    if (!(node instanceof Mesh) || node.userData.fchDepthTwin !== true || !drawn(node)) return;
    if (!node.name.endsWith('_depth')) return; // the outline's hulls
    const part = node.parent?.children.find((c) => `${c.name}_depth` === node.name);
    if (!part || !drawn(part)) out.push(node.name);
  });
  return out;
}

describe('a faded body hides the ground under every part it draws (#397 gate)', () => {
  it('a hair style shown after the body first faded has a twin; the hidden one does not draw', async () => {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
    const short: Appearance = {
      ...DEFAULT_APPEARANCE,
      hair: { ...DEFAULT_APPEARANCE.hair, style: 'SHORT' },
    };
    view.setAppearance(short);
    view.setOpacity(0.5);
    const before = parts(view);
    expect(before.some((p) => p.name.startsWith('Hair_SHORT'))).toBe(true);
    expect(before.filter((p) => !p.twinned)).toEqual([]);

    // The look arrives (or changes) while the body is faded: long hair instead.
    view.setAppearance({ ...short, hair: { ...short.hair, style: 'LONG' } });
    const after = parts(view);
    expect(after.some((p) => p.name.startsWith('Hair_LONG'))).toBe(true);
    expect(after.filter((p) => !p.twinned)).toEqual([]);
    expect(strayTwins(view)).toEqual([]);

    // Standing again: no twin draws.
    view.setOpacity(1);
    let shown = 0;
    view.root.traverse((n) => {
      if (n.userData.fchDepthTwin === true && n.name.endsWith('_depth') && drawn(n)) shown++;
    });
    expect(shown).toBe(0);
  });
});
