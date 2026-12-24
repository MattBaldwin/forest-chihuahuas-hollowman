import { DEFAULT_APPEARANCE, type Appearance } from '@fch/protocol';

/**
 * How a fighter that is not a player is drawn until creatures have their own models (#44, #46):
 * a hollowed camper. A player body in drained, grey-green skin and filthy, faded clothes, so the
 * sparring ground (`?spar=1`) and combat presentation (#40) have something to hit. Placeholder
 * art: it carries no rules, and its gore comes from its gore profile, never from this look.
 */
export const HOLLOWED_STAND_IN: Readonly<Appearance> = {
  ...DEFAULT_APPEARANCE,
  skinTone: '#8f9784',
  hair: { style: 'SHORT', color: '#2a2622' },
  colors: { primary: '#3c3a33', secondary: '#2a2d2b', accent: '#5a5446' },
};
