# #397 (#296 first minutes: one line of guidance at a time) in the 16 HUD states

Head `4a5e1dba`. Merges last, after #343. It is the stack top, and the four pass or fail as one stack (see `README.md`). The guide is off on main; the playable build turns it on.

What in the pictures is #397's work:

- **The guide line**, one step at a time, its words from content:
  - "Walk with the left thumb, drag on the right to look" (01; on two balanced lines upright since `5bc50ebd`).
  - "Search the supply crate, pick up what falls out" (02, 12): the words name what the marker points at.
  - "The fire dies soon after dark: feed it 3 wood, press Use by it" (04).
  - "At night stay in the fire's light; feed it wood if you have some" (14).
  - "Fire out: no safety. Add wood, then light it with a torch" (06).
  - It steps aside while down (07), while the waking card shows (08) and in a fight (10, 11, 15).
- **The guide's marker** stays on the crate it chose (SUPPLY CRATE 6 m, 02) until that crate is searched or another is much nearer.
- **The fire's time left** is a line of its own on a phone ("Camp fire / 12 min left", 01, 04).
- **YOUR PACK** below the waking card, never under it (08).
- **Edge markers** go round the corners, clear of the touch controls (5ae152a3), the HUD cards (`5bc50ebd`), the player (`249f457b`); on the bottom edge their label is above (`a64de20f`). The 12 frames: left, right and the top-right corner; the bottom edge is in 14 upright.

Faults found while shooting and fixed here, with their tests, are in `README.md`.
