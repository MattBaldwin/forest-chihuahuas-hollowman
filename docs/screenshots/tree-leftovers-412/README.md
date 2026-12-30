# Tree leftovers (#412)

Upper row before, lower row after. The number is the picture of a 30 fps film of the same walk, so 3 apart is a tenth of a second. Medium quality, with the full lights and shader warm-up that a phone gets forced on (no GPU name was set), `?look=trial`, usual camera. Not cropped. The pictures were rendered one by one: they say nothing about frame rates.

| Picture                                                            | Before               | After    |
| ------------------------------------------------------------------ | -------------------- | -------- |
| `trunk-upright.jpg`, `trunk-sideways.jpg`, `bark.jpg`, `reeds.jpg` | 38e5611d (#452)      | 02ae7b20 |
| `needles.jpg`, `bush.jpg`, `night.jpg`                             | 38e5611d (#452)      | a5b56da9 |
| `signpost.jpg`                                                     | code of #452 to #454 | 02ae7b20 |

a5b56da9 to 02ae7b20 changes only how early a trunk near the lens goes. #453 and #454 change how plants are uploaded and which shaders are compiled while loading, not the look.
