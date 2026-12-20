import { describe, expect, it } from 'vitest';
import { resolveAssetUrl } from '../src/assets/asset-url';

describe('resolveAssetUrl (#163)', () => {
  it('keeps root URLs at the root when the base is /', () => {
    expect(resolveAssetUrl('/assets/core/models/lantern.glb', '/')).toBe(
      '/assets/core/models/lantern.glb',
    );
  });

  it('puts root URLs under a sub-path base', () => {
    expect(resolveAssetUrl('/assets/audio/music/dread-drone.ogg', '/repo/')).toBe(
      '/repo/assets/audio/music/dread-drone.ogg',
    );
  });

  it('leaves relative, protocol-relative and absolute URLs alone', () => {
    expect(resolveAssetUrl('assets/x.glb', '/repo/')).toBe('assets/x.glb');
    expect(resolveAssetUrl('//cdn.example/x.glb', '/repo/')).toBe('//cdn.example/x.glb');
    expect(resolveAssetUrl('https://cdn.example/x.glb', '/repo/')).toBe(
      'https://cdn.example/x.glb',
    );
  });
});
