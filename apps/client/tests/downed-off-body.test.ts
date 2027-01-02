import { describe, expect, it } from 'vitest';
import { FIT_GAP } from '../src/ui/screens/downed/fit-between';
import { LINE_HEIGHT, SIDE_MIN_WIDTH, offBody, spotFree } from '../src/ui/screens/downed/off-body';

/**
 * #397 follow-up (the supervisor's fall films): the down and wake cards never cover the local
 * player's own body, lying or getting up. Boxes as the probe measured them on an iPhone 13.
 */
const box = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});
const UP = box(12, 59, 378, 798); // 390×844 less the safe areas and the margin
const SIDE = box(59, 12, 785, 357); // 844×390

describe('offBody: the down and wake cards keep off the player’s body', () => {
  it('stays in its own place while the body is clear of it', () => {
    const card = box(24, 589, 366, 700);
    const spot = offBody(card, box(144, 295, 262, 437), [], UP, true);
    expect(spot).toEqual({ ...card, line: false });
  });

  it('upright, goes lower, over the controls’ area, when the body reaches its place', () => {
    const card = box(24, 589, 366, 700);
    const body = box(120, 420, 270, 640);
    const spot = offBody(card, body, [], UP, true);
    expect(spot.line).toBe(false);
    expect(spot.bottom).toBe(UP.bottom);
    expect(spotFree(spot, body, [])).toBe(true);
  });

  it('upright, over the body when the bottom is taken by it', () => {
    const card = box(24, 589, 366, 700);
    const body = box(100, 420, 290, 740);
    const spot = offBody(card, body, [], UP, true);
    expect(spot.line).toBe(false);
    expect(spot.bottom).toBe(body.top - FIT_GAP);
  });

  it('upright, one line at the bottom when only a line fits under the body', () => {
    const card = box(24, 589, 366, 700);
    const body = box(100, 120, 290, 720);
    const spot = offBody(card, body, [], UP, true);
    expect(spot.line).toBe(true);
    expect(spot.bottom - spot.top).toBe(LINE_HEIGHT);
    expect(spot.bottom).toBe(UP.bottom);
  });

  it('upright, the bare strip over the body when it fills the rest', () => {
    const card = box(24, 589, 366, 700);
    const body = box(100, 112, 290, 790);
    const spot = offBody(card, body, [], UP, true);
    expect(spot.line).toBe(true);
    expect(spot.bare).toBe(true);
    expect(spot.bottom).toBeLessThanOrEqual(body.top - FIT_GAP);
    expect(spotFree(spot, body, [])).toBe(true);
  });

  it('upright on a short screen (664 px), the body low: under the top bar, not on its cards', () => {
    // The e2e's iPhone 13 (its viewport under the browser's bars), the body laid over the card.
    const frame = box(12, 12, 378, 652);
    const card = box(24, 589, 366, 700);
    const body = box(135, 468, 255, 630);
    const top = [box(24, 24, 212, 66), box(222, 24, 366, 86), box(222, 94, 366, 138)];
    const spot = offBody(card, body, top, frame, true);
    expect(spotFree(spot, body, top)).toBe(true);
    expect(spot.line).toBe(false);
    expect(spot.top).toBe(138 + FIT_GAP);
  });

  it('upright, the woke card at the top with the body under it: just under the body, off the stick', () => {
    const frame = box(12, 12, 378, 652);
    const card = box(24, 148, 366, 252);
    const body = box(135, 8, 255, 200);
    const others = [box(24, 24, 212, 66), box(28, 528, 142, 642)];
    const spot = offBody(card, body, others, frame, true);
    expect(spotFree(spot, body, others)).toBe(true);
    expect(spot.top).toBe(body.bottom + FIT_GAP);
  });

  it('upright at waking, the body over the card and the controls round it: a line under the body', () => {
    // The e2e's iPhone 13 upright, just woken, the body laid over the card (its boxes).
    const frame = box(12, 12, 378, 652);
    const card = box(24, 148, 366, 252);
    const body = box(135, 8, 255, 200);
    const others = [
      box(28, 528, 142, 642), // stick
      box(289, 541, 367, 619), // Use
      box(303, 405, 353, 455), // Jump
      box(12, 473, 66, 527), // Crouch
      box(304, 284, 352, 332), // Light
      box(222, 24, 366, 86), // clock
      box(222, 94, 366, 138), // pack and menu
    ];
    const spot = offBody(card, body, others, frame, true);
    expect(spotFree(spot, body, others)).toBe(true);
    expect(spot.line).toBe(true);
    expect(spot.top).toBe(body.bottom + FIT_GAP);
  });

  it('when nothing is free of everything, the body still comes first', () => {
    const frame = box(12, 12, 378, 652);
    const card = box(24, 148, 366, 252);
    const body = box(12, 100, 378, 300);
    // A wall of controls everywhere but the body's own band.
    const others = [box(12, 12, 378, 96), box(12, 304, 378, 652)];
    const spot = offBody(card, body, others, frame, true);
    expect(spotFree(spot, body, [])).toBe(true);
  });

  it('sideways, at the side of the getting-up body (the woke card, measured)', () => {
    const card = box(212, 287, 632, 374);
    const body = box(331, 193, 403, 352);
    const spot = offBody(card, body, [], SIDE, false);
    expect(spot.line).toBe(false);
    expect(spotFree(spot, body, [])).toBe(true);
    expect(spot.right - spot.left).toBeGreaterThanOrEqual(SIDE_MIN_WIDTH);
    // Right of the body: the wider room (382 px against 264).
    expect(spot.left).toBeGreaterThanOrEqual(body.right + FIT_GAP);
  });

  it('sideways, never on the stick or Light beside it', () => {
    const card = box(212, 287, 632, 374);
    const body = box(331, 193, 403, 352);
    const stick = box(40, 250, 180, 370);
    const light = box(680, 250, 800, 370);
    const spot = offBody(card, body, [stick, light], SIDE, false);
    expect(spotFree(spot, body, [stick, light])).toBe(true);
  });

  it('sideways at waking, with the controls and top cards measured there: beside the body', () => {
    // iPhone 13 sideways, just woken at camp: the probe's boxes (#397 follow-up).
    const card = box(212, 287, 632, 374);
    const body = box(332, 193, 403, 352);
    const others = [
      box(50, 226, 172, 348), // stick
      box(739, 285, 817, 363), // Use
      box(778, 218, 830, 270), // Jump
      box(12, 190, 66, 244), // Crouch
      box(653, 224, 705, 276), // Light
      box(24, 24, 212, 66), // health card
      box(676, 24, 820, 86), // clock
      box(676, 94, 820, 138), // pack and menu
    ];
    const spot = offBody(card, body, others, SIDE, false);
    expect(spot.line).toBe(false);
    expect(spotFree(spot, body, others)).toBe(true);
    expect(spot.right).toBeLessThanOrEqual(body.left - FIT_GAP);
  });

  it('sideways on a short screen (750×342), the body over the card: a line clear of all', () => {
    // The e2e's iPhone 13 sideways, just woken, the body laid over the card (its boxes).
    const frame = box(12, 12, 738, 330);
    const card = box(122, 108, 397, 195);
    const body = box(200, -32, 320, 152);
    const others = [
      box(50, 178, 172, 300), // stick
      box(645, 237, 723, 315), // Use
      box(684, 170, 736, 222), // Jump
      box(12, 142, 66, 196), // Crouch
      box(559, 176, 611, 228), // Light
      box(582, 24, 726, 86), // clock
      box(582, 94, 726, 138), // pack and menu
    ];
    const spot = offBody(card, body, others, frame, false);
    expect(spotFree(spot, body, others)).toBe(true);
  });

  it('keeps the place it stands in while that stays free (no hopping as the body settles)', () => {
    const card = box(212, 287, 632, 374);
    const held = { ...box(419, 287, 785, 374), line: false };
    const spot = offBody(card, box(300, 190, 380, 350), [], SIDE, false, held, true);
    expect(spot).toBe(held);
  });

  it('once seen, stays put while controls come and go; moves only when the body comes under it', () => {
    const card = box(24, 537, 366, 648);
    const held = { ...card, line: false };
    const button = [box(289, 541, 367, 619)];
    expect(offBody(card, box(155, 232, 247, 344), button, UP, true, held, true)).toBe(held);
    const moved = offBody(card, box(155, 500, 247, 640), button, UP, true, held, true);
    expect(moved).not.toBe(held);
    expect(spotFree(moved, box(155, 500, 247, 640), [])).toBe(true);
  });

  it('unseen, a spot it held while the buttons faded gives way to its own place (up-2)', () => {
    // The supervisor's up-2: held as a strip at the bottom while the buttons still faded out;
    // by the time it is seen the whole lower half is free, so the FULL card in its own place.
    const frame = box(12, 12, 378, 652);
    const card = box(24, 537, 366, 648);
    const body = box(155, 232, 247, 344);
    const top = [box(24, 24, 212, 66), box(222, 24, 366, 86), box(222, 94, 366, 138)];
    const strip = { ...box(65, 586, 325, 652), line: true };
    const spot = offBody(card, body, top, frame, true, strip, false);
    expect(spot).toEqual({ ...card, line: false });
  });

  it('with no body drawn, its own place', () => {
    const card = box(24, 589, 366, 700);
    expect(offBody(card, null, [], UP, true)).toEqual({ ...card, line: false });
  });
});
