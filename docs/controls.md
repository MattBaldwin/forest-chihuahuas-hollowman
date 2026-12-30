# Controls

The game plays with a keyboard and mouse or with touch (#219). Both produce the same inputs:
nothing a player can do depends on which one they use. Touch controls show only while a finger
is in use. Moving or clicking a mouse hides them at once, and the next touch brings them back.

## Keyboard and mouse

| Input             | Action                                            |
| ----------------- | ------------------------------------------------- |
| Click             | Lock the pointer for mouse look                   |
| Mouse             | Look (sensitivity and invert-Y in Settings)       |
| Right mouse       | Aim (hold)                                        |
| W A S D           | Move                                              |
| Shift / Space / C | Sprint / Jump / Crouch                            |
| Left mouse        | Light attack                                      |
| R / Middle mouse  | Heavy attack                                      |
| Q                 | Block (hold); raise it just before a hit to parry |
| X / Left Alt      | Dodge (in the direction you move; back if none)   |
| V                 | Swap camera shoulder                              |
| F                 | Flashlight on/off                                 |
| E                 | Interact: gather, pick up (press again to stop)   |
| I                 | Open or close the inventory                       |
| Enter / T         | Chat (multiplayer): Enter sends, Esc closes       |
| G, then 1–3       | Ping (multiplayer) where the crosshair meets      |
| Esc               | Release the pointer                               |
| `                 | Developer console (development and test builds)   |

## Touch

Every finger works on its own, so you can move, look and press a button at the same time.

| Touch                                 | Action                                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Thumb down in the lower-left area     | A stick appears under it. Push to walk: speed follows how far you push                                                    |
| Push the stick past its rim (forward) | Sprint (the ring turns warm)                                                                                              |
| Drag anywhere else                    | Look around (sensitivity in Settings → Touch controls; Invert Y is shared with the mouse)                                 |
| **Attack** (ember, bottom right)      | Tap: light attack. Hold: heavy attack. Slide the finger to turn while attacking. Swings aim at the nearest enemy in reach |
| **Use**                               | Gather or pick up. A tap starts it and leaves it running; tap again to stop. Hold it, and lifting stops it                |
| **Jump**                              | Jump                                                                                                                      |
| **Dodge**                             | Dodge, in the direction you push the stick                                                                                |
| **Block**                             | Block while held                                                                                                          |
| **Crouch**                            | Crouch on or off                                                                                                          |
| **Light**                             | Flashlight on or off                                                                                                      |
| Pack and Menu (top right)             | Inventory and menu, as on desktop                                                                                         |
| Chat and ping (multiplayer)           | Their buttons sit above the action buttons in portrait and to their left in landscape                                     |

### When buttons show

The HUD stays quiet until a button matters. Hidden buttons keep their place, so your thumb
learns one layout:

- **Use** shows when something is in reach to use, or while gathering.
- **Attack** and **Dodge** show when you hold a weapon or an enemy is within 12 m. That way an
  unarmed player can still fight back.
- **Block** shows when an enemy is within 12 m.
- **Jump**, **Crouch** and **Light** always show.

### Layout

**Landscape is the primary layout** (owner decision on #219). Portrait stays fully playable.

![Touch layout, landscape at night in a fight](screenshots/touch/landscape-night-combat.png)
![Touch layout, portrait](screenshots/touch/portrait-night.png)

- **Landscape.**
  - The stick spawns under the left thumb, anywhere in the left 45% of the screen below the top quarter.
  - The attack button, the largest, sits in the bottom-right corner, just inside the safe area, where the right thumb pivots.
  - The other actions sit on one tight ring 110 to 130 pt from it. Reading from straight up to the lower left: **Light**, **Crouch**, **Jump**, **Dodge**, **Block**, then **Use**.
  - Everything stays below the pack and menu buttons. With touch controls up, those two become compact glass buttons, 44 pt tall.
  - The chat and ping dock (multiplayer) sits to the left of the arc.
- **Portrait.**
  - The camera frames the ground ahead from a raised boom (#254, ADR 0054). The horizon sits at about the upper third, and you stand near the centre, a little to the side away from the buttons, from just below the middle to about three quarters down the screen, above the stick. Left-handed controls mirror this too.
  - The crosshair sits just under the horizon, about 42% of the way down, above your head (#273, ADR 0058). Its line meets the ground about 18 m ahead, and your flashlight and the aim point there, so the beam lights the path ahead rather than your feet.
  - The stick spawns in the lower half of the left side. Its idle ring sits low, below your feet.
  - The other buttons sit in two staggered columns above the attack button in the bottom-right corner, in the outer 40% of the width, clear of your character (left-handed too). The stick only starts in the left 42% of the screen, so its base never covers a button.
  - The level and XP bar moves to the top left (under the game code in multiplayer), so the bottom of the screen is the controls' alone. It does the same in landscape.
  - The Use prompt shows in the sky just above the horizon, clear of the path ahead and your character.
  - The chat and ping dock sits above the columns.
- **Safe areas.**
  - Everything stays inside the safe area: the notch or Dynamic Island on either side in landscape, the status bar in portrait, and the home indicator.
  - Every button is at least 48 pt (50 pt in landscape).
  - A new stick never starts within 64 pt of an edge, so the iOS back-swipe edge stays clear. The point where your thumb lands always reads as centred.
- The layout is data (`apps/client/src/input/touch/touch-layout.ts`), one entry per orientation. See ADR 0050.

### Settings → Touch controls

These show on touch screens only:

| Setting          | Range    | Default |
| ---------------- | -------- | ------- |
| Stick size       | 75–150%  | 100%    |
| Control opacity  | 20–100%  | 70%     |
| Look sensitivity | 30–300%  | 100%    |
| Left-handed      | on / off | off     |

Left-handed mirrors the whole layout: the stick moves to the right and the buttons to the left.

### What the browser does not do here

While touch controls are up, there is no pinch or double-tap zoom, no text selection or
long-press menu, no page scroll or bounce, and no back swipe starting from the controls.
