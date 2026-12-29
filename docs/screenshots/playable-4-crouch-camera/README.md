# The camera at the start and end of a sneak (#326)

Medium, iPhone size, 30 frames a second, Chromium with the recorder in `apps/client/scripts/combat-clip.ts`.
"Before" is `90dcea6b`, "after" is the same with `5caf0dad` and `7178b6f2`. Crouch is pressed at frame 9 and again at
frame 57.

- `sneak-upright.mp4`, `sneak-sideways.mp4`: walking, down into a sneak, up again. Left before, right after.
- `frames.jpg`: the same as crops. First upright, then sideways: going down frame by frame, then coming up, every
  second frame. The number is the frame.

## Measured

Screen heights are in points from the top (844 upright, 390 sideways). They are two takes: "after" runs about one frame
ahead, and the head is where the "after" take has it.

Coming up, the head ends further down the screen. Before that it went the other way by 38 (upright) and 34 (sideways);
now by 11 and 10.

| Frame | Head over ground (m) | Camera height, before → after (m) | Head on screen, before → after (px) | Sideways: camera (m) | Sideways: head on screen (px) |
| ----- | -------------------- | --------------------------------- | ----------------------------------- | -------------------- | ----------------------------- |
| 11    | 1.24                 | 3.08 → 2.92                       | 481 → 469                           | 1.52 → 1.43          | 209 → 204                     |
| 12    | 1.17                 | 2.73 → 2.67                       | 445 → 448                           | 1.32 → 1.28          | 197 → 199                     |
| 13    | 1.11                 | 2.51 → 2.47                       | 429 → 432                           | 1.19 → 1.17          | 194 → 196                     |
| 14    | 1.06                 | 2.37 → 2.33                       | 422 → 422                           | 1.11 → 1.09          | 195 → 195                     |
| 15    | 1.02                 | 2.28 → 2.24                       | 419 → 417                           | 1.06 → 1.04          | 196 → 196                     |
| 16    | 1.00                 | 2.22 → 2.19                       | 417 → 414                           | 1.02 → 1.01          | 197 → 197                     |
| 17    | 0.97                 | 2.19 → 2.17                       | 416 → 414                           | 1.00 → 0.99          | 198 → 197                     |
| 18    | 0.95                 | 2.17 → 2.15                       | 416 → 414                           | 0.99 → 0.98          | 199 → 198                     |
| 58    | 0.92                 | 2.13 → 2.13                       | 414 → 415                           | 0.97 → 0.97          | 199 → 199                     |
| 59    | 1.04                 | 2.13 → 2.19                       | 414 → 404                           | 0.97 → 1.00          | 199 → 192                     |
| 60    | 1.19                 | 2.13 → 2.31                       | 402 → 408                           | 0.97 → 1.08          | 188 → 189                     |
| 61    | 1.26                 | 2.13 → 2.45                       | 391 → 422                           | 0.97 → 1.16          | 179 → 190                     |
| 62    | 1.26                 | 2.13 → 2.58                       | 383 → 433                           | 0.97 → 1.23          | 171 → 191                     |
| 63    | 1.28                 | 2.13 → 2.70                       | 377 → 444                           | 0.97 → 1.30          | 166 → 193                     |
| 64    | 1.29                 | 2.13 → 2.79                       | 377 → 453                           | 0.97 → 1.35          | 166 → 196                     |
| 66    | 1.31                 | 2.28 → 2.92                       | 395 → 465                           | 1.06 → 1.43          | 173 → 203                     |
| 68    | 1.37                 | 2.51 → 3.00                       | 421 → 472                           | 1.19 → 1.47          | 184 → 207                     |
| 70    | 1.36                 | 2.67 → 3.04                       | 440 → 476                           | 1.28 → 1.50          | 192 → 210                     |
| 72    | 1.34                 | 2.79 → 3.06                       | 451 → 480                           | 1.35 → 1.51          | 197 → 211                     |
| 74    | 1.33                 | 2.87 → 3.07                       | 458 → 483                           | 1.40 → 1.52          | 199 → 210                     |
| 76    | 1.31                 | 2.93 → 3.08                       | 465 → 484                           | 1.43 → 1.52          | 202 → 209                     |
| 78    | 1.36                 | 2.98 → 3.08                       | 471 → 482                           | 1.46 → 1.52          | 205 → 210                     |
