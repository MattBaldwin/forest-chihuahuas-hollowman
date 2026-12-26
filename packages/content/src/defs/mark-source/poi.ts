import MarkSourceType from '../../types/mark-source';

/**
 * Entering a point of interest that marks whoever enters (#51): once per POI per player per day,
 * by the POI's own `mark`. Most have none.
 */
export default MarkSourceType.define({ id: 'mark-source.poi', kind: 'POI' });
