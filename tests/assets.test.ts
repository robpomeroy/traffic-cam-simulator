import { describe, expect, it } from 'vitest';
import { ASSET_VERSION, versionedAssetUrl, withBase } from '../src/engine/assets';

describe('asset URL resolution', () => {
  it('resolves root-relative URLs against root and subpath bases', () => {
    expect(withBase('/assets/scenes/abbey-road.webp', '/')).toBe(
      '/assets/scenes/abbey-road.webp'
    );
    expect(withBase('/assets/scenes/abbey-road.webp', '/traffic-cam-simulator')).toBe(
      '/traffic-cam-simulator/assets/scenes/abbey-road.webp'
    );
    expect(withBase('/assets/scenes/abbey-road.webp', '/traffic-cam-simulator/')).toBe(
      '/traffic-cam-simulator/assets/scenes/abbey-road.webp'
    );
    expect(
      withBase('/traffic-cam-simulator/assets/scenes/abbey-road.webp', '/traffic-cam-simulator/')
    ).toBe('/traffic-cam-simulator/assets/scenes/abbey-road.webp');
  });

  it('leaves relative and protocol-relative URLs untouched', () => {
    expect(withBase('icon.svg', '/traffic-cam-simulator/')).toBe('icon.svg');
    expect(withBase('//cdn.example.com/a.png', '/traffic-cam-simulator/')).toBe(
      '//cdn.example.com/a.png'
    );
    expect(withBase('', '/traffic-cam-simulator/')).toBe('');
  });

  it('appends ASSET_VERSION exactly once', () => {
    const first = versionedAssetUrl('/assets/vehicles/fleet.json');
    expect(first).toContain(`?v=${ASSET_VERSION}`);
    expect(versionedAssetUrl(first)).toBe(first);
  });
});
