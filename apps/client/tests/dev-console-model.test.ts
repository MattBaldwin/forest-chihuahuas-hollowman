import type { Intent, IntentResultMessage, SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { CONSOLE_MAX_LINES, DevConsoleModel } from '../src/dev/dev-console-model';

/** #30: the console sends what is typed and prints only what the authority answers. */
function setup() {
  const model = new DevConsoleModel();
  const sent: Intent[] = [];
  let next = 10;
  const send = (intent: Intent) => {
    sent.push(intent);
    return next++;
  };
  const texts = () => model.lines.map((l) => `${l.kind} ${l.text}`);
  return { model, sent, send, texts };
}

const output = (text: string, ok = true): SimEvent =>
  ({ type: 'DEV_OUTPUT', tick: 1, command: 'x', ok, text, audience: 'local' }) as SimEvent;
const refused = (requestId: number, reason: string): IntentResultMessage => ({
  type: 'INTENT_RESULT',
  requestId,
  ok: false,
  reason,
});

describe('DevConsoleModel (#30)', () => {
  it('sends a typed line as a DEV_COMMAND and prints the answer line by line', () => {
    const { model, sent, send, texts } = setup();
    expect(model.submit('  Phase set NIGHT ', send)).toBe(true);
    expect(sent).toEqual([{ type: 'DEV_COMMAND', name: 'phase', args: ['set', 'NIGHT'] }]);
    model.receive([output('phase NIGHT'), output('a\nb')]);
    expect(texts()).toEqual([
      'INPUT > Phase set NIGHT',
      'OUTPUT phase NIGHT',
      'OUTPUT a',
      'OUTPUT b',
    ]);
  });

  it('sends nothing for a line that is not a command, or with no game', () => {
    const { model, sent, send, texts } = setup();
    expect(model.submit('   ', send)).toBe(false);
    expect(model.submit('9 lives', send)).toBe(false);
    expect(model.submit('seed', () => null)).toBe(false);
    expect(sent).toEqual([]);
    expect(texts()).toEqual([
      'INPUT > 9 lives',
      'ERROR not a command (try help)',
      'INPUT > seed',
      'ERROR not in a game',
    ]);
  });

  it('explains a refusal of its own requests only, and only where no answer says why', () => {
    const { model, send, texts } = setup();
    model.submit('seed', send); // request 10
    model.result(refused(10, 'DEV_MODE_OFF'));
    model.result(refused(99, 'DEV_MODE_OFF')); // someone else's request
    model.submit('fly', send); // request 11: its DEV_OUTPUT says why
    model.result(refused(11, 'UNKNOWN_COMMAND'));
    expect(texts()).toEqual([
      'INPUT > seed',
      'ERROR this game was not started in dev mode',
      'INPUT > fly',
    ]);
  });

  it('prints a failed answer as an error', () => {
    const { model, texts } = setup();
    model.receive([output('usage: tp <x> <z>', false)]);
    expect(texts()).toEqual(['ERROR usage: tp <x> <z>']);
  });

  it('walks back and forth through what was typed', () => {
    const { model, send } = setup();
    for (const l of ['seed', 'tp 1 2', 'help']) model.submit(l, send);
    expect(model.browse(-1)).toBe('help');
    expect(model.browse(-1)).toBe('tp 1 2');
    expect(model.browse(-1)).toBe('seed');
    expect(model.browse(-1)).toBe('seed');
    expect(model.browse(1)).toBe('tp 1 2');
    expect(model.browse(1)).toBe('help');
    expect(model.browse(1)).toBe('');
  });

  it('keeps a bounded number of lines', () => {
    const { model } = setup();
    model.receive(Array.from({ length: CONSOLE_MAX_LINES + 20 }, (_, i) => output(String(i))));
    expect(model.lines).toHaveLength(CONSOLE_MAX_LINES);
    expect(model.lines.at(-1)?.text).toBe(String(CONSOLE_MAX_LINES + 19));
  });
});

describe('the console switch (#30)', () => {
  it('is on in development and test builds, or with VITE_DEV_CONSOLE=on, and off otherwise', async () => {
    const { devConsoleOn } = await import('../src/dev/dev-flag');
    expect(devConsoleOn(true, undefined)).toBe(true);
    expect(devConsoleOn(false, 'on')).toBe(true);
    expect(devConsoleOn(false, undefined)).toBe(false);
    expect(devConsoleOn(false, 'true')).toBe(false);
    expect(devConsoleOn(false, 'off')).toBe(false);
  });
});
