# HUD round 10 (#296, #337, #336)

DPR 3, iPhone 13-sized viewports (390x844 upright, 844x390 sideways), with the real safe-area insets drawn as red bands. The backdrop is #322's new-look forest (`?look=trial`), merged locally with the stack top for these captures only; it is not part of these PRs. Every frame was opened and checked before sending.

- `up-*`: upright; `side-*`: sideways. `*-night`: the same view at night (the sim's own night, `&phase=night`).

**A. A teammate down** (`downed-*`)

- `downed-*-mate-1-near-full`, `-2-6m-half` and `-3-edge-last-quarter`: the teammate is held at the content's real bleed-out of 40 s. The rings read 100%, 50% and 20%, the times 0:40, 0:20 and 0:08. The hold is in the UI store only (`downed-shots.ts`'s method): on the sparring ground the teen goes down while the game is still loading, so by the time the screen is up their 40 s is nearly gone.
  - At 1 m the body is under the screen's bottom edge, so the disc takes the edge form.
  - At 6 m the disc is on the body upright. Sideways it rises above the player's head, and its stem's foot stays on the body.
  - Behind, it takes the edge form: the drop-point arrow is joined to the ring, and the disc stays clear of the stick and the player.
- `downed-*-rows-1row`, `-2rows` and `-3rows`: the local player is down with one, two and three teammates down. The extra two teammates are copies held in the UI store.
  - Upright, three rows put "You're down" at y 294–405 of 844.
  - Sideways, three rows bring it down to y 143–237 of 390, beside Light: the stack now keeps clear of the buttons level with it.
  - The other teammates' discs keep off the rows and the card.

**B. Both down** (`bothdown`): the card's text, balanced on two lines.

**C. The gather tag**

- `plain-*-insets-*`: the gather tag on the ordinary forest. The tag sits above its ring and points into it.
- On the trial forest (`insets-*`) the ring is drawn about 100 px above where the tag is told it is. That terrain is higher than the node's stored height, so the tag lands on the ring's front edge. That is #322's, not these PRs'.

**D. Buttons** (`states-pressed`, `fight`): fingers held on Attack and Jump, and Block held in a fight. The press ring grows outside each button.

**E. Settings** (`menu-settings`): sideways, GRAPHICS is level with Quality, and the arrow sits clear of every value.

**F. Icons and the health card**

- `states-toggled`: Crouch on, with the crouching figure.
- `longname`: the bone under Pick up.
- `fight` and `bothdown`: the long health bar, "−N" in the number's place, "Tired", and the heart cracked when low and broken at 0.
- `crouch-caption-before` / `crouch-caption-after` (iPhone 13 upright, DPR 3): the crouching figure drawn a little smaller and higher, so the word CROUCH, the widest caption, clears the disc's rim by 2 pt (it was 1.4 pt; `touch-labels` asks for 2). The other captures in this folder still show the larger figure.
