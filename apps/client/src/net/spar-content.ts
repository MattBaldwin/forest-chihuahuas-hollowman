/**
 * Content for the sparring ground only (#333): a slow, flat swing at head height, to see it pass
 * over a player who crouches. It is no part of the game's content (`@fch/content`), so nothing that
 * lists, spawns or validates the shipped roster can find it.
 */
import { type ContentRegistry, loadGameContent, MovesetType } from '@fch/content';

export const SPAR_FLAT = 'moveset.spar-flat';

const flat = MovesetType.define({
  id: SPAR_FLAT,
  damageType: 'PHYSICAL',
  hitRadius: 0.2,
  light: {
    // Long enough to see it coming and be down in time.
    windupMs: 600,
    activeMs: 100,
    recoveryMs: 500,
    damageMultiplier: 1,
    staminaCost: 10,
    arcDegrees: 90,
    sweep: 'RIGHT_TO_LEFT',
    motion: 'forehand',
    flat: true,
  },
  heavy: {
    windupMs: 600,
    activeMs: 100,
    recoveryMs: 500,
    damageMultiplier: 1,
    staminaCost: 10,
    arcDegrees: 90,
  },
});

let content: ContentRegistry | null = null;

/** The game's content with that swing in it. */
export function sparContent(): ContentRegistry {
  content ??= loadGameContent().register([flat]).assertValid();
  return content;
}
