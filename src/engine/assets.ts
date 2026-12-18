/** Bump whenever static assets in public/assets/ are replaced under existing filenames. */
export const ASSET_VERSION = '20261217-1';

export function versionedAssetUrl(url: string): string {
  if (!url || url.includes('?v=')) return url;
  return `${url}?v=${ASSET_VERSION}`;
}
