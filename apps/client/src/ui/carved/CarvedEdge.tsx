import { useLayoutEffect, useRef, useState } from 'react';
import { carvedRoundRect, PANEL_CHISEL } from './carved-edge';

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
        <path
          transform={`translate(${2 + sw / 2} ${2 + sw / 2})`}
          d={carvedRoundRect(box.w - sw, box.h - sw, Math.max(0, box.r - sw / 2), {
            seed,
            chisel,
          })}
          style={{ strokeWidth: `var(--carve-width, ${box.bw || 1}px)` }}
        />
      )}
    </svg>
  );
}
