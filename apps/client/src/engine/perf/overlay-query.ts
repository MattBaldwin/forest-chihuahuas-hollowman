/**
 * The perf overlay's one question to the GPU (#412): how many samples its edge smoothing can take,
 * a query that makes the page wait for the GPU's answer. The value never changes, so it is asked
 * once (`cached`). `?gpuquery=each` asks it each time, as before, and the speed test switches it
 * at run time to measure what that cost.
 */
import { pageSearch } from '../../page-search';

export const overlayQuery = {
  cached: new URLSearchParams(pageSearch()).get('gpuquery') !== 'each',
};
