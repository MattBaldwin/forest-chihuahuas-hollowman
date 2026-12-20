# ADR 0027: Network diet — roster, acked delta snapshots, quantized wire format, interest management

- Status: accepted (design approved by the owner in #158; implemented in #159)
- Issue: #159 (design: #158; the load test stays in #98)
- Related: ADR 0004 (transport and mirror), ADR 0005 (prediction), ADR 0006 (single-player
  worker), ADR 0007 (reconnection), ADR 0022 (performance budgets)

## Context

Every tick the room sent each client a full `SNAPSHOT` as msgpack: every entity's transform,
velocity and player state, plus each player's `playerId`, `displayName`, appearance and
equipment. With 10 players that was 5,070 B per client per tick, about 99 KB/s (≈ 810 kbps),
against a budget of 4 KB/s (bible: under 40 kbps). It was recorded as #159's debt in ADR 0022.
Single player sent the same messages through `postMessage` as structured clones, and F3 showed
about 135 KB/s down.

#158 designed the fix and the owner approved changing the `snapshot()` shape and
`@fch/protocol` for it. In the end the sim's `snapshot()` / `WorldSnapshot` did not need to
change: identity stays in memory, at full precision, and only the wire changed.

## Decision

### 1. Identity goes in a `ROSTER` message, not in snapshots

`RosterMessage { type: 'ROSTER', full, entries, removed }` carries each player entity's
`playerId`, `displayName`, `appearance` and `equipment`, keyed by entity id. The entity id is the
roster index #158 asked for: the client already has it in every snapshot, so the key costs no
bytes.

- The authority's `RosterTracker` compares each tick's snapshot with the last one sent, deeply
  for appearance and equipment, and returns a diff only when something changed.
- A diff is broadcast before the snapshot that needs it. A joining or reconnecting client gets
  `full: true` right after `WELCOME`, then its keyframe.
- The client's `RosterView` applies them. The `SnapshotAssembler` joins the roster with decoded
  wire state into the same `SnapshotMessage` the mirror and predictor always used. When an
  entity's wire state and the roster are unchanged, it reuses the same objects.

Roster messages stay msgpack (Colyseus) or structured clone (worker): they are rare.

### 2. Snapshots are binary deltas against the client's acknowledged baseline

The server sends `client.sendBytes('SNAPSHOT', bytes)`. The worker posts
`{ type: 'SNAPSHOT', bytes }` and transfers the buffer (no copy).

- **Per-client stream.** The authority keeps a `SnapshotStream` per client. Each message is
  either a delta against the newest tick that client acknowledged (its baseline) or a keyframe.
  The client's state after a message is a pure function of the baseline's state and the message.
  So a lost message, or a lost ack, never corrupts anything: the next message is built against a
  state the client is known to have (the Quake 3 model).
- **Keyframes** go out on join, on reconnect (the stream is recreated), when there is no valid
  baseline, and when the baseline is more than `MAX_BASELINE_AGE_TICKS` (64 ticks, 3.2 s) old.
  That equals `DECODER_HISTORY_TICKS`, the most the client can still decode against, so a client
  at a 2 s round trip keeps receiving deltas (32 ticks would lock it into keyframes).
- **Acks.** The client acknowledges the newest tick it decoded. The ack rides on the next
  `INPUT` as `ackTick`. If no input carries it within a tick, the client sends a standalone
  `ACK { tick }`, at most once per tick (inside Colyseus's 60 messages/s limit). The authority
  accepts an ack only for a tick it sent that is newer than the current baseline. Anything else,
  including forged or stale values, is ignored.
- **History.** The decoder keeps `DECODER_HISTORY_TICKS` (64) ticks of decoded state, more than
  any baseline the authority uses. It returns `null` for a message older than one it already
  applied, or for a missing baseline. A wrong version byte throws `WireVersionError`. The client
  reports it once: the transport disconnects with `VERSION_MISMATCH`, which the normal error
  screen shows ("Your game is out of date. Refresh the page to update.").
- **Recycled ids.** An entity id can be reused by a new entity after a despawn. The stream
  records the tick each id was born at; an id whose birth is newer than the baseline is sent as
  removed and added again, and every added entity carries `tick − born`. The client compares
  births, so it never holds back or continues a despawned entity under a reused id.

### 3. Quantization happens only on the wire

`wireFrame(snapshot)` quantizes each tick once, shared by every client's stream. The sim and its
authoritative outcomes keep full precision. Clients see quantized values, as they saw rounded
msgpack floats before.

| Field            | Step                                | Notes                                     |
| ---------------- | ----------------------------------- | ----------------------------------------- |
| position x, y, z | 1/512 m (≈ 2 mm)                    | clamped to ±2²⁹ steps                     |
| yaw              | 1/4096 turn                         | wraps; deltas take the short way round    |
| velocity x, y, z | 1/64 m/s                            |                                           |
| pitch            | 1/1024 rad                          |                                           |
| stamina          | 1/16                                | only when present                         |
| player flags     | grounded, connected, movement index | one integer                               |
| item count       | integer                             | item id as a string, only when it changes |

Each entity has a **shape**: a bit set of the field groups it carries (`TRANSFORM`, `VELOCITY`,
`PLAYER`, `STAMINA`, `ITEM`).

### 4. Prediction makes steady motion cost almost nothing

Both ends predict each field from the entity's last two samples on the chain (second-order
extrapolation, deterministic integer math). Position is predicted from the trapezoid of the
previous velocity and the decoded new velocity, so velocity fields come first. A field is sent as
`value − prediction`, zigzag-mapped, in Exp-Golomb code. Each message picks the code order per
field (4 bits each) to fit that message's deltas. An entity whose every field matches its
prediction costs 1 bit.

### 5. Interest management for AI-driven entities

Kinds `CHIHUAHUA` and `ENEMY` are sent to a client according to their horizontal distance from
that client's player:

- within `NEAR_RADIUS_M` (8 m): every tick;
- within `VIEW_RADIUS_M` (48 m, where the thinnest fog lets 2% of the light through): every 2nd
  tick (10 Hz);
- beyond that: every 4th tick (5 Hz).

Updates are staggered by `(tick + id) % every`, so they spread across ticks.

- A held-back entity costs 2 bits and keeps its baseline state and that state's tick (its
  origin). The client then shows the newest origin, lists held ids as `stale`, and the mirror
  takes no interpolation sample from them. Interpolation runs between the updates actually
  received, so remote motion stays smooth and is never stretched.
- The tiers are policy data (`DEFAULT_INTEREST`). A new kind of creature joins by adding its kind
  to `kinds`.
- Players, items and every other kind are sent every tick.
- Single player uses `NO_INTEREST`: nothing crosses a network there, and its interpolation delay
  is a single tick.

The literal #158 design reduced only entities "far outside the view radius". The 10 Hz mid tier
(8–48 m) is an additive, agent's-choice policy on top, accepted by the supervisor as policy data.
8 m covers the player's own party and anything within reach; a creature farther away at 10 Hz is
spanned by the 100 ms interpolation delay, so it is drawn just as smoothly.

Measured at 150 ms round trip, 10 players + 40 chihuahuas that wander (seeded random walk with
stops, starts and hops; see §Consequences):

| Policy                               | kbps |
| ------------------------------------ | ---- |
| view-radius rule only (orbiting)     | 36.2 |
| near 16 m, mid 10 Hz                 | 34.5 |
| near 12 m, mid 10 Hz                 | 32.7 |
| near 16 m, mid every 3rd tick        | 35.3 |
| **near 8 m, mid 10 Hz** (the policy) | 30.9 |

With chihuahuas that orbit smoothly, the same policy costs 27.3 kbps.

### 6. Single player uses the same encoder

`LocalGameHost` runs a `SnapshotStream` and a `RosterTracker` in the worker. The worker transport
decodes with the same `SnapshotReceiver` as the Colyseus transport, so F3 shows what multiplayer
would cost.

### 7. Prediction, reconciliation and interpolation are unchanged

The transports still emit `SnapshotMessage` with `ack`, full entity state and identity, so the
predictor, reconciliation and the mirror see the same data as before. The additions are the
`stale` list described in §5 and the exact motion described in §8.

### 8. The local player's prediction replays from exact motion

The character motor is chaotic at contacts (ground, slopes, colliders): replaying the same inputs
from a start a fraction of a millimetre away can end up centimetres to half a metre apart. A
predictor that rewound to the wire's 2 mm-rounded position would therefore keep "correcting" a
player who stands still on a slope, and its `grounded` flag could flicker. Measured in
`packages/sim/tests/prediction.test.ts`: up to 0.49 m of drift when reconciling from rounded
state; even 1/65536 m rounding gave 0.56 m. Rounding velocity, yaw, pitch and stamina alone is
harmless.

So reconciliation never replays from rounded motion when it can avoid it:

- When the server's state for the acknowledged tick agrees with the predictor's own history
  within `WIRE_ROUNDING` (half a step per field plus 10⁻⁵ of float slack), the predictor keeps its
  own full-precision state for that tick: the wire only rounded a correct prediction.
- Otherwise it starts from the server's rounded state and reports `synced = false`. The client
  sends `RESYNC`, at most once a second while unanswered. The authority answers with `MOTION`
  (the player's exact `PlayerMotion` at that tick) just before that client's next snapshot, but
  never sooner than `MOTION_MIN_INTERVAL_TICKS` (one second) after the previous one; a request
  inside that interval waits. The receiver attaches it to that snapshot as
  `SnapshotMessage.motion`, and the predictor reconciles from it exactly. `MOTION` is also sent
  at once on every join and reconnect.
- On Colyseus `MOTION` is a 78-byte bytes message (`encodeMotion` / `decodeMotion`):
  `version:u8 flags:u8 tick:u32le`, then `x y z yaw pitch vx vy vz stamina` as float64le
  (flags bit 0: grounded). Version 3 (ADR 0031) appends the combat and stamina bookkeeping
  prediction cannot follow (`action:u8 elapsed:u16le duration:u16le sinceDrain:float64le`;
  flags bit 1: present, bit 2: exhausted), making it 91 bytes. msgpack with key names took 148 bytes. The sim worker posts the
  object.

Measured: with wire rounding, a standing player has zero `grounded` transitions over 10 s; moving
at 150 ms latency the largest correction is 1.9 mm (two resyncs); with jitter and loss,
corrections match full-precision snapshots. Remote entities are only drawn, never replayed, so
they need none of this. `RESYNC`, `MOTION` and `SnapshotMessage.motion` are additive.

## Wire layout (version 2)

Version 3 (ADR 0031) appends the `COMBAT` shape bit and its three fields, and makes `COMBAT` a
_gated group_ (`GATED_SHAPES`): after `changed:1` comes one `live` bit per gated group, and the
group's field orders are written only when it is live (some changed entity sends it). In a live
group each changed entity leads the group with `moved:1` and sends its fields only when moved.
A group that rarely changes therefore costs one bit a message, not 4 bits a field plus a bit an
entity. The rest of the layout below is unchanged.

A bit stream; `V` is a prefix-coded unsigned varint (4/8/12/16/32-bit buckets), `Vs` is a
zigzag-mapped signed `V`.

```
version:8  keyframe:1  tick:V  [tick − baseTick:V]  timeMs − tick·50:Vs  phase:V  ack − baseAck:Vs
removed: count:V, then id gaps:V                       (ascending ids)
changed:1 [order per field: 11 × 4 bits]
for each baseline entity still present, in id order:
  0                    unchanged (equals its prediction)
  10                   held back by interest management
  110 fields           changed: (value − prediction) in Exp-Golomb, per field order
  111 kind shape fields replaced: absolute values
added: count:V, then per entity: id gap:V tick − born:V kind:V shape:V absolute fields:Vs [item id]
```

The field order is `FIELD_ORDER`: velocity x, y, z; position x, y, z; yaw; pitch; stamina;
player flags; item count. Only the fields in the entity's shape are written.

## Versioning rules

- The first byte of every snapshot is `PROTOCOL_VERSION` (now **2**). `WELCOME` and the
  server's version check already reject a mismatched client. The byte makes a mismatched decoder
  throw instead of misreading data.
- **Any change to the binary layout bumps `PROTOCOL_VERSION`.** This covers a field, a step, the
  order, the prediction or the codes. Old and new clients never share a room.
- To add data, add a new `SHAPE` bit and append its fields to the end of the field table and
  `FIELD_ORDER`. Never reorder, rescale or reuse an existing field or bit. Prediction must stay
  bit-identical on both ends: integer math only, no floats that differ by platform.
- The `MOTION` layout starts with the same version byte and follows the same rule.
- JSON messages (`ROSTER`, `INPUT.ackTick`, `ACK`, `RESYNC`) follow the existing rule
  for the protocol package: add optional fields; never rename or remove them without an approved
  discussion issue.

### Adding a field to a snapshot type

`snapshotFields()` in `packages/protocol/src/wire/fields.ts` lists every field of
`WorldSnapshot`, `EntityState`, `TransformState`, `VelocityState`, `PlayerState` and
`WorldItemState` with its carrier, `wire` or `roster`. It is checked with
`satisfies Record<keyof …, Carrier>`, so a new field does not compile until it is listed: a field
can never be dropped silently. `wire.test.ts` round-trips a fixture with every field set (typed
`Required<…>`, so it must be extended too).

- **A `roster` field** (identity, rarely changing): add it to `RosterEntry`, `RosterTracker`'s
  comparison and `SnapshotAssembler`. No version bump.
- **A `wire` field** (per-tick state): add a `SHAPE` bit if it is optional, append its fields to
  the end of the field table and `FIELD_ORDER`, quantize it in `toWire` / `fromWire`, and bump
  `PROTOCOL_VERSION`.

`snapshotFields` is a function rather than a constant so production code never builds the
object: V8 shares hidden classes between literals with the same keys, and strings under `x`/`y`/`z`
would make every `{x, y, z}` vector in the render loop box its numbers (the frame-allocation test
caught this).

## Consequences

- **Measured** (`tools/perf`; 10 players with bot inputs plus 40 chihuahuas, 60 s, 150 ms round
  trip, Colyseus's 10-byte header included): 193.3 B mean per snapshot (max 761 B), down from
  5,070 B. The chihuahuas wander: a seeded random walk that stops, starts, changes gait and
  heading every 0.3–2 s and hops, with acceleration limited like the real movement code. The
  gated number also counts a client that mispredicts all the time, so it gets a `MOTION` (86 B
  with its header) every second, the most the server sends: 3.95 KB/s, 31.6 kbps per client,
  down from 99 KB/s. Without resyncs it is 30.9 kbps. Chihuahuas that orbit smoothly (the easy
  case for prediction) cost 27.9 kbps with the same resyncs; both are reported. With 10 players and no
  chihuahuas, the largest message is well under the 1.5 KB limit. A join costs a 725 B keyframe,
  a 3.4 KB roster and an 86 B `MOTION`, once. On the benchmark path, F3 net ↓ in single player went from
  135.1 KB/s to 1.3 KB/s.
- The perf gate now measures this (`net.snapshotBytesPerSecond`, under budget, no debt).
  `tools/perf/tests/net-budget.test.ts` checks #159's limits in `pnpm test`.
- The server's CPU cost per client is one encode per tick over the frame quantized once. The
  decoder costs the client about what msgpack decoding did.
- The network simulator (`?lag=&jitter=&loss=`) works in dev and end-to-end builds
  (`DEBUG_HANDLES`), never in a deployed one. `&netsim=wire` moves it inside the Colyseus
  transport, below the decoder: raw snapshots, inputs and acks are delayed and can be lost, so the
  delta and ack chain sees real loss. The e2e spec `multiplayer-latency.spec.ts` runs two clients
  at 150 ms (jitter 20 ms, 5% loss) through it, with movement and a reconnect, and checks that
  each player's view of the other converges. It caught a reconnect race: the SDK queues messages sent while
  its socket is closed and replays them after reconnecting, so an old INPUT (from before the
  server restarted input numbering) could stall the player's new inputs. Droppable messages
  (`INPUT`, `ACK`) now go out only on the open connection they were sent on. The property tests in
  `packages/protocol/tests/wire.test.ts` cover the same cases exhaustively at the codec level.
- `apps/server/src/rooms/snapshot-encoder.ts` (`FullSnapshotEncoder`, ADR 0004) is gone.
  `fullSnapshotMessage` stays as the reference full form for tests and measurements.
