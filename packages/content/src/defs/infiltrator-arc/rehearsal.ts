import InfiltratorArcType from '../../types/infiltrator-arc';
import standard from './standard';

/**
 * The standard arc's stages and lines on a minutes-long clock, for end-to-end tests, demos and
 * the manual sample script (#230). He wakes only when a player reacts to him ("who are you?"),
 * so a server running this arc stays quiet for anyone who does not. Then each stage lasts two of
 * his lines, he answers every line, and he speaks unprompted after two seconds. The server runs
 * it only when told to (`HOLLOWMAN_ARC`).
 */
export default InfiltratorArcType.define({
  id: 'infiltrator-arc.rehearsal',
  persona: standard.persona,
  stages: standard.stages.map((stage, index) => ({
    ...stage,
    maxLines: index === 0 ? 0 : 2,
    minGapSeconds: 1,
    replyChance: index === 0 ? 0 : 1,
    unpromptedSeconds: 2,
    enter: index === 0 ? {} : index === 1 ? { minReactions: 1 } : { minLinesInPrevious: 2 },
  })),
});
