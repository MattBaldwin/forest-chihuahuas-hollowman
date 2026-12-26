import MarkSourceType from '../../types/mark-source';

/**
 * At dusk, an enemy that chased or struck you today and still lives (#51). Only one that went
 * for you: one that merely saw you adds nothing, so sneaking past stays the clean way.
 */
export default MarkSourceType.define({
  id: 'mark-source.left-alive',
  kind: 'LEFT_ALIVE',
  amount: 3,
});
