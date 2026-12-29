# The camera at the start and end of a sneak (#326)

Medium, iPhone size, 30 frames a second, Chromium with the recorder in `apps/client/scripts/combat-clip.ts`.
"Before" is `90dcea6b`, "after" is the same with `5caf0dad`. Crouch is pressed at frame 9 and again at frame 57.

- `sneak-upright.mp4`, `sneak-sideways.mp4`: walking, down into a sneak, up again. Left before, right after.
- `frames.jpg`: the same as crops. First upright, then sideways: going down frame by frame, then coming up, every
  second frame. The number is the frame.

## Measured

The player's height is the same before and after. Screen heights are in points from the top (844 upright, 390 sideways).

| Frame | Head over ground (m) | Camera height, before → after (m) | Head on screen, before → after (px) | Sideways: camera (m) | Sideways: head on screen (px) |
| ----- | -------------------- | --------------------------------- | ----------------------------------- | -------------------- | ----------------------------- |
| 11    | 1.37                 | 3.08 → 3.08                       | 481 → 481                           | 1.52 → 1.52          | 209 → 209                     |
| 12    | 1.25                 | 2.73 → 2.92                       | 445 → 466                           | 1.32 → 1.43          | 197 → 207                     |
| 13    | 1.19                 | 2.51 → 2.67                       | 429 → 447                           | 1.19 → 1.28          | 194 → 202                     |
| 14    | 1.12                 | 2.37 → 2.47                       | 422 → 433                           | 1.11 → 1.17          | 195 → 200                     |
| 15    | 1.05                 | 2.28 → 2.33                       | 419 → 424                           | 1.06 → 1.09          | 196 → 199                     |
| 16    | 1.00                 | 2.22 → 2.24                       | 417 → 419                           | 1.02 → 1.04          | 197 → 198                     |
| 17    | 0.97                 | 2.19 → 2.19                       | 416 → 417                           | 1.00 → 1.01          | 198 → 198                     |
| 18    | 0.95                 | 2.17 → 2.17                       | 416 → 416                           | 0.99 → 0.99          | 199 → 198                     |
| 59    | 0.92                 | 2.13 → 2.13                       | 414 → 414                           | 0.97 → 0.97          | 199 → 199                     |
| 60    | 1.05                 | 2.13 → 2.13                       | 402 → 402                           | 0.97 → 0.97          | 188 → 188                     |
| 62    | 1.22                 | 2.13 → 2.13                       | 383 → 383                           | 0.97 → 0.97          | 171 → 171                     |
| 64    | 1.36                 | 2.13 → 2.13                       | 377 → 377                           | 0.97 → 0.97          | 166 → 165                     |
| 66    | 1.33                 | 2.28 → 2.16                       | 395 → 382                           | 1.06 → 0.99          | 173 → 167                     |
| 68    | 1.32                 | 2.51 → 2.32                       | 421 → 399                           | 1.19 → 1.08          | 184 → 174                     |
| 70    | 1.31                 | 2.67 → 2.50                       | 440 → 421                           | 1.28 → 1.18          | 192 → 183                     |
| 72    | 1.33                 | 2.79 → 2.66                       | 451 → 437                           | 1.35 → 1.28          | 197 → 190                     |
| 74    | 1.36                 | 2.87 → 2.79                       | 458 → 449                           | 1.40 → 1.35          | 199 → 195                     |
| 76    | 1.36                 | 2.93 → 2.89                       | 465 → 460                           | 1.43 → 1.41          | 202 → 200                     |
| 78    | 1.34                 | 2.98 → 2.95                       | 471 → 468                           | 1.46 → 1.45          | 205 → 204                     |
