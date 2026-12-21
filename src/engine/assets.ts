/** Bump whenever static assets in public/assets/ are replaced under existing filenames. */
export const ASSET_VERSION = '20261217-1';

/**
 * Resolves a root-relative path against Astro's BASE_URL so deployments under
 * a GitHub Pages subpath (e.g. /traffic-cam-simulator/) load assets cleanly.
 */
export function withBase(url: string, baseUrl: string = import.meta.env.BASE_URL ?? '/'): string {
  if (!url || !url.startsWith('/') || url.startsWith('//')) return url;
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  if (normalizedBase !== '/' && url.startsWith(normalizedBase)) return url;
  return `${normalizedBase}${url.slice(1)}`;
}

export function versionedAssetUrl(url: string): string {
  if (!url) return url;
  const resolved = withBase(url);
  if (resolved.includes('?v=')) return resolved;
  return `${resolved}?v=${ASSET_VERSION}`;
}
