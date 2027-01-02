import { afterEach, describe, expect, it } from 'vitest';
import type { GuidePoint } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { clearNamedHolds } from '../src/comms/named-hold';
import { PingMarkerLayer, type MarkerEntry } from '../src/comms/ping-markers';
import { statusMarkers } from '../src/scenes/downed/status-markers';
import { gameStore } from '../src/state/game-store';
import { interactionStore } from '../src/state/interaction-store';
import { setGuidePoint, setGuideSites } from '../src/ui/guide/guide-point';
import { FakeDocument, FakeElement } from './fixtures/fake-marker-dom';

/*
 * #397, the supervisor's play of playable 12 (1afec6d1), upright: 2 to 2.5 m from the dry reeds
 * the guide said "Strip the tall reeds…" and the ring lay on the ground, but there was no disc or
 * arrow and Use did not name the reeds yet. The marker layer's near form (no disc) reached 3 m,
 * further than Use's reach. The rule: a disc or an arrow shows until Use names the thing.
 *
 * Swept with the real status markers and the real layer, for every thing the guide or a pack
 * marks, both ways up, 0.5 to 5 m, 16 bearings, with Use naming nothing: every one is drawn with
 * a disc (over the thing or at the side), never the near form.
 */

class SizedDocument extends FakeDocument {
  override createElement() {
    const e = super.createElement() as FakeElement & { offsetHeight: number };
    e.offsetWidth = 150;
    e.offsetHeight = 22;
    return e;
  }
}

const PHONES = [
  { name: 'upright', width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
  { name: 'sideways', width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
] as const;

const site = (id: number, node: string): ResourceNodeSite => ({
  id,
  node,
  ring: 1,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  size: 1,
});

const at = (x: number, z: number) =>
  gameStore.setState({
    localEntityId: 7,
    localPlayerId: 'me',
    entities: { 7: { id: 7, transform: { x, y: 0, z, yaw: 0 }, player: {} } } as never,
  });

/** Every thing that keeps a marker until Use names it: the guide's kinds, and a pack. */
const THINGS: readonly { what: string; set: () => void }[] = [
  {
    what: 'the dry reeds (fiber step)',
    set: () => {
      setGuideSites([site(1, 'resource-node.dry-reeds')]);
      setGuidePoint({ kind: 'NODE', item: 'item.fiber' } as GuidePoint);
    },
  },
  {
    what: 'a deadfall (sticks step)',
    set: () => {
      setGuideSites([site(2, 'resource-node.deadfall-pile')]);
      setGuidePoint({ kind: 'NODE', item: 'item.stick' } as GuidePoint);
    },
  },
  {
    what: 'a cooler (search step)',
    set: () => {
      setGuideSites([], [{ id: 9, container: 'container.cooler', x: 0, y: 0, z: 0 }]);
      setGuidePoint({ kind: 'CONTAINER' } as GuidePoint);
    },
  },
  {
    what: 'the camp fire (fire step)',
    set: () => {
      interactionStore.setState({ campfire: { entityId: 50, x: 0, z: 0 } as never });
      setGuidePoint({ kind: 'CAMPFIRE' } as GuidePoint);
    },
  },
  {
    what: 'your pack',
    set: () => {
      setGuidePoint(null);
      gameStore.setState({
        packs: {
          40: { packId: 40, ownerId: 'me', ownerName: 'Me', x: 0, y: 0, z: 0, shared: false },
        } as never,
      });
    },
  },
];

afterEach(() => {
  setGuidePoint(null);
  setGuideSites([]);
  gameStore.setState({ packs: {} });
  interactionStore.setState({ prompt: null, campfire: null } as never);
  clearNamedHolds();
});

describe('a disc or an arrow until Use names the thing (#397, the reeds at 2 to 2.5 m)', () => {
  for (const p of PHONES)
    for (const thing of THINGS)
      it(`${p.name}: ${thing.what}`, () => {
        interactionStore.setState({ prompt: null, depleted: new Set(), searched: new Set() });
        clearNamedHolds();
        at(0, 0);
        thing.set();
        const cam = new ThirdPersonCamera();
        cam.setAspect(p.width / p.height);
        let list: MarkerEntry[] = [];
        const layer = new PingMarkerLayer(
          new FakeElement(new SizedDocument()) as unknown as HTMLElement,
          () => undefined,
          () => list,
          'status-markers',
        );
        layer.reducedMotion = () => true;
        layer.insets = () => p.safe;
        // The touch controls low at each side (the supervisor, 17:51Z: a disc pinned under
        // CROUCH, or right behind any control, counts as not shown).
        const b = p.height - p.safe.bottom;
        const r = p.width - p.safe.right;
        const controls = [
          { left: p.safe.left + 12, top: b - 200, right: p.safe.left + 72, bottom: b - 140 },
          { left: p.safe.left + 20, top: b - 130, right: p.safe.left + 160, bottom: b - 10 },
          { left: r - 90, top: b - 110, right: r - 14, bottom: b - 34 },
          { left: r - 72, top: b - 190, right: r - 16, bottom: b - 134 },
          { left: r - 72, top: b - 266, right: r - 16, bottom: b - 210 },
        ];
        layer.edgeClear = () => controls;
        layer.cardClear = () => [];
        const wrong: string[] = [];
        let n = 0;
        for (let d = 0.5; d <= 5; d += 0.25)
          for (let k = 0; k < 16; k++) {
            // The player stands d metres from the thing (at the origin), facing along -z.
            const t = (k / 16) * Math.PI * 2;
            const player = { x: Math.sin(t) * d, y: 0, z: -Math.cos(t) * d };
            at(player.x, player.z);
            for (let i = 0; i < 60; i++)
              cam.update({ focus: player, yaw: 0, pitch: 0, aiming: false, side: 1 }, 1 / 60);
            cam.camera.updateMatrixWorld();
            list = statusMarkers();
            const where = `${d} m ${Math.round((k * 360) / 16)}°`;
            if (list.length !== 1) {
              wrong.push(`${where}: ${list.length} markers`);
              continue;
            }
            layer.update(cam.camera, player, n++ * 16, p.width, p.height, []);
            const root = layer.root as unknown as FakeElement;
            const el = root.children.find((c) => c.style.display !== 'none');
            const form = el?.dataset.form;
            if (form !== 'pin' && form !== 'side') wrong.push(`${where}: ${form ?? 'nothing'}`);
            const m = /translate3d\(([-\d.]+)px, ([-\d.]+)px/.exec(el?.style.transform ?? '');
            if (m) {
              const x = Number(m[1]);
              const y = Number(m[2]);
              const under = controls.some(
                (c) => x + 19 > c.left && x - 19 < c.right && y + 19 > c.top && y - 19 < c.bottom,
              );
              if (under) wrong.push(`${where}: ${form} disc under a control`);
            } else if (form === 'pin' || form === 'side') wrong.push(`${where}: no place`);
          }
        expect([...new Set(wrong)]).toEqual([]);
      });
});
