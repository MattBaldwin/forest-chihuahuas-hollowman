# Struck as a dodge sets off (#310, #393)

Top row: before (02f6a135, which has #440 at 837cd55c). Bottom row: after (the same with 0c334c2f and the camera patch
from #393). One picture is a thirtieth of a second, counted from the hit (`+0`). The numbers in the corner are the
film's working name and the picture.

- `upright.jpg`, `sideways.jpg`: two Hollowed, 0.9 s between their attacks, every one of their blows a heavy one, and
  a simulated round trip of 150 ms (`?lag=150`). Without the lag a dodge is broken off after one picture at most: from
  the next tick on it cannot be hit. With it, as for a player who has joined somebody else's game, one or two pictures
  of the dodge are drawn before the host's word of the hit arrives.
- `upright.mp4` (before on the left), `sideways.mp4` (before on top): the same, 1.3 s, the hit at 0.87 s.
- Before: the feet go on apart under the stagger and the body falls flat behind them. After: the feet stay under the
  body, and the chest and head give way to the blow.

Not in these pictures: the dodge that was pressed is done after the stagger, and with lag its first picture is already
five eighths of the way through it. That is a jump, before and after alike, and not part of this change.
