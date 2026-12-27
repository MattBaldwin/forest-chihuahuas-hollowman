import MarkSourceType from '../../types/mark-source';

/** Disturbing a nest (#51). Nests do not exist yet: nothing raises this until they do. */
export default MarkSourceType.define({ id: 'mark-source.nest', kind: 'NEST', amount: 4 });
