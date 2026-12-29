import type { BufferGeometry, Material, Object3D } from 'three';
import { type Body, fetchBody, readBody } from './body';
import { withoutCovered } from './covers';
import glovesColor from './gloves-color.ktx2?url';
import glovesRelief from './gloves-normal.ktx2?url';
import gloves from './gloves.bin?url';
import { loadPaint, type Paint } from './painted';
import { BodyMesh, playerMaterial } from './player';

/** What is made to be worn on the sculpted player, by the model its item's content names. */
const SCULPTS: Readonly<Record<string, { shape: string; color: string; relief: string }>> = {
  'models/items/work-gloves': { shape: gloves, color: glovesColor, relief: glovesRelief },
};

interface Piece {
  readonly body: Body;
  readonly paint: Paint;
  readonly material: Material;
  /** The body without what this covers, made as it is first put on. */
  bare?: BufferGeometry;
}

/** Named so on the character, for whoever looks for it. */
const nameOf = (model: string) => `worn:${model}`;

/**
 * The clothes the sculpted player can put on (#155). Each is a skin of its own over the same skeleton,
 * so it moves, grips and is cut off as the body does, on the body's own shader program. Fetched
 * the first time anyone wears it: a game without costs nothing.
 */
export class Wardrobe {
  private readonly pieces = new Map<string, Piece | null>();
  private readonly dressed = new WeakMap<Object3D, string>();
  /** What a body is drawn from with nothing over it. */
  private readonly whole = new WeakMap<BodyMesh, BufferGeometry>();
  private gone = false;

  /**
   * Has `model` (a character's) wear just these. Cheap when nothing changed: call it every frame.
   * `prepare` gives a new piece the scene's look.
   */
  wear(model: Object3D, names: readonly string[], prepare: (o: Object3D) => void = () => {}): void {
    const known = names.filter((name) => SCULPTS[name]);
    const ready = known.filter((name) => this.ask(name));
    const now = ready.join();
    if ((this.dressed.get(model) ?? '') === now) return;
    const skin = model.getObjectByName('TrialPlayer') as BodyMesh | undefined;
    if (!skin?.parent) return;
    this.dressed.set(model, now);
    for (const old of [...skin.parent.children])
      if (old.name.startsWith(nameOf('')) && !ready.some((name) => old.name === nameOf(name))) {
        old.removeFromParent();
        ((old as BodyMesh).material as Material).dispose();
        skin.geometry = this.whole.get(skin) ?? skin.geometry;
      }
    for (const name of ready) {
      if (skin.parent.children.some((o) => o.name === nameOf(name))) continue;
      const worn = this.piece(name, skin);
      skin.parent.add(worn);
      const own = this.whole.get(skin) ?? skin.geometry;
      this.whole.set(skin, own);
      const piece = this.pieces.get(name)!;
      skin.geometry = piece.bare ??= withoutCovered(own, piece.body.geometry);
      prepare(worn);
      // (Its outline is the body's own: a second shadow of it would be a draw call for nothing.)
      worn.castShadow = false;
    }
  }

  /** The piece `name` on the bones of `skin`, as solid or faded as that is now. */
  private piece(name: string, skin: BodyMesh): BodyMesh {
    const { body, material } = this.pieces.get(name)!;
    const own = material.clone();
    const as = skin.material as Material;
    own.transparent = as.transparent;
    own.opacity = as.opacity;
    if (as.userData.fchOpacity !== undefined)
      Object.assign(own.userData, { fchOpacity: 1, fchTransparent: false });
    const worn = new BodyMesh(body.geometry, own);
    worn.name = nameOf(name);
    worn.frustumCulled = false;
    worn.receiveShadow = true;
    worn.renderOrder = skin.renderOrder;
    worn.bind(skin.skeleton, skin.bindMatrix);
    return worn;
  }

  /** Whether that piece is here; the first who asks has it fetched. */
  private ask(name: string): boolean {
    const have = this.pieces.get(name);
    if (have !== undefined) return have !== null;
    this.pieces.set(name, null);
    void this.fetch(name).then(
      (piece) => {
        if (this.gone) drop(piece);
        else this.pieces.set(name, piece);
      },
      // It is only clothing: the game goes on without, and says so once.
      (error: unknown) => console.warn(`${name} can't be shown`, error),
    );
    return false;
  }

  private async fetch(name: string): Promise<Piece> {
    const { shape, color, relief } = SCULPTS[name]!;
    const [packed, paint] = await Promise.all([fetchBody(shape, name), loadPaint(color, relief)]);
    return { body: readBody(packed), paint, material: playerMaterial(paint) };
  }

  dispose(): void {
    this.gone = true;
    for (const piece of this.pieces.values()) if (piece) drop(piece);
    this.pieces.clear();
  }
}

function drop({ body, paint, material, bare }: Piece): void {
  bare?.dispose();
  body.geometry.dispose();
  paint.color.dispose();
  paint.relief.dispose();
  material.dispose();
}
