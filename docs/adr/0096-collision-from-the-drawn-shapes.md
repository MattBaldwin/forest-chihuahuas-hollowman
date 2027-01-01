# ADR 0096: Props collide with the shape they are drawn with

- Status: accepted
- Issue: #483

## Context

A made place (ADR 0091) gave each prop a post or a box set by hand. People stopped up to 0.65 m
before a tent's roof, could not step on half the low stones, and walked through what can be
gathered. The owner wants to come closer and to walk on the smaller things. Generated zones have
far too many props for shapes by hand.

## Decision

- **Convex pieces, worked out from the drawn model** (`solids.ts`). A model is taken apart into its
  loose pieces. Cords, pegs and sheets stop nobody and are left out. Each piece gets its convex
  hull, and pieces that fill each other well become one. They go into the stamp as `models`, once
  per model, and `placed` puts them up. `packages/sim` only knows a `HULL`; it reads no content ID.
- **Low things are walked over, with the feet on them.** The character steps up 0.35 m as before.
  With the capsule's round foot, anything up to about 0.45 m can be climbed at a walk. Higher
  trunks, crates and boulders need a jump.
- **Canvas and thin poles are no ramps.** Where they are higher than a step, their hull stands
  straight up. Without this, people walked up fallen tents.
- **A second try for slanted edges.** Rapier's step-up looks 0.2 m ahead. Crossing a round log at a
  slant, that spot is still on its steep side, so people slid along it. A walker who gets less than
  0.9 of the way they wanted is tried once more with 0.3 m. Using 0.3 m always made them miss narrow
  gaps.
- **Who gets nowhere stays put.** In a narrow corner, sliding lifted the body a few centimetres and
  dropped it again on the next tick. A move that goes up but less than a quarter of the wanted way
  on is dropped.
- **Paths lead over what is stepped over.** Hulls no higher than 0.3 m are no obstacle to pathfinding.
- **What can be gathered has a low, rounded body** while it is there (`node-bodies.ts`), set per
  node type in content as `body`: a shape and shares of the node's size. Prediction has the same
  bodies and hears from the server which are spent.
- **Feet are drawn where the body stands.** The character view rests the soles on the terrain and may
  pull the body down half a metre for it. Whoever the simulation has more than 10 cm above the
  terrain, a slope's share taken off, now counts as standing on something that high
  (`ground-contact.ts`). Otherwise they are drawn sunk into it.

## Consequences

- A new prop needs no collision work. Its stamp is regenerated, and
  `look-trial-walk-up.test.ts` walks at it from 16 sides.
- `WorldStamp.models` and `placed`, the `HULL` shape and a node's `body` are additive.
- The step-up rules hold for every walker: players, crew and enemies. The simulation tick with 24
  enemies went from 2.06 to 2.19 ms on average (limit 2.5).
- A cooler 0.43 m high can be stepped onto, like a log of that height.
