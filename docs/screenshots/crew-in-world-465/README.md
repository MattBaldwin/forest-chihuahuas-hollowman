# The crew in the world (#465), films for review

Endgame start (`?start=endgame&crew=on`), medium quality, an iPhone 13 upright and sideways, day and
night. Each film is 10 s at 30 pictures a second, in game time: the stick forward for 3 s, let go
for 2 s, the stick back for 3 s (the player turns round and walks towards the camera), let go for
2 s.

The four are Cairn (gravewatch), Boom (thunder), Whisper (hush) and Glim (lantern), each with its
own coat tint and size from content (`chihuahua.coat`).

How they were made: the renderer on the capture machine draws about one picture a second, so the
game's clock (page and sim worker alike) was slowed to 0.008 of real time once the game had loaded,
every composited picture was kept with its game time, and the film takes the nearest picture for
each 1/30 s. Every film has 299 or 300 distinct pictures of its 300.

- `endgame-up-day.mp4`, `endgame-up-night.mp4`: upright.
- `endgame-side-day.mp4`, `endgame-side-night.mp4`: sideways.

## Coats set, not multiplied (`coats/`)

Stills of the four after the coats were set to their own colours (the paint keeps its brightness
and its light chest, muzzle and inner ear; its fawn hue is dropped): Cairn slate grey, Boom
chocolate, Whisper cream, Glim gold. By day from the side and from behind (the behind still has
Glim and Boom in a tree's shadow), and at night. The small orange dog is a wild one. The films
above were made before this change.

At night Cairn and Whisper came close. Cairn is now a third darker (`#59606a`) and Whisper a
warmer cream (`#ffd08c`): `night-pair-a.jpg` and `night-pair-b.jpg` show the two side by side
(Whisper is the lighter one), from either side.
