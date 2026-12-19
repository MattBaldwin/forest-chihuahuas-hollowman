/**
 * Graphics quality presets (bible Non-Negotiable #9: Low, Medium, High, Ultra).
 * Values are starting points; the atmosphere and lighting issues tune them.
 */
export const QUALITY_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export interface QualityPreset {
  readonly level: QualityLevel;
  /** Upper bound on renderer pixel ratio (device pixel ratio is clamped to this). */
  readonly maxPixelRatio: number;
  /** Internal render scale applied on top of the pixel ratio (1 = native). */
  readonly renderScale: number;
  readonly antialias: boolean;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  /** Far clip plane in metres. */
  readonly drawDistance: number;
}

export const QUALITY_PRESETS: Readonly<Record<QualityLevel, QualityPreset>> = {
  LOW: {
    level: 'LOW',
    maxPixelRatio: 1,
    renderScale: 0.75,
    antialias: false,
    shadows: false,
    shadowMapSize: 512,
    drawDistance: 120,
  },
  MEDIUM: {
    level: 'MEDIUM',
    maxPixelRatio: 1,
    renderScale: 1,
    antialias: false,
    shadows: true,
    shadowMapSize: 1024,
    drawDistance: 180,
  },
  HIGH: {
    level: 'HIGH',
    maxPixelRatio: 1.5,
    renderScale: 1,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    drawDistance: 260,
  },
  ULTRA: {
    level: 'ULTRA',
    maxPixelRatio: 2,
    renderScale: 1,
    antialias: true,
    shadows: true,
    shadowMapSize: 4096,
    drawDistance: 350,
  },
};

export const DEFAULT_QUALITY: QualityLevel = 'MEDIUM';

/** Read `?quality=low|medium|high|ultra` (case-insensitive). Unknown values fall back to the default. */
export function qualityFromSearch(
  search: string,
  fallback: QualityLevel = DEFAULT_QUALITY,
): QualityLevel {
  const raw = new URLSearchParams(search).get('quality')?.toUpperCase();
  return (QUALITY_LEVELS as readonly string[]).includes(raw ?? '')
    ? (raw as QualityLevel)
    : fallback;
}

/** The pixel ratio to render at for a device pixel ratio under a preset. */
export function effectivePixelRatio(devicePixelRatio: number, preset: QualityPreset): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, preset.maxPixelRatio) * preset.renderScale;
}
