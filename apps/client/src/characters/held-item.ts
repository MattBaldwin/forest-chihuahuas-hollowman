/**
 * What a character holds in the main hand (#310): the item's own model (`items/models`), gripped
 * where its hold (`items/holds`) says, in a fist measured from the hand's own bones. No item is
 * named here: an item shows in the hand as soon as it has a hold.
 */
import { ItemType, type ContentRegistry } from '@fch/content';
import {
  Box3,
  FrontSide,
  Group,
  type Material,
  Mesh,
  type Object3D,
  PropertyBinding,
  Quaternion,
  Vector3,
} from 'three';
import type { AssetManager } from '../assets/asset-manager';
import type { ItemHold } from '../items/hold';
import type { FlashlightModel } from '../engine/lighting/flashlight-model';
import { FlashlightHold } from './flashlight-hold';
import { gripFrame } from './grip';

interface Holdable {
  readonly object: Object3D;
  readonly hold: ItemHold;
  readonly length: number;
}

/** The models of every item a hand can hold, loaded with the game and shared. */
export class HeldModels {
  private readonly byItem = new Map<string, Holdable>();
  private readonly refs: string[] = [];
  private readonly assets: AssetManager;

  private constructor(assets: AssetManager) {
    this.assets = assets;
  }

  static async load(assets: AssetManager, content: ContentRegistry): Promise<HeldModels> {
    const out = new HeldModels(assets);
    const [{ ITEM_MODELS }, { ITEM_HOLDS }, { createItemModelKit }] = await Promise.all([
      import('../items/registry'),
      import('../items/hold'),
      import('../items/kit/kit'),
    ]);
    const built = new Map<string, Promise<Object3D>>();
    await Promise.all(
      content.all(ItemType).map(async (item) => {
        const model = ITEM_MODELS.get(item.asset);
        const hold = ITEM_HOLDS.get(item.asset);
        if (!model || !hold || item.equipSlot !== 'MAIN_HAND') return;
        let object = built.get(item.asset);
        if (!object) {
          out.refs.push(...model.uses);
          built.set(item.asset, (object = model.build(createItemModelKit(assets, model))));
        }
        const made = await object;
        out.byItem.set(item.id, { object: made, hold, length: lengthPast(made, hold) });
      }),
    );
    return out;
  }

  get(itemId: string | undefined): Holdable | undefined {
    return itemId === undefined ? undefined : this.byItem.get(itemId);
  }

  /** Every item that has a model to hold (the shader warm-up shows each once). */
  items(): readonly string[] {
    return [...this.byItem.keys()];
  }

  dispose(): void {
    for (const ref of this.refs) this.assets.release(ref);
    this.byItem.clear();
  }
}

const UP = new Vector3(0, 1, 0);

/** How far a held model reaches past the middle of the grip (m). */
function lengthPast(object: Object3D, hold: ItemHold): number {
  const box = new Box3().setFromObject(object);
  const along = new Vector3(...hold.along).normalize();
  const end = new Vector3(
    along.x > 0 ? box.max.x : box.min.x,
    along.y > 0 ? box.max.y : box.min.y,
    along.z > 0 ? box.max.z : box.min.z,
  );
  return end.sub(new Vector3(...hold.at)).dot(along);
}

/** One character's main hand. */
export class HeldItem {
  private readonly models: HeldModels;
  private readonly prepare: (o: Object3D) => void;
  private itemId: string | undefined;
  private body: Object3D | null = null;
  private group: Group | null = null;
  /** The fingers closed round the handle: the handle never moves in the fist, so solved once. */
  private readonly fingers: { bone: Object3D; closed: Quaternion }[] = [];

  /** `prepare` gives a new model the scene's look (its fog and shadows). */
  constructor(models: HeldModels, prepare: (o: Object3D) => void = () => {}) {
    this.models = models;
    this.prepare = prepare;
  }

  /** How far what is held reaches past the fist (m); 0 for an empty hand. */
  get length(): number {
    return this.group ? (this.models.get(this.itemId)?.length ?? 0) : 0;
  }

  /** Whether a model shows in the hand. */
  get shown(): boolean {
    return this.group !== null;
  }

  /** Show `itemId` (undefined: nothing) in `body`'s hand. Does nothing when neither changed. */
  show(body: Object3D | undefined, itemId: string | undefined): void {
    if (!body || (body === this.body && itemId === this.itemId)) return;
    this.clear();
    this.body = body;
    this.itemId = itemId;
    const held = this.models.get(itemId);
    const grip = held && gripFrame(body);
    const hand = body.getObjectByName(PropertyBinding.sanitizeNodeName('Hand.R'));
    if (!held || !grip || !hand) return;
    const model = held.object.clone(true);
    model.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      // Its own materials: a body that fades takes only its own weapon with it.
      const own = (m: Material) => {
        const mine = m.clone();
        // Solid things: their insides never show, and drawn from both sides they would need shader
        // programs of their own (two more when they fade).
        mine.side = FrontSide;
        return mine;
      };
      o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material as Material);
      o.castShadow = true;
      o.receiveShadow = true;
    });
    // The model's grip point at the origin, pointing up; then the fist's own frame.
    const upright = new Group();
    upright.quaternion.setFromUnitVectors(new Vector3(...held.hold.along).normalize(), UP);
    model.position.sub(new Vector3(...held.hold.at));
    upright.add(model);
    const group = new Group();
    group.name = 'held-item';
    group.add(upright);
    group.position.copy(grip.point);
    group.quaternion.copy(new Quaternion().setFromUnitVectors(UP, grip.axis));
    hand.add(group);
    // Life-size whatever the bones' scale.
    hand.updateWorldMatrix(true, false);
    const s = hand.getWorldScale(new Vector3());
    group.scale.setScalar(3 / (s.x + s.y + s.z));
    this.closeFist(body, group);
    this.prepare(group);
    this.group = group;
  }

  /** Keep the fist closed. After the body's animation each frame. */
  update(): void {
    for (let i = 0; i < this.fingers.length; i++) {
      const f = this.fingers[i]!;
      f.bone.quaternion.copy(f.closed);
    }
  }

  /** The flashlight's finger solve (`FlashlightHold.grip`), round this handle. */
  private closeFist(body: Object3D, handle: Object3D): void {
    const root = new Group();
    const nothing = { root, lens: root, dispose() {} } as unknown as FlashlightModel;
    const hold = new FlashlightHold(nothing);
    hold.bind(body, 'R');
    body.updateMatrixWorld(true);
    const before = hold.digits.map((d) => d.quaternion.clone());
    hold.grip(handle);
    hold.digits.forEach((bone, i) => {
      this.fingers.push({ bone, closed: bone.quaternion.clone() });
      bone.quaternion.copy(before[i]!);
    });
    root.removeFromParent();
  }

  private clear(): void {
    this.group?.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of [o.material].flat() as Material[]) m.dispose();
    });
    this.group?.removeFromParent();
    this.group = null;
    this.fingers.length = 0;
  }

  dispose(): void {
    this.clear();
    this.body = null;
  }
}
