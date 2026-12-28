# #340 (#337 health, stamina, where a hit came from) in the 16 HUD states

Head `8c6a588c`. Merges second, after #300. #343 and #397 are stacked on it, and the four pass or fail as one stack (see `README.md`).

What in the pictures is #340's work:

- **The health card:** 62 with the notch where the last hit took it from (10 upright), 53 (10 sideways), 92 (15), 58 (11), 18 in red, low (14 upright), and 0 with the broken heart while down (07). The bar always has the same length; the room for "−N" is kept.
- **Where a hit came from:** the arrow on the ring at the top of the screen (10 sideways, upper middle).
- **No card at full health and calm:** the card is not drawn (01, 02, 04, 08, 12).
