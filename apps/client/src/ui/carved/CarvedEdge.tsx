import { useId, useLayoutEffect, useRef, useState } from 'react';
import { carvedRoundRectKept, PANEL_CHISEL } from './carved-edge';

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly r: number;
  readonly bw: number;
}

/**
 * Draws its parent's panel with a carved edge (#296 round 6). Put it first inside a panel that
 * has the `carved` class: the panel keeps its size, padding and radius, its own fill and border
 * go clear, and this draws them as one carved shape behind its content (fill `--carve-fill`,
 * edge `--carve-stroke`, both the HUD panel's by default). It follows the panel's size, and the
 * panel's own transforms (a rise, a scale) carry it along.
 *
 * `sibling`: drawn for the next element instead, for a panel that scrolls (an edge inside it would
 * scroll away and be clipped by its own overflow): placed over it, out of the flow (it must not
 * size the layout it measures), in the parent, which is the panel's offset parent.
 */
export function CarvedEdge({
  seed,
  chisel = PANEL_CHISEL,
  sibling = false,
}: {
  seed: number;
  chisel?: number;
  sibling?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  useLayoutEffect(() => {
    const host = sibling ? ref.current?.nextElementSibling : ref.current?.parentElement;
    if (!(host instanceof HTMLElement)) return;
    const measure = () => {
      const cs = getComputedStyle(host);
      const bw = parseFloat(cs.borderTopWidth) || 0;
      const w = host.offsetWidth;
      const h = host.offsetHeight;
      const r = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, h / 2, w / 2);
      const x = sibling ? host.offsetLeft : 0;
      const y = sibling ? host.offsetTop : 0;
      setBox((b) =>
        b && b.x === x && b.y === y && b.w === w && b.h === h && b.r === r && b.bw === bw
          ? b
          : { x, y, w, h, r, bw },
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    if (sibling && host.parentElement) ro.observe(host.parentElement);
    return () => ro.disconnect();
  }, [sibling]);
  // Drawn over the panel's border box, the edge's stroke centred half a stroke in.
  const sw = box ? Math.max(box.bw, 1) : 1;
  return (
    <svg
      ref={ref}
      className="carved-edge"
      aria-hidden="true"
      data-testid="carved-edge"
      width={box ? box.w + 4 : 0}
      height={box ? box.h + 4 : 0}
      data-sibling={sibling ? 'true' : undefined}
      style={
        box
          ? sibling
            ? { left: box.x - 2, top: box.y - 2 }
            : { left: -box.bw - 2, top: -box.bw - 2 }
          : undefined
      }
    >
      {box && box.w > 0 && (
        <CarvedPaths
          at={2 + sw / 2}
          d={carvedRoundRectKept(box.w - sw, box.h - sw, Math.max(0, box.r - sw / 2), {
            seed,
            chisel,
          })}
          bw={box.bw}
          w={box.w - sw}
          h={box.h - sw}
        />
      )}
    </svg>
  );
}

/**
 * The soft shadow under a carved shape, 2 px down: one copy of the same path, blurred by an SVG
 * filter of its own, so it follows the carved outline and fades with its panel. Not a CSS filter:
 * on the owner's iPhone (WebKit) a drop-shadow filter on the panel's SVG showed a square halo round
 * the rough edge and left a pale square where a card had faded (a CSS filter gets a layer of its
 * own there; an SVG filter on one path inside is painted with the rest of the SVG). Put it before
 * the shape's own path. Its colour is `.carved-shadow` (global.css).
 *
 * `box`: the path's size, for the blur's room in its own units; without it (a path anywhere on a
 * full-screen SVG, the prompt's tag) the room is a share of the path's own box.
 */
/** The blur's standard deviation, px (the CSS drop shadow it replaces blurred 5 px). */
export const SHADOW_BLUR = 2.5;

export function CarvedShadow({
  d,
  x = 0,
  y = 0,
  box,
  blur = SHADOW_BLUR,
}: {
  d: string;
  x?: number;
  y?: number;
  box?: { w: number; h: number };
  blur?: number;
}) {
  const id = `carved-shadow-${useId().replace(/:/g, '')}`;
  // The blur's reach: three standard deviations, and the 2 px drop.
  const room = 3 * blur + 3;
  return (
    <>
      <defs>
        {box ? (
          <filter
            id={id}
            filterUnits="userSpaceOnUse"
            x={-room}
            y={-room}
            width={box.w + 2 * room}
            height={box.h + 2 * room}
          >
            <feGaussianBlur stdDeviation={blur} />
          </filter>
        ) : (
          <filter id={id} x="-30%" y="-60%" width="160%" height="220%">
            <feGaussianBlur stdDeviation={blur} />
          </filter>
        )}
      </defs>
      <path
        className="carved-shadow"
        data-testid="carved-shadow"
        filter={`url(#${id})`}
        transform={`translate(${x} ${y + 2})`}
        d={d}
      />
    </>
  );
}

function CarvedPaths({
  at,
  d,
  bw,
  w,
  h,
}: {
  at: number;
  d: string;
  bw: number;
  w: number;
  h: number;
}) {
  return (
    <>
      <CarvedShadow d={d} x={at} y={at} box={{ w, h }} />
      <path
        transform={`translate(${at} ${at})`}
        d={d}
        style={{ strokeWidth: `var(--carve-width, ${bw || 1}px)` }}
      />
    </>
  );
}
