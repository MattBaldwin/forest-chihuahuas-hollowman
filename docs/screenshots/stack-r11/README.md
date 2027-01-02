# HUD round 11 (#296, #337, #336)

DPR 3, iPhone 13-sized viewports (390x844 upright, 844x390 sideways), with the real safe-area insets drawn as red bands. One consistent set, all taken from the stack top `issue-336-touch-icons` after main `addd4d90` was merged in. Every frame was opened and checked before sending.

- The backdrop is #322's new-look forest (`?look=trial`), merged locally with the stack for these captures only. It is not part of these PRs.
- On that forest the gather ring is drawn above where the tag is told it is (#344), so the gather frames (`plain-*-insets-*`) and the fight frames use the ordinary forest.
- `up-*` frames are upright and `side-*` frames sideways. `*-night` is the same view at night (the sim's own night, `&phase=night`).

**1. "New recipes / In Crafting"** (`up-learnt`, `side-learnt`)

- It has a place of its own, worked out every frame: left of the pack and level with it, then under the pack row, then the nearest clear spot.
- It keeps off every touch button, the stick, every card (health, XP, clock, downed rows), the name tag, the crosshair, the downed discs and the player. `learnt-placement.spec` checks this frame by frame, upright and sideways, with a teammate down.
- It has the hand-cut edge in amber, like the cards round it.
- In these two frames the note's fade is paused for the picture, because the DPR 3 screenshot takes longer than its 2.6 s life.

**2. A disc on a teammate behind the player** (`downed-side-mate-2-6m-half`)

- When the teammate's body is hidden behind the player, the disc and its stem stand a disc's width beyond the nearer side of the player's outline.
- The foot stays at the teammate's ground height, never on the player.
- Upright at 7 m the body is in view, so the disc rises above it.

**3. Nothing to aim at while down** (`downed-*-rows-*`, `downed-*-lobby`, `*-bothdown*`): no crosshair and no hit mark.

**4. Sideways settings** (`side-menu-settings`, `side-menu-night-settings`): the scroll fade now starts below the last whole row, so the FULL pill is drawn at full strength. `portrait-hud.spec` checks that no whole row sits under the fade at the top, middle and end of the scroll.

**5. Crouch** (`crouch-before-after`, `crouch-variants`, and every frame)

- The figure chosen blind from `crouch-variants` (left): one knee down, the back leaning forward, an arm ahead, with no seat shape under the thighs.
- The caption clears the rim by 3.6 pt (`touch-labels` asks for 2).
- Held, the button is filled (see 6).

**6. Light on and off** (owner review; `light-before-after`, and every frame)

- Light used to look the same lit and unlit. By day the beam is barely visible, so the button is the only sign.
- The button now follows the drawn light: the sim's state, with a press shown at once.
- Any on button (Light lit, Crouch held) is a filled pale-amber disc with a dark glyph and caption. It changes by fill, not by colour alone. `light-on.spec` checks it.
- The light starts on, so Light is filled in almost every frame. The before crop is round 10's same frame.

**7. Clock and XP on a pale sky** (owner review; `up-sky`, `side-sky`)

- The real HUD is drawn over #270's pale-sky frame, with the XP bar awake. Both texts are on the HUD's dark carved card.
- `hud-contrast.spec` holds them to 4.5:1 against white, green, sky, canopy and this pale sky.
- The owner's capture (9223f466) is from the #326 look branch, which doesn't have this stack.

**8. The lobby text** (`downed-up-lobby`, `downed-side-lobby`)

- These show the real card a lobby player sees while a teammate can still come: "Hold on: a teammate can still get you up, with all your gear."
- The sparring teen is no lobby player, so the sim marks the player alone. The capture holds the player's downed state as not alone in the UI store only.

**Found while capturing, fixed:**

- Sideways, the XP bar woke under the downed rows. While anyone is down, the XP bar now stays hidden, and the top of the screen belongs to the rows and the card.
- Upright, the note was placed under the XP card. The XP card and the health card are now in its keep-clear list.
- `learnt-placement.spec` covers both.

**Also in the set:** the downed teammate at 1 m, 7 m and behind (`downed-*-mate-*`); one, two and three rows (`downed-*-rows-*`); fight frames; the long item name (`longname`); the menu; and buttons toggled and pressed (`states-*`).
