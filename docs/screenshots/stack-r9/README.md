# HUD round 9 (#296, #337, #336)

DPR 3, iPhone 13-sized viewports (390x844 upright, 844x390 sideways), with the real safe-area insets drawn as red bands. The backdrop is #322's new-look forest (`?look=trial`), merged locally with the stack top `fb7567b9` for these captures only; it is not part of these PRs. Every frame was opened on its own at full size before sending.

- `up-*`: upright; `side-*`: sideways. `*-night`: the same view at night (the sim's own night, `&phase=night`).
- `longname` (item 1): the longest kit name, "Flashlight Battery ×5", on its tag beside the ring. It is whole and wider than tall, and covers neither the player nor any button.
- `fight` (items 2 and 3): sparring ground, hit and low. The teammate's plate ("DOWN m:ss") is off the player. The "−9" sits on the health row between the bar and the number, and upright the stamina row shows the round 9 glyph and "Too tired". Sideways at night the player is not tired, so there is no stamina row.
- `bothdown` (new): the player and the teammate both down (`&sparHit=30`). "You're down" sits under the top bar, and sideways it fits between the health card and the clock. The plate is clear of the card, the cards, the dimmed Use and the insets.
- `insets-unarmed` and `insets-armed`: by a deadfall pile, Gather ready.
- `states-toggled`: crouched (Crouch on). The "−1" chip is the last hit fading.
- `states-pressed`: fingers held on Attack and Jump.
- `menu` and `menu-settings`: the open menu and its settings.
- `downed-*-04-teammate-down`: a teammate down, by day and at night, from `scripts/downed-shots.ts` (Playwright's iPhone 13, no insets). In `portrait-night` the clock reads "Night" alone because that script forces the phase in the client store without a clock (`phaseClock: null`). In the game the clock always has its second line, as in every `*-night` frame above. In `landscape-night` the teammate stands 20 m straight behind the player, so the plate's stem ends on the player's back, where the teammate is on screen. The reviewer can judge whether the stem should stop at the body's edge instead.
- `stamina-candidates.jpg` (item 4): round 8's face beside three candidates, in the health card (full and "Too tired") and enlarged: A lungs, B a boot with two speed cuts, C a bolt. B is in the frames.

Round 8, the "before", is in `../stack-r8/`.
