# 0087: Attackers take turns

- Status: accepted
- Issue: #372

## Context

Attackers added up without limit: three Hollowed landed 36 blows in 15 s on someone standing still, five Rattlers 60.
At 100 health that is over in about 5 s, and three wind-ups at once cannot be read on a phone.

## Decision

- **A target has places for its attackers** (`EnemyAi.attackersAtOnce`, 2 unless an enemy says otherwise). Only one
  with a place closes in and strikes. Each target has its own, so in co-op every player has their own two.
- **A place lasts until just before the pause after the attack is over** (`turnHandoverSeconds`, 0.2 s), not only
  through the strike. A light attack's wind-up and strike take a quarter of a second in every 1.25: a limit on those
  alone would hardly ever bind, and three would still land three times the blows.
- **Never more than that many in wind-up or strike**, whoever has a place: checked again as a strike begins. A flier
  that dives counts and waits for it too, but takes no place.
- **Whoever has gone longest without a place is next,** ties by entity id: they rotate, the same on every run.
- **One struck by its target while it waits goes next,** one place over the limit if need be; its strike still
  waits until fewer than the limit are striking.
- **Those waiting press** (`ai/press.ts`): just outside their reach, facing the target, going round it away from the
  nearest beside them; back when it comes at them, after it when it leaves.
- **By the camp fire** (#52) those waiting skip any spot inside its safe zone. With no room left they do as every
  chaser there does: pace along its edge.
- **Enemies keep 0.6 m between their bodies** (`separationGap`, was 0.3). Two striking side by side leaned into one
  shape on a phone; now they stand about a metre apart or more, except for moments. It holds for every enemy.
  One in the middle of a blow keeps three quarters of that, or its neighbour would push it off whom it strikes.
- **No counter.** `ai/turns.ts` reads who has a place off the enemies every tick. A stunned, staggered, blocked, dead,
  watched or removed one has none, so none can leak. One that does not strike within 2 s gives its place up.

## Amendment (2026-12-28): claws and weapons stop at the skin

Two attackers stand close enough to be looked at, and a review of the films found fingers up to 6 cm inside a body and a
stick out of a struck man's back. Both were aimed at a round trunk; the drawn body is wider, bent over and has arms.

- **The skin is read off the model** (`body-skin.ts`), once as it loads (about 55 ms a body): for each bone, how far
  the skin is from its axis, every 2 cm along and 48 ways round. Asking where a finger meets it is a few sums, and
  allocates nothing. A test against every triangle (`tests/fixtures/skin-depth.ts`) holds it to the real mesh.
- **A hand stops where its first finger touches** (`claw-reach.ts`). The back leans in for what the arm is short of
  (up to 24 cm at a person's size), straightens as somebody walks up to it, and gives way for its own head and upper
  arm. A knee-high Rattler keeps to the leg it chose, and the elbow swings out of that leg before the hand is moved.
- **A stick stops on trunk, head and legs** (`stick-stop.ts`): the wrist gives, then the arm. Arms are swept along:
  stopping behind a hanging one left the stick 26 degrees short of whom it hit. Hanging down, it goes round its
  owner's own legs.
- **A burst is on the body that is hit** (`combat-presenter.ts`): going through several, the stick is already over one's
  head as its hit is shown, and flash and blood were at the stick, up to 55 cm from anybody. They are now brought onto
  the drawn skin nearest to it (`tests/through-many.test.ts`: within 9 cm).
- `tests/claws-on-skin.test.ts`: hand and forearm at most 1.1 cm in, no gap over 2 cm, every clawed kind that brawls,
  both bodies. `tests/lunge-balance.test.ts`: the stick.
- **Known gaps.** A Rattler clawing at a leg that walks away leaves more than 2 cm in 15 of 42 blows (9 at most),
  though flash and palm stay within 12 cm. It may brush the leg with its head or upper arm (1.2 cm). The stick still
  crosses its owner's right thigh for a moment as the arm comes home.

## Consequences

- One and two attackers are exactly as before. Three, four or five land about what two do: more of them cost the player
  room, not blows.
- All numbers are agent's choice, for the balance pass (#99).
- Waiting is part of `CHASE`, so nothing that reads an enemy's state needs to know about it.
