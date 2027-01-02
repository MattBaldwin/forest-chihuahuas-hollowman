# #397 (#296 first minutes: one line of guidance at a time) in the HUD states

Head: the commit that adds these pictures, on `d363696b`. Merges last, after #343. It is the stack top, and the four pass or fail as one stack (see `README.md`, which numbers the frames). The guide is off on main; the playable build turns it on.

What in the pictures is #397's work:

- **The guide line**, one step at a time, its words from content:
  - "Walk with the left thumb, drag on the right to look" (1, 2; two balanced lines upright).
  - "Search the supply crate, pick up what falls out" (3, 14–16) and "Search the cooler…" (13): the words name what the marker points at.
  - Then the torch's materials, one at a time (see `README.md`, the owner's fiber feedback): "Gather a stick at the deadfall pile: press Use" (18), "Put the stick in your main hand: Pack, tap the stick, Equip" (16) and "Strip the tall reeds with brown heads for fiber" (17). A step comes back when what it asked for is gone.
  - "It's getting dark: press Light to switch on your flashlight", once, at dusk with the light off (the flashlight now starts off by day).
  - "The fire dies soon after dark: feed it 3 wood, press Feed by it" (4): the button's own word.
  - "The fire is dying: feed it wood, press Feed by it" (5) and "Fire out, embers still warm: add wood now to relight it" (6): the fire's warnings, which keep the line in a fight (6).
  - "Fire out: no safety. Add wood, then light it with a torch" (7).
  - "At night stay in the fire's light; feed it wood if you have some" (17, 18).
  - It steps aside while down (8), while the waking card shows (9) and in a fight (10, 11, 12), except for the fire's warnings.
- **The guide's marker** stays on the container it chose until that is searched or another is much nearer (3, 13–16).
- **The fire's time left** is a line of its own on a phone ("Camp fire / 13 min left", 1, 4).
- **YOUR PACK** below the waking card, never under it (9).
- **The guide's edge marker** is an arrow, not a pin: on the screen's edge it says which way, never "here" (12).
- **Edge markers** clear of the touch controls, the HUD cards, the player and the name beside Use; on the bottom edge their label is above (14, 15, 16).
- **The name beside Use** keeps off the player and every other button, or is not drawn (1, 6, 10, 11, 12, 14).
- **The health bar** runs up to the number, with its track shown (`fixes/health-100-50-10-hit.png`).

Faults found while shooting and fixed here, with their tests, are in `README.md`.
