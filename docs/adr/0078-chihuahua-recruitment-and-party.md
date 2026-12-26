# 0078: Chihuahua recruitment, names and the party

Status: accepted (#64 part b)

## Context

Wild chihuahuas (#64 part a, ADR 0075) can now be met. Part b makes them recruitable. The
owner's review of the plan made eleven changes; these apply here:

- Missing items never give a dead button.
- A full party never costs a friend over a failed attempt.
- Naming never blocks play, and the server judges names.
- In DEFEND, a chihuahua is driven off, never killed.
- FOLLOW stays fair against #45's darkness rule on an upright phone.
- Every trial works solo and scales by data in co-op.
- Party records are versioned and owned by playerId.

## Decision

**Everything is decided in `packages/sim`** (`chihuahua/recruitment.ts`, `party.ts`, `names.ts`).
The client only sends `RECRUIT`, `NAME_CHIHUAHUA` and `PARTY_SEND_HOME` intents. Methods are read
from the chihuahua type's `recruitment` list, and no content id is special.

- **Offerings** are an interaction channel (#34) on a new target kind, `CHIHUAHUA`, with the same
  rules for moving, being hurt and two players at once. The whole ask is taken in one step when
  the channel completes. If anything is missing by then, nothing is taken. A missing item is
  refused with `missing: {itemId, needed, have}[]`, and the button says it. An offer of the wrong
  items (`items` sent and not the ask) growls: the part a warning.
- **Trials** belong to one player and run per chihuahua. Players within `recruit.helpRadius`
  when a trial starts are counted for co-op, and the session preset's `recruit.coop` scales the
  trial by that count. The owner going down, walking off past `leaveRadius`, or losing a FOLLOW
  is a failure: the chihuahua leaves for the day and doesn't bite. The owner leaving the game
  abandons the trial with no harm. In DEFEND, attackers target the chihuahua through a new AI
  `expose` hook. Its health floor (part a) means it yields and is driven off; it is never killed.
  ENDURE_DARK is refused in light.
- **FOLLOW at night:** the chihuahua leads a leg of `legMetres` at a time. It goes on only while
  the owner is within `waitDistance` (7 m), inside the 12 m dark-observation range, so it never
  leads a player into a dark they can't see in. "Lost" uses the sim's observation (60° cone, wider
  than an upright phone's view), so the rule leans toward the player. The HUD adds a pointer to
  the trial's chihuahua, which is never off screen. An e2e test plays it on an upright iPhone
  with real touch.
- **A full party:** `sendHome` names the member who leaves. It is applied in the same step as the
  join, and only if the recruitment succeeds.
- **Party records** (`PartyRecord`, `Party`, with `version` 1) are kept per playerId. They are
  sent privately in `PARTY_CHANGED`, including on join and reconnect. `MAX_PARTY_SIZE` is
  enforced on the server.
- **Names:** NFC, 1–16 code points, letters in any script, digits, space and `' - .`, starting
  with a letter, unique in the party ignoring case. The `name-filter` content type holds its
  lists in ROT13, so the source doesn't spell them out. Its words match whole words after
  lookalike folding. A short severe list also matches inside words, and a test set of innocent
  names (Scunthorpe, Dickens, Shitzu …) must pass. Names are drawn only as React text.
- **Off by default, behind the encounters switch:** recruitment acts only on wild chihuahuas,
  and those come only from part a's encounters (`chihuahuaEncounters.enabled`, false in every
  shipped preset). Test builds turn it on with the test-start switch or `?chihuahuas=on`, and
  `?spawn=chihuahua.<type>` places one. The HUD draws only from what the authority sends (the
  wild list, the party, its cues). With encounters off, both lists stay empty and nothing barks,
  so no recruitment screen shows. A second switch would only repeat the first, so there is none.
  A test pins this in a generated world.
- **Types on the client:** the snapshot's wire format doesn't carry a chihuahua's type, so an
  additive `WILD_CHIHUAHUAS` event says it as each one appears, and in full on join.

## Consequences

- The protocol changes are additive only (intents, events, a target kind).
  `PROTOCOL_VERSION` is unchanged.
- PURIFY is never offered on a wild chihuahua. It belongs to Hollowed chihuahuas (later issue).
- The HUD is plain and working. The final screens and models come later.
