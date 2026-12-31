# Trees change models without a jump (#412)

One walk of 15 seconds from the camp towards the tower, by day, upright, Medium quality, filmed twice:
on `main` (82f4f321) and with the change (94816efa). 390 × 844 pixels, one picture every 1/30 s.

- `walk-old-new.mp4`: the whole walk, `main` on the left, the change on the right.
- `oak.jpg`: the maple at the top right, pictures 310 to 346, every sixth. Upper row `main`, lower row
  the change.
- `fir.jpg`: the fir at the left, pictures 366 to 402, every sixth. Rows as above.

On `main` both trees change within about 5 pictures. With the change the maple takes about 25 and the
fir about 18.

Slower alone was not enough: the fir's trunk still grew brighter by 6 steps of 255 from one picture to
the next (391 to 392), for its far model was darker up its first metres. It has the near one's colours
now, and the step is 0.3.

Not cured: when the birch near the start changes, small spots of sky show through its crown for about a second.

The pictures were rendered one by one on a machine without a graphics card: they say nothing about
how fast the game runs.
