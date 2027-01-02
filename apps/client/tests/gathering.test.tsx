import { ResourceNodeType } from '@fch/content';
import type { Intent, SimEvent } from '@fch/protocol';
import type { ResourceNodeSite } from '@fch/worldgen';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import {
  InteractionTargets,
  SWITCH_MARGIN,
  targetScore,
} from '../src/scenes/gathering/interaction-targets';
import { buildNodeGeometry, nodeSurface } from '../src/scenes/gathering/node-geometry';
import { Vector3 } from 'three';
import {
  bindIntentSink,
  publishEvents,
  publishGameState,
  publishIntentResult,
  resetGameState,
} from '../src/state/game-store';
import {
  gainText,
  interactionStore,
  pressInteract,
  progressive,
  resetInteractionState,
  setPromptTarget,
  type PromptTarget,
} from '../src/state/interaction-store';
import { InteractPromptView } from '../src/ui/screens/InteractPrompt';

const content = gameContent();
const defs = content.all(ResourceNodeType);
const ME = 7;

const node = (id: number, kind: string, x: number, z: number): ResourceNodeSite => ({
  id,
  node: `resource-node.${kind}`,
  ring: 1,
  x,
  y: 0,
  z,
  yaw: 0,
  size: 1.4,
});

const look = (patch: Partial<Parameters<InteractionTargets['pick']>[0]> = {}) => ({
  x: 0,
  z: 0,
  yaw: 0,
  depleted: new Set<number>(),
  mainHand: undefined,
  items: [],
  item: () => undefined,
  ...patch,
});

let sent: Intent[] = [];
beforeEach(() => {
  sent = [];
  let id = 0;
  bindIntentSink({
    sendIntent: (intent) => {
      sent.push(intent);
      return ++id;
    },
  });
  publishGameState({ localEntityId: ME });
});
afterEach(() => {
  bindIntentSink(null);
  resetGameState();
  resetInteractionState();
});

describe('what the player is looking at', () => {
  it('scores targets in reach and in the look cone, nearest the look first', () => {
    // Forward at yaw 0 is −Z.
    const ahead = targetScore(0, 0, 0, 0, -2, 0.7);
    const aside = targetScore(0, 0, 0, 1.2, -1.8, 0.7);
    expect(ahead).toBeLessThan(aside);
    expect(targetScore(0, 0, 0, 0, 2, 0.7)).toBe(Infinity); // behind
    expect(targetScore(0, 0, 0, 0, -5, 0.7)).toBe(Infinity); // too far
    expect(targetScore(0, 0, Math.PI, 0, 2, 0.7)).toBeLessThan(Infinity); // turned around
    expect(targetScore(0, 0, Math.PI, 0.5, 0.5, 0.2)).toBeLessThan(Infinity); // close: any look
  });

  it('offers the node in view, skips spent ones, and flags a missing tool', () => {
    const targets = new InteractionTargets({
      nodes: [node(0, 'deadfall-pile', 0, -2), node(1, 'fallen-hardwood', 0.8, -1.8)],
      content,
      nodeDefs: defs,
    });
    expect(targets.pick(look())).toMatchObject({
      target: { kind: 'RESOURCE_NODE', id: 0 },
      verb: 'Gather',
      name: 'Deadfall pile',
    });
    expect(targets.pick(look())).toBe(targets.pick(look())); // cached, no per-frame objects
    const log = targets.pick(look({ depleted: new Set([0]) }));
    expect(log).toMatchObject({ target: { id: 1 }, verb: 'Chop', missingTool: 'CHOPPING' });
    expect(
      targets.pick(look({ depleted: new Set([0]), mainHand: 'item.splitting-maul' })),
    ).not.toHaveProperty('missingTool');
    // Turned away, a node in reach is still offered: the authority works it facing any way and
    // turns the body to it (#397 point 2). Out of reach, nothing.
    expect(targets.pick(look({ yaw: Math.PI / 2 + 0.9 }))).toMatchObject({
      target: { kind: 'RESOURCE_NODE' },
    });
    expect(targets.pick(look({ x: 0, z: 4, yaw: Math.PI / 2 + 0.9 }))).toBeNull();
  });

  it('marks one of several close targets and does not flicker between them (#296 round 3)', () => {
    // Two piles side by side, 0.6 m apart, 2 m ahead.
    const targets = new InteractionTargets({
      nodes: [node(0, 'deadfall-pile', -0.3, -2), node(1, 'deadfall-pile', 0.3, -2)],
      content,
      nodeDefs: defs,
    });
    // The look sweeps slowly across the gap and back: the choice changes once each way, only
    // when the other pile is clearly nearer the look (SWITCH_MARGIN), never back and forth.
    const ids: number[] = [];
    const sweep = [
      ...Array.from({ length: 41 }, (_, i) => 0.2 - i * 0.01),
      ...Array.from({ length: 41 }, (_, i) => -0.2 + i * 0.01),
    ];
    for (const yaw of sweep) {
      const p = targets.pick(look({ yaw }));
      ids.push(p ? p.target.id : -1);
    }
    const changes = ids.filter((id, i) => i > 0 && id !== ids[i - 1]).length;
    expect(changes).toBe(2);
    // Swaying a little either way about the middle keeps what is marked.
    const at = targets.pick(look({ yaw: 0 }))!.target.id;
    for (const yaw of [0.03, -0.03, 0.05, -0.05, 0.02]) {
      expect(targets.pick(look({ yaw }))!.target.id).toBe(at);
    }
    expect(SWITCH_MARGIN).toBeGreaterThan(0);
  });

  it('offers an item on the ground over a node behind it', () => {
    const targets = new InteractionTargets({
      nodes: [node(0, 'loose-stones', 0, -2.2)],
      content,
      nodeDefs: defs,
    });
    const picked = targets.pick(
      look({
        items: [42],
        item: (id) =>
          id === 42
            ? {
                kind: 'ITEM',
                transform: { x: 0, y: 0, z: -1.2, yaw: 0 },
                item: { itemId: 'item.wood', count: 3 },
              }
            : undefined,
      }),
    );
    expect(picked).toMatchObject({
      target: { kind: 'WORLD_ITEM', id: 42 },
      verb: 'Pick up',
      name: 'Wood\u00a0×3', // the count never wraps away from the name
    });
  });
});

describe('the interaction store', () => {
  const deadfall: PromptTarget = {
    target: { kind: 'RESOURCE_NODE', id: 3 },
    verb: 'Gather',
    name: 'Deadfall Pile',
  };
  const ev = (e: Record<string, unknown>) => ({ tick: 1, ...e }) as unknown as SimEvent;

  it('sends BEGIN for the target in view, then CANCEL while channelling', () => {
    expect(pressInteract()).toBe(false); // nothing in view
    setPromptTarget(deadfall);
    expect(pressInteract()).toBe(true);
    expect(sent).toEqual([{ type: 'BEGIN_INTERACTION', target: deadfall.target }]);
    publishEvents([
      ev({ type: 'INTERACTION_STARTED', entityId: ME, target: deadfall.target, durationMs: 2500 }),
    ]);
    expect(interactionStore.getState().channel).toMatchObject({
      label: 'Gathering Deadfall Pile',
      durationMs: 2500,
    });
    pressInteract();
    expect(sent.at(-1)).toEqual({ type: 'CANCEL_INTERACTION' });
    publishEvents([
      ev({
        type: 'INTERACTION_ENDED',
        entityId: ME,
        target: deadfall.target,
        outcome: 'CANCELLED',
      }),
    ]);
    expect(interactionStore.getState().channel).toBeNull();
  });

  it('ignores other players’ channels', () => {
    publishEvents([
      ev({ type: 'INTERACTION_STARTED', entityId: 99, target: deadfall.target, durationMs: 100 }),
    ]);
    expect(interactionStore.getState().channel).toBeNull();
  });

  it('explains refusals and interruptions, and never sends a doomed request', () => {
    setPromptTarget({ ...deadfall, missingTool: 'CHOPPING' });
    expect(pressInteract()).toBe(false);
    expect(sent).toEqual([]);
    expect(interactionStore.getState().notice?.text).toBe('You need an axe or maul in hand');
    setPromptTarget(deadfall);
    pressInteract();
    publishIntentResult({ type: 'INTENT_RESULT', requestId: 1, ok: false, reason: 'DEPLETED' });
    expect(interactionStore.getState().notice).toMatchObject({
      text: 'Nothing left here',
      tone: 'REFUSED',
    });
    publishEvents([
      ev({
        type: 'INTERACTION_ENDED',
        entityId: ME,
        target: deadfall.target,
        outcome: 'INTERRUPTED',
        reason: 'MOVED',
      }),
    ]);
    expect(interactionStore.getState().notice?.text).toBe('Stopped: you moved');
  });

  it('tracks spent nodes from changes and full syncs', () => {
    publishEvents([ev({ type: 'RESOURCE_NODES_CHANGED', depleted: [1, 4], respawned: [] })]);
    publishEvents([ev({ type: 'RESOURCE_NODES_CHANGED', depleted: [6], respawned: [1] })]);
    expect([...interactionStore.getState().depleted].sort()).toEqual([4, 6]);
    publishEvents([
      ev({ type: 'RESOURCE_NODES_CHANGED', depleted: [2], respawned: [], full: true }),
    ]);
    expect([...interactionStore.getState().depleted]).toEqual([2]);
  });

  it('announces what was gathered, and what fell on the ground', () => {
    expect(
      gainText(
        [
          { itemId: 'item.wood', count: 2 },
          { itemId: 'item.stick', count: 1 },
        ],
        [{ itemId: 'item.stone', count: 1 }],
      ),
    ).toBe('+2 Wood · +1 Stick · Pack full: 1 Stone dropped');
    publishEvents([
      ev({
        type: 'RESOURCES_GATHERED',
        audience: 'me',
        entityId: ME,
        nodeId: 3,
        items: [{ itemId: 'item.fiber', count: 3 }],
        dropped: [],
      }),
    ]);
    expect(interactionStore.getState().notice).toMatchObject({ text: '+3 Fiber', tone: 'GAIN' });
  });

  it('says what the player is doing', () => {
    expect(['Gather', 'Chop', 'Strip', 'Search', 'Pick up'].map(progressive)).toEqual([
      'Gathering',
      'Chopping',
      'Stripping',
      'Searching',
      'Picking up',
    ]);
  });
});

describe('the prompt', () => {
  const none = { prompt: null, channel: null, notice: null };

  it('is a button (tap works without a keyboard) naming the action and the key', () => {
    const html = renderToStaticMarkup(
      <InteractPromptView
        {...none}
        prompt={{
          target: { kind: 'RESOURCE_NODE', id: 0 },
          verb: 'Chop',
          name: 'Fallen Hardwood',
          missingTool: 'CHOPPING',
        }}
      />,
    );
    expect(html).toContain('<button');
    expect(html).toContain('data-testid="interact-prompt"');
    expect(html).toContain('Chop');
    expect(html).toContain('Fallen Hardwood');
    expect(html).toContain('>E</kbd>');
    expect(html).toContain('Needs a tool');
  });

  it('on a touch screen is a name tag on its object: Use carries the verb (#296 round 3)', () => {
    const prompt = {
      target: { kind: 'RESOURCE_NODE', id: 0 },
      verb: 'Gather',
      name: 'Deadfall Pile',
    } as const;
    const spot = {
      kind: 'ABOVE',
      left: 100,
      top: 200,
      width: 110,
      height: 28,
      aimX: 155,
      aimY: 242,
      pointer: 'TAIL',
    } as const;
    const html = renderToStaticMarkup(
      <InteractPromptView {...none} prompt={prompt} spot={spot} touch />,
    );
    expect(html).toContain('Deadfall Pile');
    expect(html).not.toMatch(/>Gather/); // shown on Use; the accessible name keeps it
    expect(html).not.toContain('<kbd');
    expect(html).toContain('left:100px;top:200px');
    // The box and its pointer are one path (under it, its shadow: copies of that same outline).
    const shadows = html.match(/<path class="carved-shadow"/g) ?? [];
    expect((html.match(/<path /g) ?? []).length - shadows.length).toBe(1);
    expect(html).toContain('data-pointer="TAIL"');
    // No tag on the object: on touch, Use alone says it; the tag is only laid out, unseen and
    // out of reach, to be measured (#296 round 4).
    const off = renderToStaticMarkup(<InteractPromptView {...none} prompt={prompt} touch />);
    expect(off).not.toContain('data-testid="interact-prompt"');
    expect(off).toMatch(/aria-hidden="true"[^>]*>.*tabindex="-1"/);
  });

  it('shows the channel’s progress with a way to stop, and the latest notice', () => {
    const html = renderToStaticMarkup(
      <InteractPromptView
        {...none}
        channel={{
          target: { kind: 'RESOURCE_NODE', id: 0 },
          label: 'Gathering Deadfall Pile',
          startedAt: performance.now(),
          durationMs: 2500,
        }}
        notice={{ id: 1, text: '+2 Wood', tone: 'GAIN' }}
      />,
    );
    expect(html).toContain('data-testid="interact-progress"');
    expect(html).toContain('Gathering Deadfall Pile');
    expect(html).toContain('animation-duration:2500ms');
    expect(html).toContain('. Stop');
    expect(html).toContain('+2 Wood');
  });

  it('shows nothing with nothing in view', () => {
    expect(renderToStaticMarkup(<InteractPromptView {...none} />)).not.toContain('<button');
  });
});

describe('node models', () => {
  it('builds every node form within a small triangle budget', () => {
    for (const def of defs) {
      const g = buildNodeGeometry(def);
      const tris = (g.index?.count ?? 0) / 3;
      expect(tris, def.id).toBeGreaterThan(20);
      expect(tris, def.id).toBeLessThan(2500);
      expect(['WOOD', 'STONE', 'METAL']).toContain(nodeSurface(def.form));
      g.computeBoundingBox();
      const box = g.boundingBox!;
      // About one unit across (instances scale by the node's size), resting on the ground.
      expect(box.max.x - box.min.x, def.id).toBeLessThan(1.4);
      expect(box.min.y, def.id).toBeGreaterThan(-0.1);
      g.dispose();
    }
  });

  it('winds solid surfaces outwards, so the camera sees the outside of a log, not its far wall', () => {
    for (const def of defs) {
      const g = buildNodeGeometry(def);
      const pos = g.getAttribute('position');
      const index = g.index!;
      const solid = g.groups[0]!;
      // Signed volume of the solid group: positive when its faces point outwards.
      let volume = 0;
      const v = [new Vector3(), new Vector3(), new Vector3()];
      for (let i = solid.start; i < solid.start + solid.count; i += 3) {
        for (let k = 0; k < 3; k++) v[k]!.fromBufferAttribute(pos, index.getX(i + k));
        volume += v[0]!.dot(new Vector3().crossVectors(v[1]!, v[2]!)) / 6;
      }
      expect(volume, def.id).toBeGreaterThan(0);
      g.dispose();
    }
  });
});
