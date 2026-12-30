import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

/**
 * Find the lexicographically latest .jpg/.png artifact in `artifactDir` matching `prefix`.
 * @param {string} artifactDir
 * @param {string} prefix
 * @param {RegExp | null} [excludeSuffixRe]
 */
export function findLatestArtifact(artifactDir, prefix, excludeSuffixRe = null) {
  if (!fs.existsSync(artifactDir)) return null;
  const files = fs
    .readdirSync(artifactDir)
    .filter(
      (f) =>
        f.startsWith(prefix) &&
        (f.endsWith('.jpg') || f.endsWith('.png')) &&
        !(excludeSuffixRe && excludeSuffixRe.test(f))
    )
    .sort();
  if (files.length === 0) return null;
  return path.join(artifactDir, files[files.length - 1]);
}

/**
 * Remove magenta chroma-key background via border flood-fill, clean enclosed holes,
 * despill glass reflections, soften 1px boundary fringe, trim, resize, and save as WebP.
 * Pass `outPath = null` to measure `cropWidth` without writing to disk.
 * @param {string} srcPath
 * @param {string | null} outPath
 * @param {number} targetWidth
 */
export async function chromaKeyAndTrim(srcPath, outPath, targetWidth) {
  const { data, info } = await sharp(srcPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const out = Buffer.from(data);
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let qHead = 0;
  let qTail = 0;

  const isMagenta = (idx) => {
    const o = idx * channels;
    const r = out[o];
    const g = out[o + 1];
    const b = out[o + 2];
    return Math.min(r - g, b - g) > 32 && r > 110 && b > 110;
  };

  // Seed borders so interior reds/pinks (like taillights) are never keyed out
  for (let x = 0; x < width; x++) {
    const top = x;
    const bot = (height - 1) * width + x;
    if (isMagenta(top)) { visited[top] = 1; queue[qTail++] = top; }
    if (isMagenta(bot)) { visited[bot] = 1; queue[qTail++] = bot; }
  }
  for (let y = 0; y < height; y++) {
    const left = y * width;
    const right = y * width + (width - 1);
    if (!visited[left] && isMagenta(left)) { visited[left] = 1; queue[qTail++] = left; }
    if (!visited[right] && isMagenta(right)) { visited[right] = 1; queue[qTail++] = right; }
  }

  while (qHead < qTail) {
    const idx = queue[qHead++];
    const x = idx % width;
    const y = (idx - x) / width;
    out[idx * channels + 3] = 0;

    if (x > 0 && !visited[idx - 1] && isMagenta(idx - 1)) { visited[idx - 1] = 1; queue[qTail++] = idx - 1; }
    if (x < width - 1 && !visited[idx + 1] && isMagenta(idx + 1)) { visited[idx + 1] = 1; queue[qTail++] = idx + 1; }
    if (y > 0 && !visited[idx - width] && isMagenta(idx - width)) { visited[idx - width] = 1; queue[qTail++] = idx - width; }
    if (y < height - 1 && !visited[idx + width] && isMagenta(idx + width)) { visited[idx + width] = 1; queue[qTail++] = idx + width; }
  }

  // Remove enclosed pure-magenta holes and neutralise magenta sky reflection in glass
  for (let idx = 0; idx < width * height; idx++) {
    if (visited[idx]) continue;
    const o = idx * channels;
    const r = out[o];
    const g = out[o + 1];
    const b = out[o + 2];
    const mScore = Math.min(r - g, b - g);
    if (mScore > 75 && r > 170 && b > 170 && g < 90) {
      out[o + 3] = 0;
      visited[idx] = 1;
    } else if (mScore > 12) {
      const avg = Math.round((r + g + b) / 3);
      out[o] = Math.round(avg * 0.92);
      out[o + 1] = Math.round(avg * 0.96);
      out[o + 2] = Math.min(255, Math.round(avg * 1.04));
    }
  }

  // Soften 1px fringe around transparent pixels and despill magenta tint
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = y * width + x;
      if (visited[idx]) continue;
      if (visited[idx - 1] || visited[idx + 1] || visited[idx - width] || visited[idx + width]) {
        const o = idx * channels;
        const r = out[o];
        const g = out[o + 1];
        const b = out[o + 2];
        const mScore = Math.min(r - g, b - g);
        if (mScore > 10) {
          out[o] = Math.min(r, g + 10);
          out[o + 2] = Math.min(b, g + 10);
          out[o + 3] = Math.max(0, Math.min(255, Math.round(255 - mScore * 4)));
        }
      }
    }
  }

  const trimmed = await sharp(out, { raw: { width, height, channels } })
    .trim()
    .toBuffer({ resolveWithObject: true });

  if (!outPath) {
    return { width: trimmed.info.width, height: trimmed.info.height, cropWidth: trimmed.info.width };
  }

  const infoOut = await sharp(trimmed.data, {
    raw: { width: trimmed.info.width, height: trimmed.info.height, channels: trimmed.info.channels },
  })
    .resize({ width: targetWidth })
    .webp({ quality: 90, alphaQuality: 95 })
    .toFile(outPath);

  return { ...infoOut, cropWidth: trimmed.info.width };
}

function buildPaddedQuadTester(quad, padX = 0.015, padY = 0.015) {
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const expanded = [
    [clamp(quad.tl[0] - padX), clamp(quad.tl[1] - padY)],
    [clamp(quad.tr[0] + padX), clamp(quad.tr[1] - padY)],
    [clamp(quad.br[0] + padX), clamp(quad.br[1] + padY)],
    [clamp(quad.bl[0] - padX), clamp(quad.bl[1] + padY)],
  ];
  const minX = Math.min(...expanded.map((p) => p[0]));
  const maxX = Math.max(...expanded.map((p) => p[0]));
  const minY = Math.min(...expanded.map((p) => p[1]));
  const maxY = Math.max(...expanded.map((p) => p[1]));
  return (px, py) => {
    if (px < minX || px > maxX || py < minY || py > maxY) return false;
    let inside = false;
    for (let i = 0, j = expanded.length - 1; i < expanded.length; j = i++) {
      const [xi, yi] = expanded[i];
      const [xj, yj] = expanded[j];
      const intersects = (yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
      if (intersects) inside = !inside;
    }
    return inside;
  };
}

/**
 * Extract a blurred red taillight glow overlay from a rear vehicle sprite.
 * Skips writing an empty file and returns `{ hasBrakes: false, pixelCount }` when
 * fewer than 10 qualifying red pixels are found.
 * @param {string} spritePath
 * @param {string} brakePath
 * @param {boolean} [isBus]
 * @param {number} [yawDeg]
 * @param {{ tl: [number, number]; tr: [number, number]; br: [number, number]; bl: [number, number] } | null} [plateQuad]
 */
export async function extractBrakeOverlay(spritePath, brakePath, isBus = false, yawDeg = 0, plateQuad = null) {
  const { data, info } = await sharp(spritePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const glow = Buffer.alloc(width * height * 4, 0);
  let pixelCount = 0;
  let opaqueCount = 0;

  const hasPlateQuad = Boolean(plateQuad && plateQuad.tl && plateQuad.tr && plateQuad.bl && plateQuad.br);
  const inPaddedQuad = hasPlateQuad ? buildPaddedQuadTester(plateQuad, 0.015, 0.015) : null;
  const exclMinX = !hasPlateQuad && yawDeg === 0 ? 0.32 : null;
  const exclMaxX = !hasPlateQuad && yawDeg === 0 ? 0.68 : null;

  for (let y = 0; y < height; y++) {
    const yn = y / height;
    for (let x = 0; x < width; x++) {
      const xn = x / width;
      const o = (y * width + x) * channels;
      if (data[o + 3] < 180) continue;
      opaqueCount++;
      // On the red London bus, only sample the lower bumper taillight strip (yn > 0.80)
      if (isBus && (yn < 0.8 || yn > 0.94)) continue;
      // Exclude red pixels inside a supplied plateQuad for all vehicles (including buses)
      if (inPaddedQuad && inPaddedQuad(xn, yn)) continue;
      // For non-buses without a plateQuad, apply the vertical band and 0.32..0.68 fallback at 0°
      const inFallbackBand = !hasPlateQuad && exclMinX !== null && exclMaxX !== null && xn > exclMinX && xn < exclMaxX;
      if (!isBus && (yn < 0.28 || yn > 0.72 || inFallbackBand)) continue;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      if (r > 125 && r > g * 1.85 && r > b * 1.85) {
        glow[o] = 255;
        glow[o + 1] = 38;
        glow[o + 2] = 38;
        glow[o + 3] = 235;
        pixelCount++;
      }
    }
  }

  // Guard against red-painted vehicles (e.g. Royal Mail van) turning into a full-body glow
  if (pixelCount < 10 || (!isBus && opaqueCount > 0 && pixelCount / opaqueCount > 0.1)) {
    return { hasBrakes: false, pixelCount };
  }

  await sharp(glow, { raw: { width, height, channels: 4 } })
    .blur(4.5)
    .webp({ quality: 88, alphaQuality: 95 })
    .toFile(brakePath);

  return { hasBrakes: true, pixelCount };
}

/**
 * Extract a connected-component body-paint mask excluding glass cab and small highlights.
 */
export async function extractPaintMask(spritePath, maskPath) {
  const { data, info } = await sharp(spritePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const cand = new Uint8Array(width * height);

  for (let i = 0; i < width * height; i++) {
    const o = i * channels;
    if (data[o + 3] < 200) continue;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    if (sat < 22 && lum >= 128 && lum <= 242) cand[i] = 1;
  }

  const visited = new Uint8Array(width * height);
  const maskOut = Buffer.alloc(width * height * 4, 0);

  for (let i = 0; i < width * height; i++) {
    if (!cand[i] || visited[i]) continue;
    const comp = [];
    const q = [i];
    visited[i] = 1;
    let sumY = 0;
    let maxY = 0;

    while (q.length > 0) {
      const cur = q.pop();
      comp.push(cur);
      const cx = cur % width;
      const cy = (cur - cx) / width;
      sumY += cy;
      if (cy > maxY) maxY = cy;
      if (cx > 0 && cand[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; q.push(cur - 1); }
      if (cx < width - 1 && cand[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; q.push(cur + 1); }
      if (cy > 0 && cand[cur - width] && !visited[cur - width]) { visited[cur - width] = 1; q.push(cur - width); }
      if (cy < height - 1 && cand[cur + width] && !visited[cur + width]) { visited[cur + width] = 1; q.push(cur + width); }
    }

    const avgYn = sumY / comp.length / height;
    const maxYn = maxY / height;
    if (comp.length >= 2200 && !(avgYn < 0.36 && maxYn < 0.5)) {
      for (const idx of comp) {
        const o = idx * 4;
        maskOut[o] = 255;
        maskOut[o + 1] = 255;
        maskOut[o + 2] = 255;
        maskOut[o + 3] = 255;
      }
    }
  }

  await sharp(maskOut, { raw: { width, height, channels: 4 } }).png().toFile(maskPath);
}

/**
 * Detect the largest plate region (yellow for rear, bright neutral white for front).
 *
 * @param {string} spritePath
 * @param {boolean} isRear
 * @param {{
 *   mode?: 'bbox' | 'corners',
 *   yMinRatio?: number,
 *   yMaxRatio?: number,
 *   maxSat?: number,
 *   minPixels?: number,
 *   maxAreaRatio?: number,
 * }} [options]
 */
export async function detectPlateQuad(spritePath, isRear, options = {}) {
  const mode = options.mode ?? 'bbox';
  const yMinRatio =
    options.yMinRatio ?? (mode === 'corners' ? 0.45 : isRear ? 0.45 : 0.62);
  const yMaxRatio = options.yMaxRatio ?? (mode === 'corners' ? 0.96 : 0.94);
  const maxSat = options.maxSat ?? (mode === 'corners' ? 18 : 16);
  const minPixels = options.minPixels ?? (mode === 'corners' ? 100 : 400);
  const maxAreaRatio = options.maxAreaRatio ?? (mode === 'corners' ? 1 : 0.08);

  const { data, info } = await sharp(spritePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const mask = new Uint8Array(width * height);

  const yMin = Math.floor(height * yMinRatio);
  const yMax = Math.floor(height * yMaxRatio);
  const xMin = Math.floor(width * 0.25);
  const xMax = Math.floor(width * 0.75);

  for (let y = yMin; y < yMax; y++) {
    for (let x = xMin; x < xMax; x++) {
      const idx = y * width + x;
      const o = idx * channels;
      if (data[o + 3] < 200) continue;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      if (isRear) {
        if (r > 165 && g > 130 && b < 95 && r - b > 80) mask[idx] = 1;
      } else {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (minC > 195 && maxC - minC < maxSat) mask[idx] = 1;
      }
    }
  }

  const visited = new Uint8Array(width * height);
  let best = [];
  for (let y = yMin; y < yMax; y++) {
    for (let x = xMin; x < xMax; x++) {
      const start = y * width + x;
      if (!mask[start] || visited[start]) continue;
      const comp = [];
      const q = [start];
      visited[start] = 1;
      while (q.length > 0) {
        const cur = q.pop();
        comp.push(cur);
        const cx = cur % width;
        const cy = (cur - cx) / width;
        if (cx > 0 && mask[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; q.push(cur - 1); }
        if (cx < width - 1 && mask[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; q.push(cur + 1); }
        if (cy > 0 && mask[cur - width] && !visited[cur - width]) { visited[cur - width] = 1; q.push(cur - width); }
        if (cy < height - 1 && mask[cur + width] && !visited[cur + width]) { visited[cur + width] = 1; q.push(cur + width); }
      }
      if (comp.length > best.length && comp.length < width * height * maxAreaRatio) {
        best = comp;
      }
    }
  }

  if (mode === 'corners') {
    if (best.length < minPixels) return null;
    let minSum = Infinity;
    let maxSum = -Infinity;
    let minDiff = Infinity;
    let maxDiff = -Infinity;
    let tl = [0, 0];
    let br = [0, 0];
    let bl = [0, 0];
    let tr = [0, 0];

    for (const idx of best) {
      const x = idx % width;
      const y = (idx - x) / width;
      const sum = x + y;
      const diff = x - y;
      if (sum < minSum) { minSum = sum; tl = [x, y]; }
      if (sum > maxSum) { maxSum = sum; br = [x, y]; }
      if (diff > maxDiff) { maxDiff = diff; tr = [x, y]; }
      if (diff < minDiff) { minDiff = diff; bl = [x, y]; }
    }

    const norm = ([px, py]) => [
      Number((px / width).toFixed(4)),
      Number((py / height).toFixed(4)),
    ];

    return {
      pixelCount: best.length,
      quad: {
        tl: norm(tl),
        tr: norm(tr),
        br: norm(br),
        bl: norm(bl),
      },
    };
  }

  if (best.length < minPixels) {
    return isRear
      ? { tl: [0.34, 0.54], tr: [0.66, 0.54], br: [0.66, 0.62], bl: [0.34, 0.62] }
      : { tl: [0.34, 0.72], tr: [0.66, 0.72], br: [0.66, 0.8], bl: [0.34, 0.8] };
  }

  let minX = width;
  let maxX = 0;
  let minY = height;
  let maxY = 0;
  for (const idx of best) {
    const x = idx % width;
    const y = (idx - x) / width;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const nx0 = Number((minX / width).toFixed(3));
  const nx1 = Number((maxX / width).toFixed(3));
  const ny0 = Number((minY / height).toFixed(3));
  const ny1 = Number((maxY / height).toFixed(3));
  return { tl: [nx0, ny0], tr: [nx1, ny0], br: [nx1, ny1], bl: [nx0, ny1] };
}
