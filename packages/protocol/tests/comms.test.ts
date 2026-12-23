import { describe, expect, it } from 'vitest';
import { CHAT_NAME_EFFECTS, CHAT_TEXT_EFFECTS } from '../src/comms';
import { DEFAULT_LOBBY_SETTINGS, sanitizeLobbySettingsPatch } from '../src/lobby';
import {
  MAX_CHAT_LENGTH,
  MAX_COMBINING_MARKS,
  sanitizeChatText,
  sanitizePlainText,
  type SimEvent,
} from '../src';

describe('sanitizeChatText', () => {
  it('keeps ordinary text, trimmed and with whitespace collapsed', () => {
    expect(sanitizeChatText('  stay   in the\tlight\n ')).toBe('stay in the light');
  });

  it('returns an empty string for non-strings and blank text', () => {
    expect(sanitizeChatText(undefined)).toBe('');
    expect(sanitizeChatText(42)).toBe('');
    expect(sanitizeChatText({ toString: () => 'x' })).toBe('');
    expect(sanitizeChatText(' \u200b\u202e ')).toBe('');
  });

  it('keeps markup as literal text (clients render a text node, never HTML)', () => {
    expect(sanitizeChatText('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>');
  });

  it('strips control characters', () => {
    expect(sanitizeChatText('a\u0000b\u0007c\u001bd\u007fe\u009bg')).toBe('abcdeg');
    expect(sanitizeChatText('line\u0085break')).toBe('line break');
  });

  it('strips bidi overrides, isolates and marks', () => {
    const spoof =
      'gnp.\u202Eexe\u202C file \u2066x\u2069 \u200Fy\u200E \u061Cz \u202Aa\u202Bb\u202Dc';
    expect(sanitizeChatText(spoof)).toBe('gnp.exe file x y z abc');
  });

  it('strips invisible characters but keeps emoji joiners', () => {
    expect(sanitizeChatText('hi\u200bdden\u2060\ufeff\u00ad\u3164')).toBe('hidden');
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    expect(sanitizeChatText(`look ${family}`)).toBe(`look ${family}`);
  });

  it('drops lone surrogates but keeps paired ones', () => {
    expect(sanitizeChatText('a\ud800b\udc00c')).toBe('abc');
    expect(sanitizeChatText('\u{1F525} fire')).toBe('\u{1F525} fire');
  });

  it('caps runs of combining marks', () => {
    const zalgo = 'e' + '\u0301'.repeat(40);
    const out = sanitizeChatText(zalgo);
    expect(Array.from(out)).toHaveLength(1 + MAX_COMBINING_MARKS);
    expect(sanitizeChatText('cafe\u0301')).toBe('café'); // NFC folds a single mark
  });

  it('cuts to the length limit by code points, never splitting a pair', () => {
    const long = '\u{1F43E}'.repeat(MAX_CHAT_LENGTH + 10);
    const out = sanitizeChatText(long);
    expect(Array.from(out)).toHaveLength(MAX_CHAT_LENGTH);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(out)).toBe(false);
    expect(sanitizePlainText('abc def', 4)).toBe('abc');
  });
});

describe('comms events', () => {
  it('are part of the sim event union', () => {
    const e: SimEvent = { type: 'PING_REMOVED', tick: 1, pingId: 3, reason: 'REPLACED' };
    expect(e.type).toBe('PING_REMOVED');
  });
});

describe('chat styles and the Hollowman setting (#230)', () => {
  it('keeps "The Hollowman listens" from a settings patch, on by default', () => {
    expect(DEFAULT_LOBBY_SETTINGS.hollowmanListens).toBe(true);
    expect(sanitizeLobbySettingsPatch({ hollowmanListens: false })).toEqual({
      hollowmanListens: false,
    });
    expect(sanitizeLobbySettingsPatch({ hollowmanListens: 'no' })).toEqual({});
  });

  it('has a closed set of chat effects', () => {
    expect(CHAT_NAME_EFFECTS).toContain('NONE');
    expect(CHAT_TEXT_EFFECTS).toContain('NONE');
  });
});
