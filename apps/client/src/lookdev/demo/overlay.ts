/**
 * DOM overlays for the demo video (#132): the title and end cards, the chihuahua's speech
 * bubble, a caption line and a black fade layer. Typography follows the art direction page:
 * IM Fell English for lore, Barlow Condensed 700 uppercase for chihuahua speech.
 */
import { PALETTE } from '../../engine/palette';
import { OVERLAYS } from './timeline';

function el(tag: string, style: Partial<CSSStyleDeclaration>, text = ''): HTMLElement {
  const e = document.createElement(tag);
  Object.assign(e.style, style);
  e.textContent = text;
  return e;
}

const FULL: Partial<CSSStyleDeclaration> = {
  position: 'fixed',
  inset: '0',
  pointerEvents: 'none',
};

/** Overlays sized in vmin-free units so landscape and portrait renders both read. */
export class DemoOverlay {
  private readonly black = el('div', { ...FULL, background: '#000', zIndex: '10' });
  private readonly title = el('div', {
    ...FULL,
    zIndex: '11',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '2.2vmin',
    textAlign: 'center',
    padding: '0 6vmin',
  });
  private readonly end = el('div', {
    ...FULL,
    zIndex: '11',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '1.2vmin',
    textAlign: 'center',
    padding: '0 6vmin',
  });
  private readonly bubble = el('div', {
    position: 'fixed',
    zIndex: '5',
    transform: 'translate(-50%, -100%)',
    pointerEvents: 'none',
    font: '700 4.4vmin var(--font-chihuahua)',
    letterSpacing: '0.05em',
    textTransform: 'uppercase',
    color: PALETTE.flameCore,
    background: 'rgb(9 12 16 / 82%)',
    border: `0.3vmin solid ${PALETTE.ember}`,
    borderRadius: '1.2vmin',
    padding: '1vmin 2vmin 0.8vmin',
    whiteSpace: 'nowrap',
  });

  constructor(parent: HTMLElement = document.body) {
    this.title.append(
      el(
        'div',
        { font: '400 9vmin var(--font-lore)', color: '#e4e8ea', lineHeight: '1.05' },
        OVERLAYS.title.title,
      ),
      el(
        'div',
        {
          font: '600 2.8vmin var(--font-ui)',
          color: PALETTE.fog,
          letterSpacing: '0.35em',
          textTransform: 'uppercase',
        },
        OVERLAYS.title.subtitle,
      ),
    );
    for (const line of OVERLAYS.end.lines)
      this.end.append(el('div', { font: '400 6.4vmin var(--font-lore)', color: '#e4e8ea' }, line));
    this.end.append(
      el(
        'div',
        {
          font: '600 2.4vmin var(--font-ui)',
          color: PALETTE.fog,
          letterSpacing: '0.25em',
          textTransform: 'uppercase',
          marginTop: '4vmin',
        },
        OVERLAYS.end.note,
      ),
    );
    const tail = el('div', {
      position: 'absolute',
      left: '50%',
      bottom: '-1.5vmin',
      width: '0',
      height: '0',
      marginLeft: '-1.2vmin',
      borderLeft: '1.2vmin solid transparent',
      borderRight: '1.2vmin solid transparent',
      borderTop: `1.5vmin solid ${PALETTE.ember}`,
    });
    this.bubble.textContent = OVERLAYS.bubble.text;
    this.bubble.append(tail);
    parent.append(this.black, this.title, this.end, this.bubble);
  }

  set blackOpacity(v: number) {
    this.black.style.opacity = String(v);
  }

  set titleOpacity(v: number) {
    this.title.style.opacity = String(v);
  }

  set endOpacity(v: number) {
    this.end.style.opacity = String(v);
  }

  /** Show the bubble with its tail at `(x, y)` CSS pixels, or hide it with opacity 0. */
  setBubble(opacity: number, x: number, y: number): void {
    this.bubble.style.opacity = String(opacity);
    this.bubble.style.left = `${x}px`;
    this.bubble.style.top = `${y}px`;
  }
}
