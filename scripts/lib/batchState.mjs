import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Validate a yaw widthScale ratio against the catalog contract (0, 4].
 * Returns null if invalid so callers skip the optional yaw view cleanly.
 * @param {number} num
 * @param {number} denom
 * @param {string} label
 * @returns {number | null}
 */
export function computeValidWidthScale(num, denom, label) {
  const scale = Number((num / Math.max(1, denom)).toFixed(3));
  if (!Number.isFinite(scale) || scale <= 0 || scale > 4) {
    console.warn(`[batch] Skipping ${label}: computed widthScale ${scale} is outside (0, 4]`);
    return null;
  }
  return scale;
}

/**
 * Return true when `outPath` is missing or older than `rawPath`.
 * @param {string} rawPath
 * @param {string} outPath
 * @returns {boolean}
 */
export function isStaleOrMissing(rawPath, outPath) {
  if (!fs.existsSync(rawPath)) return false;
  if (!fs.existsSync(outPath)) return true;
  return fs.statSync(rawPath).mtimeMs > fs.statSync(outPath).mtimeMs;
}

/**
 * Return true when an output (or any derived output) should be rebuilt from `rawPath`.
 * @param {string | null} rawPath
 * @param {string} outPath
 * @param {string[]} [derivedPaths]
 * @param {boolean} [force]
 * @returns {boolean}
 */
export function shouldRebuild(rawPath, outPath, derivedPaths = [], force = false) {
  if (!rawPath || !fs.existsSync(rawPath)) return false;
  if (force || isStaleOrMissing(rawPath, outPath)) return true;
  return derivedPaths.some(
    (p) =>
      isStaleOrMissing(rawPath, p) ||
      (fs.existsSync(outPath) && fs.existsSync(p) && fs.statSync(outPath).mtimeMs > fs.statSync(p).mtimeMs)
  );
}

/**
 * Read build-time batch state (sha256, cropWidth, brakeChecked) from disk.
 * @param {string} statePath
 * @returns {Record<string, Record<string, unknown>>}
 */
export function loadBatchState(statePath) {
  if (!fs.existsSync(statePath)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Atomically persist build-time batch state outside `public/`.
 * @param {string} statePath
 * @param {Record<string, Record<string, unknown>>} state
 */
export function saveBatchState(statePath, state) {
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const tmpPath = `${statePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, statePath);
  } finally {
    if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
  }
}

/**
 * Strip internal build-pipeline fields from a sprite angle object before publishing to fleet.json.
 * @param {Record<string, unknown>} angle
 */
export function stripAngleBuildFields(angle) {
  const { sha256: _s, cropWidth: _c, brakeChecked: _b, ...clean } = angle;
  return clean;
}
