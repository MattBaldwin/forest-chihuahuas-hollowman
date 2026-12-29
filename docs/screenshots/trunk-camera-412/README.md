# Trees between the camera and the player (#412)

All films were made from the code of the commit that added this file, on Medium, at 30 pictures a second.
`-p` is upright, `-l` is sideways. The people are not final.

The pictures were rendered one by one by a software renderer, so the films say nothing about the frame rate
on a phone.

| Film                                                       | What happens                                                                              |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `spruce-p`, `spruce-l`, `spruce-night-p`, `spruce-night-l` | He stands still and the view turns until a spruce would stand before him, then on past it |
| `quick-p`                                                  | A quick turn (6 pictures) stops dead with a thick oak before him                          |
| `fir-p`, `fir-l`, `fir-night-p`, `fir-night-l`             | He walks past a young fir that would cover him                                            |
| `two-p`, `two-l`                                           | He walks through two firs, one behind the other                                           |
| `fight-p`, `fight-l`                                       | The same turn as `spruce-*` with an enemy beside him                                      |
| `past-p`, `past-l`                                         | He walks past trees that don't cover him: they stay whole                                 |

The `dusk-walk-*` films and the still pictures are from an earlier commit and show other things.

## How long a quick turn can hide him

A turn that goes on is seen coming, so the tree is gone in time. A turn that stops dead behind a tree can't be
foreseen. This was calculated with the game's own rule, not filmed, for 1540 turns at two places (a spruce and a
thick oak): both ways round, 0.45 to 1.35 rad in 4 to 14 pictures, ending on the tree or up to 0.23 rad beside it.
"Hidden" means that the trunk covers more than nine tenths of him and is still more than 30 % there.

| Hidden for                       | Turns       |
| -------------------------------- | ----------- |
| never                            | 1068 (69 %) |
| 1 to 3 pictures                  | 174 (11 %)  |
| 4 to 6 pictures                  | 287 (19 %)  |
| 7 or 8 pictures (at most 0.27 s) | 11 (0.7 %)  |

In `quick-p` he is hidden for 3 pictures.
