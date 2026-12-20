# ADR 0043: Text chat and world pings

- Status: accepted
- Issue: #87

## Context

Co-op needs communication, and the bible rules out voice: text chat and pings only. Both must work
in the lobby and in game, stay out of single player, and respect Non-Negotiables 2 and 3: the
server decides every limit, and the room handler only routes. The network budget (Non-Negotiable 10) is already close to its limit on the benchmark, so chat and pings must cost nothing per tick.
The owner plays on an iPhone, so both need a touch path.

## Decision

1. **Intents in, events out.** `@fch/protocol` already had `CHAT { text }` and `PING { x, y, z }`
   intents. `PING` gains an optional `pingType` (additive: without it, the content's default type).
   Results go out as `EVENTS` with new event types added by declaration merging from
   `protocol/src/comms.ts`: `CHAT_MESSAGE`, `PING_PLACED`, `PING_REMOVED` and `PING_SYNC` (every
   live ping, for a client that just arrived). A ping carries `remainingMs` rather than an
   absolute time, so client and server clocks never need to agree; each client drops a ping when
   its own clock says it expired. Nothing goes in the snapshot: a message costs bytes once, when
   it is sent.
2. **Rules in `@fch/sim` (`Comms`), owned by the room like `Lobby`.** Pure state with time passed in
   (`{ nowMs, tick }`), so it is deterministic and covered by Vitest:
   - chat: `sanitizeChatText`, then a per-player token bucket (burst 4, one more every 2 s), and
     the same text twice in a row within 4 s is refused;
   - pings: in game only, a known type, finite coordinates within the type's range of the player
     (horizontally) and 40 m above or below them; a token bucket (burst 3, one every 1.5 s); at
     most 3 live pings per player, a fourth replacing their oldest (`PING_REMOVED: REPLACED`);
     a leaving player's pings go with them (`PLAYER_LEFT`); expiry by the type's lifetime.
     Refusals come back as the intent result's reason (`RATE_LIMITED`, `OUT_OF_RANGE`, ...). The
     numbers are agent's choice in `comms/config.ts`.
3. **Ping types are content** (`ping-type`: name, glyph, colour, lifetime, range, picker order,
   one default). Danger, loot and go here ship; another is one file. Glyphs are a closed set the
   client draws (`WARNING`, `LOOT`, `WAYPOINT`), so a new glyph is the only code change a new
   look would need.
4. **Sanitizing is plain text, done by the authority.** NFC, then control characters (C0, C1,
   DEL), bidirectional overrides, embeddings, isolates and marks, and invisible characters (zero
   width space, word joiner, BOM, soft hyphen, Hangul fillers, ...) are removed; zero width joiners
   stay for emoji. Runs of combining marks are capped at 3, whitespace collapses, and the text is
   cut to 140 code points (never splitting a surrogate pair). Display names in chat events get
   the same treatment. Clients render chat as React text nodes, never as HTML.
5. **Markers are pooled HTML over the canvas, not 3D objects.** The game scene projects each live
   ping through the camera every frame and moves a pooled element with a transform. Fog, grading,
   grain and darkness never reach them, so they stay readable at night; they add no shader
   programs, draw calls or GPU memory, and after the warm pool (8) nothing is created per ping.
   Each shows its glyph, type, distance from the local player and owner; off screen or behind the
   camera, a marker sits on the screen edge with an arrow toward it. A marker fades over its last
   2.5 s.
6. **Placing.** Desktop: G opens a picker under the crosshair, 1–9 places that type where the
   crosshair meets the ground. Touch: the ping button, a type, then a tap on the ground. The
   client ray-marches the terrain height from the camera (`ping-aim.ts`) and pulls a point beyond
   the type's range back toward the player, so a ping always lands; the authority checks again.
   Chat opens with Enter or T (or the chat button); in game it is a compact log at the bottom right
   that fades when idle, and in the lobby a panel. Inputs use 16 px text so iOS Safari never zooms.

## Consequences

- The worst case on the wire is bounded by the rate limits: ten players at the sustained rates add
  a few kbps in total while they spam, and nothing at all otherwise. The benchmark is unchanged.
- Single player never creates a `Comms`: the worker answers the intents `UNSUPPORTED_INTENT`, and
  the UI hides chat and pings outside multiplayer.
- Profanity filtering, muting and per-player colours are not in v1; they can be added to `Comms`
  and the chat event without changing the protocol's meaning.
