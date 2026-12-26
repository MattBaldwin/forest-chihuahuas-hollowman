/**
 * The bridge between drawn entities and combat presentation (#40): each fighter's gore rules and
 * colours, looked up from content by what the entity is, never by an id or an age in code.
 *
 * - A player follows the `gore-policy` of its appearance's age band (`gorePolicyFor`).
 * - Any other fighter follows its `gore-profile`: the fallback profile until creatures name
 *   their own (#44).
 *
 * Blood colours come from the fallback profile for players too: people bleed like flesh.
 */
import { type ContentRegistry, goreProfileFor, gorePolicyFor } from '@fch/content';
import type { EntityId, EntityState } from '@fch/protocol';
import type { PlayerView } from '../characters/player-view';
import type { FighterGore, PresentedFighter } from './combat-presenter';

export class GoreLookup {
  private readonly content: ContentRegistry;
  private readonly players = new Map<string, FighterGore>();
  private creature: FighterGore | null = null;

  constructor(content: ContentRegistry) {
    this.content = content;
  }

  /** The rules and colours for an entity (players by age band, others by profile). */
  forEntity(entity: EntityState | undefined): FighterGore {
    const flesh = this.creatureGore();
    const band = entity?.kind === 'PLAYER' ? entity.player?.appearance?.ageBand : undefined;
    if (band === undefined) return flesh;
    let gore = this.players.get(band);
    if (!gore) {
      gore = {
        rules: gorePolicyFor(this.content, band),
        bloodColor: flesh.bloodColor,
        woundColor: flesh.woundColor,
        sprayColor: flesh.sprayColor,
        entrySplash: flesh.entrySplash,
      };
      this.players.set(band, gore);
    }
    return gore;
  }

  private creatureGore(): FighterGore {
    if (!this.creature) {
      const profile = goreProfileFor(this.content);
      this.creature = {
        rules: profile,
        bloodColor: profile.bloodColor,
        woundColor: profile.woundColor,
        sprayColor: profile.sprayColor,
        entrySplash: profile.entrySplash,
      };
    }
    return this.creature;
  }
}

/** A drawn entity as combat presentation sees it (reads the view and mirror live). */
export class DrawnFighter implements PresentedFighter {
  readonly id: EntityId;
  private readonly view: PlayerView;
  private readonly entity: (id: EntityId) => EntityState | undefined;
  private readonly gores: GoreLookup;

  constructor(
    id: EntityId,
    view: PlayerView,
    entity: (id: EntityId) => EntityState | undefined,
    gores: GoreLookup,
  ) {
    this.id = id;
    this.view = view;
    this.entity = entity;
    this.gores = gores;
  }

  get root() {
    return this.view.root;
  }

  get character() {
    return this.view.character;
  }

  get rig() {
    return this.view.rig;
  }

  get gore(): FighterGore {
    return this.gores.forEntity(this.entity(this.id));
  }

  get healthMax(): number {
    return this.entity(this.id)?.combat?.healthMax ?? 100;
  }

  get defeated(): boolean {
    return this.entity(this.id)?.combat?.action === 'DEFEATED';
  }

  get revivable(): boolean {
    return this.entity(this.id)?.player?.downed !== undefined;
  }
}
