/**
 * Status effects (#48): timed states the sim puts on an entity. Content refers to them by name, so
 * a system reads the status, never a content ID.
 *
 * - `REVEALED`: its disguise is dropped and it is pinned in place while the status lasts (Bark Skins;
 *   the Scout chihuahuas' `reveal` ability sets it, #67).
 */
export const STATUS_EFFECTS = ['REVEALED'] as const;
export type StatusEffect = (typeof STATUS_EFFECTS)[number];
