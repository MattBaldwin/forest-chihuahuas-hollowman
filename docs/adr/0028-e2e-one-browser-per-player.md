# ADR 0028: Every end-to-end player who enters the game has a browser of their own

- Status: accepted (agent's choice, within #175)
- Issue: #175
- Related: ADR 0024 (load marks), ADR 0023 (render hot paths)

## Context

`multiplayer.spec.ts` failed on CI from time to time because the HUD did not show within the
wait after the host pressed Start. It failed on `main` and on several pull requests. Even a 60 s
wait failed. The traced retry usually passed, and local runs did not reproduce it.

It was not a race in the game. The server ran its first tick 29 ms after `START_GAME`, and both
clients received LOBBY (IN_GAME), WELCOME and SNAPSHOT in order and switched scenes. Both
players' pages were in **one browser**, though, and pages of one browser share its GPU process.
On CI that process is a software rasterizer (SwiftShader). While one player's game renders, every
synchronous GL call the other page makes waits behind a whole frame of it. Each new shader
program needs such calls (link status, uniform locations).

- **CI, the second page to reach the game:** its first frame was one main-thread task of 2.5 s
  to 14.5 s. The page that got there first took about 0.5 s.
- **Controlled local run, with the other page already in game:** in the same browser, `load()`
  took 6.4 s and the first frame 7.0 s. In a browser of its own, they took 2.5 s and 0.6 s.

Playwright cannot poll a page during such a task. It reported "element(s) not found" from its
last poll before the HUD appeared, although the game had started. Real players never share a
GPU process with another player, so the game itself did not change.

## Decision

1. **A spec that puts two or more players in the game gives each one a browser of their own.**
   The first player uses the test's `browser`. Each further one uses `launchPlayerBrowser` in
   `tests/e2e/support/players.ts`, which launches another browser of the same type with the same
   flags (`playwright[browserName].launch(launchOptions)`). The spec closes it after the test. Players who stay in the menu or lobby (for example the 11th player in `room-full`) may
   share the test's browser.
2. **Players render at the default preset.** Lowering the preset only shortens the other page's
   frames. A shared browser at Low still put the HUD 18.75 s into its 20 s wait on CI.
3. **Browser specs explain their failures in the job log.** `tests/e2e/support/diagnostics.ts`
   records each page from the moment it opens: its own record (load marks, scene, lobby and
   connection transitions, long tasks, WebGL context loss, echoed through the console so it
   arrives even when `page.evaluate` cannot), console and page errors, and WebSocket control
   frames. A failed test prints all of it, with each page's store state and visible text, and
   attaches screenshots. CI's trace artifact only comes from the re-run, which usually passes.

## Consequences

- Multiplayer specs are slower to set up (one more browser launch, about 1 s). They no longer
  depend on which page reaches the game first.
- Timeouts stay as they are. A future stall is diagnosed from the printed record, not by raising
  a wait.
- Each extra browser has its own GPU process, and on 4 CPUs two are fine. A spec with many
  players in the game would need more cores, or players that do not render (bots, as
  `room-full` uses).
