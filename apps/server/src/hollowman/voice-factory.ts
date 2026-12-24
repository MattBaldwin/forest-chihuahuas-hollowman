import Anthropic from '@anthropic-ai/sdk';
import type { InfiltratorPersonaDef } from '@fch/content';
import type { HollowmanConfig } from '../config';
import { HollowVoice, type VoiceEvent } from './hollow-voice';
import { mockVoiceClient } from './mock-client';

/** Builds each room's voice for its persona (one per room: the call budget is per room). */
export type VoiceFactory = (persona: InfiltratorPersonaDef) => HollowVoice;

/**
 * The voice the server's config asks for (#230). One SDK client for the process (it pools
 * connections); `MODEL` only with a key, `FALLBACK` never builds a client, `MOCK` builds the
 * stand-in. The key goes to the SDK and nowhere else.
 */
export function voiceFactory(
  config: HollowmanConfig,
  onEvent?: (event: VoiceEvent) => void,
): VoiceFactory {
  const client =
    config.voice === 'MODEL' && config.apiKey
      ? new Anthropic({ apiKey: config.apiKey })
      : config.voice === 'MOCK'
        ? mockVoiceClient()
        : null;
  return (persona) =>
    new HollowVoice({
      client,
      persona,
      model: config.model,
      effort: config.effort,
      timeoutMs: config.timeoutMs,
      maxCalls: config.maxCallsPerRoom,
      ...(onEvent ? { onEvent } : {}),
    });
}
