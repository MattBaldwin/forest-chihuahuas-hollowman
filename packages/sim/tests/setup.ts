import { beforeAll } from 'vitest';
import { initSim } from '../src/sim';

beforeAll(async () => {
  await initSim();
});
