# The step into a punch

Bare hands, phone upright, 30 pictures a second. The enemy is a stand-in that does not fight back, except in the two fights. Every picture has its number.

**What was filmed:** playable build 8 (`5191f7008`) with #464 (`bb460ae01`, as the patch there) and this branch at `082d19f78`, joined locally. This branch alone still has an older day look.

## Every picture of the contact, at 2.0 m

|                 | First blow, 12 to 20                      | Second blow, 27 to 33                      |
| --------------- | ----------------------------------------- | ------------------------------------------ |
| Day, light off  | [contact at 17](day-2.0-first-blow.jpg)   | [contact at 29](day-2.0-second-blow.jpg)   |
| Night, light on | [contact at 17](night-2.0-first-blow.jpg) | [contact at 29](night-2.0-second-blow.jpg) |

The fist, the flash and the hit come in the same picture; the head goes back in the next ones.

## At real speed, 2.0 m

|       | Light off                   | Light on                   | An enemy that fights back          |
| ----- | --------------------------- | -------------------------- | ---------------------------------- |
| Day   | [film](day-light-off.mp4)   | [film](day-light-on.mp4)   | [film](day-fight.mp4) (light off)  |
| Night | [film](night-light-off.mp4) | [film](night-light-on.mp4) | [film](night-fight.mp4) (light on) |

## Other distances, every third picture

|       | Day, light off       | Night                             |                                                |
| ----- | -------------------- | --------------------------------- | ---------------------------------------------- |
| 1.6 m | [strip](day-1.6.jpg) |                                   | three hits                                     |
| 2.0 m |                      | [strip](night-2.0.jpg), light on  | three hits                                     |
| 2.2 m | [strip](day-2.2.jpg) | [strip](night-2.2.jpg), light off | three blows into the air: too far for the step |

## Do the feet carry him?

First blow at 2.0 m, measured on the test stage at 30 pictures a second (cm). The body went 20 cm a picture for three pictures before, with both feet sliding along.

| Picture                                        | 9    | 10   | 11   | 12   | 13   | 14 (contact) | 15 to 18 |
| ---------------------------------------------- | ---- | ---- | ---- | ---- | ---- | ------------ | -------- |
| Body goes                                      | 12.7 | 12.7 | 12.7 | 12.7 | 9.3  | 0            | 0        |
| Left foot goes (in the air to 12, then down)   | 13.7 | 30.1 | 47.9 | 12.3 | 3.8  | 0.0          | 0.0      |
| Right foot goes (pushes off, then comes after) | 13.9 | 10.3 | 4.0  | 3.5  | 11.9 | 14.3         | 1 to 2   |

- The front foot does not move from the contact until the next blow. In its landing picture (13) it still goes 3.8 cm.
- The second blow steps 6.7 cm a picture; the front foot is down again in the contact picture and moves 0.0 cm after it.
- The third pulls the front foot 7.5 cm once, in the picture it lands, to keep the fist on the skin.

`apps/client/tests/fists-step-feet.test.ts` holds the body under 4 m/s and the planted foot under 1 cm a picture.
