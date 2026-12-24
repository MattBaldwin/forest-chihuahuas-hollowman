import type { VoiceClient } from './hollow-voice';

/**
 * A stand-in for the Claude API (`HOLLOWMAN_VOICE=mock`), for end-to-end tests: it answers like
 * the model would, through the real adapter (prompt, structured output, checks), but makes no
 * network call. Its lines quote the player line he answers, so a test can see he reacts to chat.
 */
export function mockVoiceClient(): VoiceClient {
  let n = 0;
  const parse = (params: { messages: readonly { content: unknown }[] }) => {
    n++;
    const prompt = String(params.messages.at(-1)?.content ?? '');
    const stage = /<stage name="([A-Z_]+)">/.exec(prompt)?.[1] ?? 'LURKER';
    const reply = /<reply_to>[^:<]*: ([^<\n]*)<\/reply_to>/.exec(prompt)?.[1];
    const said = reply ? `"${reply.slice(0, 40)}"` : 'the quiet';
    const templates = MOCK_LINES[stage] ?? MOCK_LINES.LURKER!;
    const text = `${templates[n % templates.length]!} ${said} (${n})`;
    return Promise.resolve({
      stop_reason: 'end_turn',
      parsed_output: { text },
      content: [{ type: 'text', text: JSON.stringify({ text }) }],
    });
  };
  return { messages: { parse } } as unknown as VoiceClient;
}

const MOCK_LINES: Record<string, string[]> = {
  LURKER: ['lol ok, about', 'wait what do you mean by', 'same tbh. re', 'haha yeah,'],
  UNCANNY: ['you said', 'i heard you before you typed', 'funny you mention', 'warm in there?'],
  SLIPPING: ['you woke me with', 'it was quiet before', 'the roots heard', 'my forest heard'],
  REVEALED: ['i am getting out. i heard', 'coming to find you.', 'the treeline heard', 'soon.'],
};
