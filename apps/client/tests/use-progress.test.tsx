import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { UseProgress } from '../src/ui/touch/UseProgress';

const channel = {
  target: { kind: 'DOWNED_PLAYER', id: 3 },
  label: 'Reviving Sparring teen',
  startedAt: 1000,
  durationMs: 3000,
} as const;

describe("a channel's progress round Use (#296 round 12 blind review)", () => {
  it('fills over the channel, started where it already is', () => {
    const html = renderToStaticMarkup(<UseProgress channel={channel} now={1800} />);
    expect(html).toContain('data-testid="use-progress"');
    expect(html).toContain('animation-duration:3000ms');
    expect(html).toContain('animation-delay:-800ms');
    // Never past its end, never before its start.
    expect(renderToStaticMarkup(<UseProgress channel={channel} now={9000} />)).toContain(
      'animation-delay:-3000ms',
    );
    expect(renderToStaticMarkup(<UseProgress channel={channel} now={500} />)).toContain(
      'animation-delay:-0ms',
    );
  });

  it('is one amber ring round the button, standing in for the press ring', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../src/ui/touch/TouchControls.module.css', import.meta.url)),
      'utf8',
    );
    const arc = css.slice(css.indexOf('.useProgressArc {')).split('}')[0]!;
    expect(arc).toMatch(/stroke: var\(--color-flame\)/);
    expect(arc).toMatch(/animation: use-fill linear forwards/);
    expect(css).toMatch(/@keyframes use-fill \{\s*to \{\s*stroke-dashoffset: 0;/);
    expect(css).toMatch(/\.button\[data-channel='true'\]::after \{\s*opacity: 0;/);
  });
});
