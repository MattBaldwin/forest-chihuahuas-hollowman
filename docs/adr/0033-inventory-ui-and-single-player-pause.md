# ADR 0033: Inventory screen reads private events; single player pauses at the host

- Status: accepted
- Date: 2026-12-20
- Issue: #36
- Related: ADR 0006 (single player in a worker), ADR 0014 (items and inventory), ADR 0017
  (equipment and stats)

## Context

The inventory and equipment screen needs the local player's inventory, equipment and stats, and
must change them only through the authority (Non-Negotiable #3). Opening it must pause single
player but never multiplayer. Nothing grants items in play yet, so the screen also needs a way
to be tested and reviewed with items in it.

## Decision

- **State comes from the private events.** The client store (`state/game-store.ts`) gains
  `inventory`, `equipment` and `stats` slices, replaced whenever an `INVENTORY_CHANGED` or
  `EQUIPMENT_CHANGED` for the local player arrives (both private, `audience`; the sync on welcome
  fills them first). It also keeps the newest refused `INTENT_RESULT` (`lastRefusal`), so the
  screen can explain refusals of intents it sent. The screen never edits these slices: a drag,
  key or menu action becomes an intent (`MOVE_ITEM`, `SPLIT_STACK`, `DROP_ITEM`, `USE_ITEM`,
  `EQUIP`, `UNEQUIP`), and what the player sees changes only when the authority's event comes
  back. There is no optimistic update.
- **The screen's checks are advisory.** It highlights slots an item fits and explains an
  obviously wrong drop without sending it, from content data (slot kinds, `usableBy`). The sim
  checks everything again. Stat comparison compares the item's own numbers with the equipped
  item's, for display; the wearer's real stats are the sim's (`stats` in `EQUIPMENT_CHANGED`).
- **Pausing is a host control, not a protocol message.** `GameTransport.setPaused?` is optional.
  `WorkerTransport` sends a worker lifecycle message (`PAUSE`, beside `START`, `STOP`, `PROFILE`),
  and `LocalGameHost.setPaused` stops ticking. The Colyseus transport has no pause, and
  `GameSession.setPaused` also refuses unless WELCOME said `SINGLE_PLAYER`, so a multiplayer game
  can never be paused by a client. While paused:
  - the host still answers intents and sends their events at once (there is no tick to carry
    them), so the inventory works;
  - the session sends and predicts no inputs (the authority is not moving the player);
  - on resume the host restarts its tick timer, so the paused time is never caught up, and the
    session resets its server clock estimate, which the next snapshot sets again.
- **A test kit for test and preview builds.** `LocalGameOptions.starterKit` gives the local
  player items when single player starts (through the sim's existing `giveItem`). The client
  passes one of every item in content (`net/starter-kit.ts`) only for `?kit=1`, and only in dev
  and e2e builds (`DEBUG_HANDLES`) or builds made with `VITE_TEST_KIT=on` (the Pages preview, so
  the owner can try the screen on a phone). Production builds ignore the parameter.

## Consequences

- Any later screen that needs other private state (a chihuahua roster, crafting) follows the same
  pattern: a store slice fed by an `audience` event, plus intents.
- Other screens that should pause single player (a pause menu, crafting) call `requestPause`;
  the session keeps one paused state, so they must not both hold it at once without a counter.
- When items can be picked up in play, the test kit can stay as a test tool or be removed with
  its flag; nothing else depends on it.
