# ADR 0052: The Hollowman infiltrates text chat (generated replies)

- Status: accepted
- Issue: #230 (design #227; bible row "Generated dialogue", amended by #227)

## Context

The owner wants the Hollowman to join multiplayer text chat under an ordinary username, sound
like a player at first, then grow stranger until he reveals that the players woke him and he is
getting out of the game to find them. He must react to what players actually type and not repeat
himself, which fixed lines cannot do, so the words come from a language model (the bible's
"Generated dialogue" row). The model's output is not deterministic and needs a secret, so it
cannot live in the sim, and nothing about it may reach the client. Chat leaves our server while
the feature is on, so players must be told and the host must be able to turn it off. Owner
decisions: Claude Haiku 5.5 (`claude-haiku-5-5`), on by default.

## Decision

1. **Rules in `@fch/sim` (`Infiltrator`), owned by the room like `Comms` (ADR 0043).** Pure state,
   seeded (`createRng(seed).fork('infiltrator')`), with time and game context passed in. It runs
   any arc generically, stage by stage:
   - a stage is entered when every gate holds (time and his lines in the stage before) and, if
     any trigger is given, one of them holds (a night begun, a camp tier reached, players
     reacting to him); then a seeded delay;
   - limits: a minimum gap between his lines and a cap per stage;
   - each player line is rolled once against the stage's reply chance; among those he would
     answer, lines that react to him ("who are you") weigh more, then newer ones;
   - he may also speak on entering a stage, and unprompted after a silence if players talked;
   - tells and fallback lines are drawn without replacement (the fallback bag only moves when a
     fallback line is actually used);
   - `update()` returns a turn (stage, brief, tell, the line he answers, recent chat, his own
     lines, the next fallback, who he is in chat); `deliver()` takes the words back and emits an
     ordinary `CHAT_MESSAGE` through `Comms.say` (same sanitizing and message id sequence as a
     player's line). One turn is open at a time, and the arc waits for it.
   - A stage can require a beat of its first line (`entryBrief`, `entryMustInclude` phrase
     groups, `entryLines`). The turn carries it, and `deliver()` replaces a first line that
     misses any group with one of the stage's entry lines, so the beat always lands. The
     standard arc uses it for the climax: his first line as THE HOLLOWMAN always says they woke
     him and that he is getting out of the game to find them.
   - Real distress in a player line (content phrases) silences him for the rest of the session
     and drops any open turn. While he is off, no chat is gathered for him at all.
2. **Content in `@fch/content`.** `infiltrator-persona` (persona and rules for the prompt, reveal
   name, username patterns and word lists, reaction, distress and banned phrases) and
   `infiltrator-arc` (an ordered list of stages: brief, tells, fallback lines, limits, entry
   conditions, display, an optional entry beat). A content check makes sure an entry beat comes
   whole, on a stage that speaks on entry, and that every entry line carries it. Adding a stage, tell or line is a content change. Two arcs ship:
   `standard` (the default) and `rehearsal`, the same stages on a minutes-long clock that wakes
   only when a player reacts to him, for end-to-end tests, demos and the sample script.
3. **Words in `apps/server` (`hollow-voice`).** The only place the game calls a model, through the
   official `@anthropic-ai/sdk`:
   - `messages.parse` with structured output `{ text }` (`zodOutputFormat`), effort from config
     (default `low`), `max_tokens` 2048, one attempt (`maxRetries: 0`) and a timeout (default
     4 s) enforced by the SDK and an abort signal;
   - the system prompt is the persona and rules only, the same bytes for every turn of every
     room, marked for prompt caching. The user message holds the stage brief, tell, game
     situation, his own last lines, the last 30 chat lines inside a `<chat>` block labelled as
     player data, and the line he answers. `<` and `>` in player text are replaced, so chat
     cannot close the block;
   - every line, generated or fallback, is checked: at most 140 code points after sanitizing
     (longer is rejected, not cut), no banned phrase (whole-word, case and accent insensitive),
     not a near-repeat of his own lines (character-trigram Jaccard ≥ 0.6), and, on a turn with a
     beat, carrying it (the prompt states the beat in `<this_line_must>`);
   - a timeout, an API error, a refusal, any stop but `end_turn` or a failed check gives the
     turn's fallback line; a fallback that fails the checks, or none left, means silence;
   - cost guard: at most `HOLLOWMAN_MAX_CALLS_PER_ROOM` model calls per room (default 40), then
     fallback lines. The standard arc's caps also bound him to 34 lines a session.
4. **Configuration (environment only).** `ANTHROPIC_API_KEY` (never in the repo or the client,
   never logged), `HOLLOWMAN_MODEL` (default `claude-haiku-5-5`: the one value to change the
   model), `HOLLOWMAN_EFFORT`, `HOLLOWMAN_TIMEOUT_MS`, `HOLLOWMAN_MAX_CALLS_PER_ROOM`,
   `HOLLOWMAN_ARC`, and `HOLLOWMAN_VOICE`: `auto` (the model with a key, fallback lines without),
   `model`, `fallback`, or `mock`, a scripted stand-in for the API that goes through the real
   adapter, used by the end-to-end server. With no key the game works and he speaks fallback
   lines only.
5. **Protocol: additive only.** `LobbySettings.hollowmanListens` (default `true`) and an optional
   `style` on `CHAT_MESSAGE` from a closed set of effects the client draws
   (`CHAT_NAME_EFFECTS`: `FLICKER`, `REVEALED`; `CHAT_TEXT_EFFECTS`: `GLITCH`, `WHISPER`). Until a
   stage shows a tell, his events carry exactly a player's fields: a 9-character id shaped like
   a session id and a generated username. He is not in the lobby's player list, which a sharp
   player can notice (by design).
6. **Client.** Renders his lines like anyone's; a `style` only adds data attributes the chat CSS
   draws (a slow, low-contrast name flicker under 3 Hz and no flashes, none with reduced motion;
   fraying text; his own name; a whisper). The lobby has the host toggle "The Hollowman listens"
   with a one-line notice that chat is sent to an AI service while it is on. The toggle is fixed
   with the other settings when the game starts; lobby chat is never sent.
7. **The room** enables him at game start from the setting, feeds chat events to `observe`, calls
   `update` every tick it steps, and writes the turn's words off the tick (`void` promise); the
   words come back through `deliver` and are broadcast like a player's line. Camp tiers are not
   simulated yet, so the room passes tier 1 and only the night triggers apply in the standard arc
   until they are.

## Consequences

- Cost: with Haiku 5.5 at about 1–2k input tokens a call and at most 40 calls a room, a session
  costs about a cent or two. The persona prompt is shorter than the model's minimum cacheable
  prefix, so caching may not apply; it costs nothing to mark.
- Latency of 1–4 s reads as typing; a slow call never holds a tick.
- Tests mock the SDK client; CI makes no network calls. `pnpm --filter @fch/server
hollowman:sample` runs a scripted session through the adapter: with `--mock` (the default, free)
  or, only with owner approval because it costs money, `--live`, which also grades each transcript
  with a second call.
- The banned phrase list is a starter list. The model's own safety training, the prompt's rules
  and the list together keep him in the fiction; a maintained word list can replace the starter
  one without code changes.
- Late joiners do not get chat history (as before, ADR 0043), so they meet him in whatever stage
  he is in.
