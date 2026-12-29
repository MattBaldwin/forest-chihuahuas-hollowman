import { LightType, loadGameContent } from '@fch/content';
import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { Trunk } from '../src/characters/arm-stop';
import { BeamOnFoe, type LitFoe } from '../src/characters/beam-on-foe';

/* In a fight the light, as drawn, is on whom the player fights: no further than the rules' own. */

const DEG = 180 / Math.PI;
const FRAME = 1 / 60;
const { coneDegrees } = loadGameContent().get(LightType, 'light.flashlight')!;
const HALF = coneDegrees / 2 / DEG;
/** The hand with the light, and where the rules have it: over the middle of the body. */
const LENS = new Vector3(-0.25, 1.1, -0.3);
const EYE = new Vector3(0, 1.3, 0);
/** What the body faces: straight ahead, level. */
const RULE = new Vector3(0, 0, -1);

/** Someone standing `away` m off, `round` degrees to the right of the way the body faces. */
function foe(id: number, away: number, round: number): LitFoe {
  const bone = (y: number) => {
    const o = new Object3D();
    o.position.set(Math.sin(round / DEG) * away, y, -Math.cos(round / DEG) * away);
    o.updateMatrixWorld();
    return o;
  };
  return { id, trunk: { hips: bone(1), head: bone(1.6) } as unknown as Trunk };
}
const chestOf = (f: LitFoe) =>
  new Vector3()
    .setFromMatrixPosition(f.trunk!.head.matrixWorld)
    .lerp(new Vector3().setFromMatrixPosition(f.trunk!.hips.matrixWorld), 0.4);
/** How far the beam is off someone's chest (degrees). */
const off = (aim: Vector3, f: LitFoe) => aim.angleTo(chestOf(f).sub(LENS)) * DEG;

/** The beam starts out `round` degrees off; the frames it takes, and the most it turns in one. */
function play(beam: BeamOnFoe, foes: LitFoe[] | null, seconds: number, from = 15) {
  const start = new Vector3(Math.sin(from / DEG), 0, -Math.cos(from / DEG));
  const aim = new Vector3();
  let last: Vector3 | null = null;
  let most = 0;
  for (let t = 0; t < seconds - 1e-6; t += FRAME) {
    aim.copy(start);
    beam.update(aim, LENS, foes, EYE, RULE, HALF, FRAME);
    if (last) most = Math.max(most, last.angleTo(aim) * DEG);
    last = aim.clone();
  }
  return { aim, most, start };
}

describe('the beam in a fight', () => {
  it('is on them after 0.15 s, and back after 0.3', () => {
    const beam = new BeamOnFoe();
    const them = foe(1, 1.6, -5);
    expect(off(play(new BeamOnFoe(), null, FRAME).aim, them)).toBeGreaterThan(15);
    expect(off(play(beam, [them], 0.15).aim, them)).toBeLessThan(5);
    expect(off(play(beam, [them], 0.3).aim, them)).toBeLessThan(3);
    const { aim, start } = play(beam, null, 0.3);
    expect(aim.angleTo(start) * DEG).toBeLessThan(1.5);
  });

  it('goes to nobody the rules do not light, and to nobody far off', () => {
    for (const them of [foe(1, 1.6, coneDegrees / 2 + 2), foe(1, 3.4, 0)]) {
      const { aim, start } = play(new BeamOnFoe(), [them], 0.5);
      expect(aim.angleTo(start) * DEG).toBeLessThan(0.01);
    }
  });

  it('goes from one to another without a jump, and not to and fro between two as near', () => {
    const beam = new BeamOnFoe();
    const [a, b] = [foe(1, 1.6, -15), foe(2, 1.5, 15)];
    play(beam, [a], 0.5);
    expect(off(play(beam, [a, b], 0.5).aim, a)).toBeLessThan(4);
    const over = play(beam, [b], 0.5);
    expect(off(over.aim, b)).toBeLessThan(4);
    expect(over.most).toBeLessThan(10);
  });
});
