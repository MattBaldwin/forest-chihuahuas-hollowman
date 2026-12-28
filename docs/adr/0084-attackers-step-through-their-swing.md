# 0084: Attackers step through their swing

- Status: accepted
- Issue: #369

## Context

An enemy stopped to wind up. Anyone moving away faster than 1 m/s had left its reach when the strike came, so an
ordinary walk escaped every melee enemy, with no stamina spent. The bible says running from the Hollowed works while
stamina lasts: a sprint must be an escape, and a walk must not.

## Decision

- **A move may carry its attacker forward** (`AttackMove.lungeMax`, metres; `leadMaxMs`). In the wind-up an enemy goes
  as fast as brings the target into reach by the first tick of the strike, leading it by its speed away; in the strike
  it keeps up. It never goes faster than it runs, never backwards, and stops when `lungeMax` is spent. With the target
  in reach and standing, it stands too, as before. `ai/lunge.ts` is the rule, `ai/runtime.ts` applies it.
- **It goes the way its body faces, and turns slowly** (`turnMaxDegrees`, the slower of that and the enemy's own
  `attackTurnRateDegrees`). `ATTACK_STARTED` announces the slower one. This is what a step aside beats.
- **A lunge respects what walking respects:** no water deeper than it wades, no light it avoids, nothing solid in the
  way, and none while it is watched, pinned or stunned.
- **Wind-ups keep their length.** The time to read a blow is the same.
- **Only fighters the AI moves lunge.** Players steer themselves; the fields do nothing for them, and nothing here is
  predicted by the client.
- **A move may end nearer than it starts** (`lungeTo`): a Rattler's arms are shorter than its reach, so it struck the air
  0.7 m from the body. It still starts from its reach, or it would never catch a walker; its bodies then all but touch.
- Claws (light / heavy): Hollowed 2.1 / 2.6 m, Rattler 1.6 / 2.3 m down to 0.28 m, Bark Skin 0.8 / 1.7 m, 200 / 300 ms
  of lead, 60 degrees a second. More than bare hands, for their longer wind-ups (ADR 0073) leave a walker more time.
- Bare hands (`moveset.unarmed`): light 0.8 m and 200 ms of lead, heavy 1.7 m and 300 ms, both turning at most
  60 degrees a second. Every other moveset stands its ground until it opts in. Agent's choice, for the balance pass (#99).

## Consequences

- One Hollowed 3 m behind a walker lands its first blow after 2.9 s and 5 in 15 s (was none). A sprinter is never
  touched. Someone standing still takes as many as before.
- A dodge as a blow starts, or up to 100 ms after, beats it in every direction, but for one straight back into a heavy,
  which was so before. A step to either side beats a heavy up to 150 ms after it starts.
- A walking step aside does not beat a light with bare hands: 150 ms is too short to leave its reach. A dodge does.
- Hollowed, Rattlers and Bark Skins have claws and wild chihuahuas bare hands, so each one on foot lunges when nothing
  holds it. A test runs over every hunter in the content. Fliers strike from where they hover.
- **One struck from behind goes to where the blow came from** (#389). The noise of a blow is made at the victim, who
  heard it at its own feet and ran on the spot. It now takes its attacker's place at that moment as the last known one,
  a place and not a trail. Everyone else still hears the blow where the victim stands.
