# #340 (#337 health, stamina, where a hit came from) in the HUD states

Head `8c6a588c`. Merges second, after #300. #343 and #397 are stacked on it, and the four pass or fail as one stack (see `README.md`, which numbers the frames).

What in the pictures is #340's work:

- **The health card:** 80 (10), 79 (11), 99 (12), 100 at night with a foe near (6), and 0 with the broken heart while down (8). The bar is one length at every health and runs up to the number's column; the empty part is a light groove. At 100, 50 and 10 side by side, and with a "−23" tab after a hit: `fixes/health-100-50-10-hit.png` (`f1d5b75a`, in #397).
- **Where a hit came from:** the threat arrow on the ring (10, 11).
- **No card at full health and calm:** the card is not drawn (1–5, 9, 13–18).
- **A faded card leaves nothing behind** (the owner's pale box, `6ede9c8a` in #397): `fixes/vitals-shadow-before-after.png`.
