import MarkRulesType from '../../types/mark-rules';

/**
 * How Mark carries over, pays and comes to camp at night (#51). The schema's defaults, and a pack
 * of Rattlers now and then between the wave's attacks where a game asks for packs (#486). Agent's
 * choice for the balance pass.
 */
export default MarkRulesType.define({
  id: 'mark-rules.default',
  waves: {
    packs: {
      // The first nights' packs are three; from night four, three to five (#486).
      kinds: [
        {
          enemy: 'enemy.rattler',
          weight: 1,
          size: { min: 3, max: 5 },
          early: { throughNight: 3, size: { min: 3, max: 3 } },
        },
      ],
      fromNight: 2,
      firstAfterSeconds: 60,
      gapSeconds: [90, 150],
      staySeconds: 75,
    },
  },
});
