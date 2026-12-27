import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import * as textures from '../src/scenes/look-trial/textures';

// Drawn while the page loads, so they are made to be quick (#326). Quicker must not mean different:
// these are the sums of the pictures from before.
it.each([
  ['barkDetail', 'ab6a7001edb4915b7e6fafb94b6f77dd4859f6dd6a741dadb4d9531cf2f4cf79'],
  ['plateDetail', '1ebfd9b0f5d59103f3b7f9911875c20b03220981909ed47335350a7df34e0b72'],
  ['birchDetail', '450dca55cb662be772a983281cd2be0a70c3837290b5e95ee277b0d0a911d0e4'],
  ['rockDetail', 'b6e35adb49000cbebafcefbb165effeb618cede5f849de8bb6ea6ddd74e64105'],
] as const)('%s is the same picture, to the byte', (name, sum) => {
  const { data } = textures[name]().image as { data: Uint8Array };
  expect(createHash('sha256').update(data).digest('hex')).toBe(sum);
});
