/*
 * Carved form controls (#296 round 7: "menu buttons, selected segment, toggles and slider knobs
 * get the carved edge"): the switch's track and knob and the slider's knob as carved shapes, in
 * the panels' cut (`carved-edge.ts`). A knob is a pseudo-element, which holds no SVG and would
 * lose its focus ring to a mask, so each is drawn as a background image; the images are made once
 * and handed down as CSS custom properties (`CARVED_CONTROL_VARS`).
 */
import { carvedDisc, carvedRoundRect, DISC_CHISEL, PANEL_CHISEL } from './carved-edge';

/** The token colours the images use (a data URL can't read CSS variables; pinned to tokens.css). */
export const CONTROL_COLOURS = {
  night: '#090c10',
  lineStrong: '#3a434b',
  inkSoft: '#9aa6ae',
  ember: '#ff7a2f',
  emberDeep: '#7a2f10',
  flame: '#ffc45c',
} as const;

const c = CONTROL_COLOURS;

function url(w: number, h: number, body: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** A knob: a carved disc in `fill`, inside a carved `ring` band `band` px wide. */
function knob(d: number, fill: string, ring: string, band: number, seed: number): string {
  const inner = d - band * 2;
  return url(
    d,
    d,
    `<path fill='${ring}' d='${carvedDisc(d, { seed, chisel: DISC_CHISEL })}'/>` +
      `<path fill='${fill}' transform='translate(${band} ${band})' d='${carvedDisc(inner, { seed: seed + 1, chisel: DISC_CHISEL * 0.6 })}'/>`,
  );
}

/** The switch's track, 48 by 28: carved, its edge `stroke`, filled `fill` (or the ember ramp). */
function track(on: boolean): string {
  const w = 48;
  const h = 28;
  const path = carvedRoundRect(w - 1, h - 1, (h - 1) / 2, { seed: 41, chisel: PANEL_CHISEL });
  const fill = on ? 'url(#g)' : c.night;
  const defs = on
    ? `<defs><linearGradient id='g'><stop offset='0' stop-color='${c.emberDeep}'/><stop offset='1' stop-color='${c.ember}'/></linearGradient></defs>`
    : '';
  return url(
    w,
    h,
    `${defs}<path transform='translate(.5 .5)' fill='${fill}' stroke='${on ? c.ember : c.lineStrong}' d='${path}'/>`,
  );
}

/** The custom properties the settings' controls read (set on the panel). */
export const CARVED_CONTROL_VARS: Readonly<Record<string, string>> = {
  '--carve-thumb': knob(22, c.flame, c.night, 3, 51),
  '--carve-switch': track(false),
  '--carve-switch-on': track(true),
  '--carve-knob': url(
    20,
    20,
    `<path fill='${c.inkSoft}' d='${carvedDisc(20, { seed: 61, chisel: DISC_CHISEL })}'/>`,
  ),
  '--carve-knob-on': url(
    20,
    20,
    `<path fill='${c.flame}' d='${carvedDisc(20, { seed: 62, chisel: DISC_CHISEL })}'/>`,
  ),
};
