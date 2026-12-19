# ADR 0007: Reconnection keeps the player's sim entity for 3 minutes

- Status: accepted
- Date: 2026-12-19
- Issue: #19

## Context

A dropped player must keep their character, party and inventory if they come back within
`RECONNECT_WINDOW_MS` (3 minutes). The drop can be a network blip (the page is still open) or a
reload or crash (the page is new).

## Decision

- **Sim (`packages/sim`):** a player has a `connected` flag. `setPlayerConnected(id, false)`:
  - keeps the entity and every component;
  - drops queued input and clears the current command, so the character stands idle (no AI
    yet: idle is the "AI" until later issues add more);
  - ignores input until the player reconnects.

  Reconnecting restarts input numbering at 0, because a reloaded page starts its own sequence
  at 1. Both transitions emit `PLAYER_DISCONNECTED` / `PLAYER_RECONNECTED`.

- **Server (`GameRoom`):** Colyseus does the transport side.
  - `onDrop` marks the player disconnected and calls `allowReconnection(client, window)`. The
    reserved seat still counts toward the 10-player cap.
  - `onReconnect` reconnects the same session id, so it is the same sim player and entity. It
    sends WELCOME and a full snapshot again.
  - `onLeave` (consented, or window expired) removes the player.
- **Client:**
  - `ColyseusTransport` turns on the SDK's automatic reconnection for the whole window:
    - No minimum uptime, so a drop in the first 5 s also reconnects.
    - Unbounded retries with backoff from 250 ms up to every 5 s.
    - It stops on its own timer at the window plus 5 s, and reports `RECONNECT_EXPIRED`.
  - Every WELCOME saves the latest reconnection token in `sessionStorage`. It is per tab, so two
    tabs never fight over one seat. A consented leave or a final disconnect clears it.
  - At boot, a stored token resumes the game with `client.reconnect(token)`. If that fails, the
    menu says why.
  - `GameTransport` gains `onConnectionChange` (`RECONNECTING` / `RECONNECTED`). This is an
    additive contract change: the worker transport never emits it.
  - While reconnecting, `GameSession` holds inputs. The HUD shows _Reconnecting…_.
  - On `RECONNECTED`, the session resets acks and recreates prediction from the next snapshot.

## Consequences

- No game rules live in the room or the client; the sim owns what a disconnected player does.
- Later systems (party, inventory, threat) read `Player.connected`. For example, enemies may
  still hurt an idle disconnected player, and that is a design decision for those issues.
- A reload resumes only in the same tab, and only while the server keeps the seat. A new tab
  must join by code, which takes a new seat.
