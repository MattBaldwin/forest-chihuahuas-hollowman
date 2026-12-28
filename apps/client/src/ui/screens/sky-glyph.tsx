import type { Phase } from '@fch/protocol';

/*
 * The day/night panel's mark (#296 round 8): a solid, cut sun or moon beside the phase and its
 * time, so the panel reads at a glance. Day: a sun. Dusk and dawn: a sun on the horizon, setting
 * (rays down to the line) or rising (rays up). Night: a crescent moon. 24 × 24, `currentColor`.
 */
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

const SUN = (
  <>
    <circle cx="12" cy="12" r="5" fill="currentColor" />
    {RAYS.map((a) => (
      <path
        key={a}
        d="M11.1 2.2h1.8l-.4 3.4h-1Z"
        fill="currentColor"
        transform={`rotate(${a} 12 12)`}
      />
    ))}
  </>
);

/** A half sun on the horizon line, with three rays above it. */
const HORIZON = (
  <>
    <path d="M6 16.5a6 6 0 0 1 12 0Z" fill="currentColor" />
    {[-60, 0, 60].map((a) => (
      <path
        key={a}
        d="M11.15 5.2h1.7l-.4 3.3h-.9Z"
        fill="currentColor"
        transform={`rotate(${a} 12 16.5)`}
      />
    ))}
    <path d="M2.5 18.6h19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </>
);

const MOON = (
  <path d="M15.8 3.4A8.8 8.8 0 1 0 20.6 17a7.2 7.2 0 0 1-4.8-13.6Z" fill="currentColor" />
);

export function SkyGlyph({ phase, className }: { phase: Phase; className?: string }) {
  const body = phase === 'NIGHT' ? MOON : phase === 'DAY' ? SUN : HORIZON;
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      className={className}
      data-testid="phase-glyph"
      data-sky={phase === 'NIGHT' ? 'moon' : 'sun'}
      aria-hidden="true"
      focusable="false"
    >
      {body}
    </svg>
  );
}
