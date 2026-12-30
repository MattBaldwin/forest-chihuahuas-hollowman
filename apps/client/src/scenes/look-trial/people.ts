import type { Material, MeshBasicMaterial, Object3D } from 'three';
import type { LoadedPlayerRigs } from '../../characters/rig-loader';
import type { PlayerView } from '../../characters/player-view';
import { DEBUG_HANDLES } from '../../debug';
import { type Body, fetchBody, readBody } from './body';
import { followFights } from './fighting';
import { standOn } from './footing';
import color from './hollowed-standing-color.ktx2?url';
import relief from './hollowed-standing-normal.ktx2?url';
import url from './hollowed-standing.bin?url';
import { COLD_SHINE, coldLight, hollowedRig, shineCold } from './hollowed-rig';
import { loadPaint, type Paint, paintedMaterial } from './painted';
import { TrialPlayer } from './player';
import { openAir } from './uniforms-open';
import { Wardrobe } from './worn';

/**
 * The new people in play (#326): `?people=new`, honoured where the look trial is. `player` leaves
 * the Hollowed as they were. With `?look=trial` they come along by themselves.
 */
export type People = 'new' | 'player' | null;
export function newPeople(
  search: string,
  allowed = DEBUG_HANDLES || import.meta.env.VITE_TEST_KIT === 'on',
): People {
  const asked = new URLSearchParams(search).get('people');
  return allowed && (asked === 'new' || asked === 'player') ? asked : null;
}

/** The bodies a game is played with: whose is whose, and what they need from it. */
export class NewPeople {
  /** What each kind of character is made from. */
  readonly players: LoadedPlayerRigs;
  hollowed: LoadedPlayerRigs;
  private readonly own: { player: TrialPlayer | null; material: Material; paint: Paint };
  private readonly body: Body;
  private readonly light: MeshBasicMaterial = coldLight();
  private readonly open: boolean;
  /** What the players among them wear (#155). */
  readonly wardrobe = new Wardrobe();

  private constructor(
    rigs: LoadedPlayerRigs,
    dressed: LoadedPlayerRigs,
    player: TrialPlayer | null,
    body: Body,
    paint: Paint,
    open: boolean,
  ) {
    this.players = dressed;
    this.body = body;
    this.open = open;
    const material = paintedMaterial(paint, {}, 1, COLD_SHINE);
    material.name = 'new-hollowed';
    this.own = { player, material, paint };
    const rig = hollowedRig(rigs.FEMININE, body, material, this.light);
    this.hollowed = { MASCULINE: rig, FEMININE: rig };
  }

  /**
   * `ground`: what they stand on, or null in the look trial, which has its own ground and light, and
   * has dressed its player already (`dressed`).
   */
  static async load(
    rigs: LoadedPlayerRigs,
    ground: ((x: number, z: number) => number) | null,
    dressed?: LoadedPlayerRigs,
  ): Promise<NewPeople> {
    const [packed, paint, player] = await Promise.all([
      fetchBody(url, 'Hollowed body'),
      loadPaint(color, relief),
      dressed ? null : TrialPlayer.load(),
    ]);
    const body = readBody(packed);
    standOn(ground);
    return new NewPeople(rigs, dressed ?? player!.dress(rigs), player, body, paint, !dressed);
  }

  /** Call for each new view, before its first frame. */
  static follow(view: PlayerView): void {
    followFights(view.root as Object3D, () => view.character);
  }

  /** The light they are seen in: 0 at night, 1 by day. Once a frame. */
  shine(daylight: number): void {
    if (this.open) openAir(daylight);
    shineCold(this.light, daylight);
  }

  dispose(): void {
    standOn(null);
    this.wardrobe.dispose();
    this.own.player?.dispose();
    this.own.material.dispose();
    this.own.paint.color.dispose();
    this.own.paint.relief.dispose();
    this.body.geometry.dispose();
    this.light.dispose();
  }
}
