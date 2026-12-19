import { describe, expect, it } from 'vitest';
import { listedPaths, unlistedFiles } from '../src/check-assets';

const md = `
| Asset | Source |
| --- | --- |
| \`assets/core/models/lantern.glb\` | x |
| \`/assets/core/audio/a.ogg\` | x |
Not in a table: \`assets/core/models/ghost.glb\`
`;

describe('check-assets', () => {
  it('reads backticked paths from table rows only', () => {
    expect(listedPaths(md)).toEqual(
      new Set(['assets/core/models/lantern.glb', 'assets/core/audio/a.ogg']),
    );
  });

  it('reports unlisted files', () => {
    expect(
      unlistedFiles(['assets/core/models/lantern.glb', 'assets/core/models/ghost.glb'], md),
    ).toEqual(['assets/core/models/ghost.glb']);
  });
});
