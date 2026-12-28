import { afterEach, describe, expect, it } from 'vitest';
import { domWrites, drawTouch, type TouchState } from '../src/ui/touch/dom-writes';

/** A stand-in element that counts every write to its data attributes and its transform. */
function element(log: string[], name: string) {
  const data: Record<string, string | undefined> = {};
  const dataset = new Proxy(data, {
    set(target, key, value) {
      log.push(`${name}.data-${String(key)}`);
      target[key as string] = value as string;
      return true;
    },
  });
  let transform = '';
  const style = {
    get transform() {
      return transform;
    },
    set transform(v: string) {
      log.push(`${name}.transform`);
      transform = v;
    },
  };
  return { dataset, style };
}

const idle: TouchState = {
  base: { x: 80, y: 300 },
  knob: { x: 80, y: 300 },
  active: false,
  sprint: false,
  pressed: new Set(),
  crouchDown: false,
  lightOn: true,
};

function controls(log: string[]) {
  return {
    base: element(log, 'base'),
    knob: element(log, 'knob'),
    buttons: new Map(
      ['attack', 'interact', 'jump', 'crouch', 'flashlight', 'block'].map((id) => [
        id,
        element(log, id),
      ]),
    ),
  };
}

describe('the touch controls standing still (#412)', () => {
  afterEach(() => {
    domWrites.always = false;
  });

  it('write nothing to the page through a second of idle play, after the first frame', () => {
    const log: string[] = [];
    const els = controls(log);
    drawTouch(els, idle);
    const first = log.length;
    expect(first).toBeGreaterThan(0);
    // About 20 redraws a second, as measured on the playable build, nothing changing.
    for (let i = 0; i < 20; i++) drawTouch(els, { ...idle, pressed: new Set() });
    expect(log.slice(first)).toEqual([]);
  });

  it('writes exactly what changes when something does', () => {
    const log: string[] = [];
    const els = controls(log);
    drawTouch(els, idle);
    log.length = 0;
    drawTouch(els, { ...idle, pressed: new Set(['jump']), knob: { x: 90, y: 300 } });
    expect(log.sort()).toEqual(['jump.data-pressed', 'knob.transform']);
    log.length = 0;
    drawTouch(els, idle);
    expect(log.sort()).toEqual(['jump.data-pressed', 'knob.transform']);
  });

  it('writes everything every time while the speed test asks for the old way', () => {
    const log: string[] = [];
    const els = controls(log);
    drawTouch(els, idle);
    const first = log.length;
    domWrites.always = true;
    drawTouch(els, idle);
    expect(log.length).toBe(2 * first);
  });
});
