/**
 * Graphics quality presets (bible Non-Negotiable #9: Low, Medium, High, Ultra), tuned in #27.
 * The per-preset table and the reasoning behind it are in docs/quality-presets.md; keep the two
 * in step. Fog, the LUT grade, film grain and vignette are on at every level: they are the look
 * (art direction: "always on at a low level") and cost one cheap full-screen pass between them.
 */
export const QUALITY_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export interface QualityPreset {
  readonly level: QualityLevel;
  /** Upper bound on renderer pixel ratio (device pixel ratio is clamped to this). */
  readonly maxPixelRatio: number;
  /** Internal render scale applied on top of the pixel ratio (1 = native). */
  readonly renderScale: number;
  /**
   * The canvas's own MSAA. Off on every preset: every scene renders into a target of its own
   * (the game's post stack, or `AntialiasedPath` for the others) anti-aliased by `msaaSamples` /
   * `smaa`, so a multisampled default framebuffer would only cost memory (a 4× buffer at the full
   * device pixel ratio) without smoothing anything.
   */
  readonly antialias: false;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  /** Far clip plane in metres. */
  readonly drawDistance: number;
  /** How far the carpet of ferns, grass and herbs grows from the camera, in metres. */
  readonly undergrowthDistance: number;
  /** Half-width of the moonlight's shadow box around the player, in metres. */
  readonly moonShadowExtent: number;
  /** Bloom on flames, embers and eyes. */
  readonly bloom: boolean;
  /** Chromatic aberration bursts on scares (the pass is skipped entirely when off). */
  readonly chromaticAberration: boolean;
  /** MSAA samples on the scene render target (the post stack bypasses canvas antialiasing). */
  readonly msaaSamples: number;
  /** SMAA on the final image (the antialiasing Low keeps when it drops MSAA). */
  readonly smaa: boolean;
  /**
   * Lowest render scale dynamic resolution may drop to when frames miss the 60 fps budget
   * (1 = never drops). Rendering is native otherwise (docs/design/visual-quality-bar.md).
   */
  readonly minRenderScale: number;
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
    undergrowthDistance: 22,
    moonShadowExtent: 25,
    bloom: false,
    chromaticAberration: false,
    msaaSamples: 0,
    smaa: true,
    minRenderScale: 1,
  },
  MEDIUM: {
    level: 'MEDIUM',
    maxPixelRatio: 2,
    renderScale: 1,
    antialias: false,
    shadows: true,
    shadowMapSize: 1024,
    drawDistance: 180,
    undergrowthDistance: 38,
    moonShadowExtent: 30,
    bloom: true,
    chromaticAberration: true,
    msaaSamples: 4,
    smaa: false,
    minRenderScale: 0.6,
  },
  HIGH: {
    level: 'HIGH',
    maxPixelRatio: 2,
    renderScale: 1,
    antialias: false,
    shadows: true,
    shadowMapSize: 2048,
    drawDistance: 260,
    undergrowthDistance: 48,
    moonShadowExtent: 40,
    bloom: true,
    chromaticAberration: true,
    msaaSamples: 4,
    smaa: false,
    minRenderScale: 0.75,
  },
  ULTRA: {
    level: 'ULTRA',
    maxPixelRatio: 2,
    renderScale: 1,
    antialias: false,
    shadows: true,
    shadowMapSize: 4096,
    drawDistance: 350,
    undergrowthDistance: 60,
    moonShadowExtent: 50,
    bloom: true,
    chromaticAberration: true,
    msaaSamples: 8,
    smaa: false,
    minRenderScale: 0.85,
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

export interface StartupQualityInput {
  /** `?quality=` from the URL, or null when absent. Always wins. */
  readonly requested: QualityLevel | null;
  /** The preset the player saved in settings, or null when they never picked one. */
  readonly saved: QualityLevel | null;
  /**
   * A page opened to measure (`?bench`, `?stats=1`): it keeps the preset it would get without
   * the renderer check, so measurements stay comparable between machines (#178).
   */
  readonly measuring: boolean;
  /** WebGL runs on a software rasterizer (`isSoftwareRenderer`). */
  readonly software: boolean;
}

export interface StartupQuality {
  readonly level: QualityLevel;
  /** True when Low was picked because the renderer is software (the menu then says so). */
  readonly softwareDefault: boolean;
}

/**
 * The preset the game starts on (#178). In order: an explicit `?quality=`, the player's saved
 * choice, Low on a software rasterizer (Medium runs at a few frames per second there), else the
 * default. Measuring pages skip the software check.
 */
export function startupQuality(input: StartupQualityInput): StartupQuality {
  if (input.requested) return { level: input.requested, softwareDefault: false };
  if (input.saved) return { level: input.saved, softwareDefault: false };
  if (input.software && !input.measuring) return { level: 'LOW', softwareDefault: true };
  return { level: DEFAULT_QUALITY, softwareDefault: false };
}

/** The pixel ratio to render at for a device pixel ratio under a preset. */
export function effectivePixelRatio(devicePixelRatio: number, preset: QualityPreset): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, preset.maxPixelRatio) * preset.renderScale;
}
