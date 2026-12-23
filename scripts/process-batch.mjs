import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 12);
}

const ARTIFACT_DIR = process.env.ASSET_INPUT_DIR
  ? path.resolve(process.env.ASSET_INPUT_DIR)
  : path.resolve('raw-assets');
const ROSTER_PATH = path.resolve('scripts/fleet-roster.json');
const VEHICLES_OUT = path.resolve('public/assets/vehicles');
const FLEET_JSON_PATH = path.join(VEHICLES_OUT, 'fleet.json');
const FORCE_REBUILD = process.argv.includes('--force');

function isStaleOrMissing(rawPath, outPath) {
  if (!fs.existsSync(outPath)) return true;
  return fs.statSync(rawPath).mtimeMs > fs.statSync(outPath).mtimeMs;
}

function shouldRebuild(rawPath, outPath, derivedPaths = []) {
  if (!rawPath) return false;
  if (FORCE_REBUILD || isStaleOrMissing(rawPath, outPath)) return true;
  return derivedPaths.some((p) => isStaleOrMissing(rawPath, p) || fs.statSync(outPath).mtimeMs > fs.statSync(p).mtimeMs);
}

fs.mkdirSync(VEHICLES_OUT, { recursive: true });

const DEFAULT_COLORS = ['#cbd5e1', '#1e293b', '#2563eb', '#dc2626', '#f8fafc', '#475569'];

function findLatestArtifact(prefix) {
  if (!fs.existsSync(ARTIFACT_DIR)) return null;
  const files = fs
    .readdirSync(ARTIFACT_DIR)
    .filter((f) => f.startsWith(prefix) && (f.endsWith('.jpg') || f.endsWith('.png')))
    .sort();
  if (files.length === 0) return null;
  return path.join(ARTIFACT_DIR, files[files.length - 1]);
}

async function chromaKeyAndTrim(srcPath, outPath, targetWidth) {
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

  return sharp(out, { raw: { width, height, channels } })
    .trim()
    .resize({ width: targetWidth })
    .webp({ quality: 90, alphaQuality: 95 })
    .toFile(outPath);
}

async function extractBrakeOverlay(spritePath, brakePath, isBus) {
  const { data, info } = await sharp(spritePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const glow = Buffer.alloc(width * height * 4, 0);

  for (let y = 0; y < height; y++) {
    const yn = y / height;
    for (let x = 0; x < width; x++) {
      const xn = x / width;
      const o = (y * width + x) * channels;
      if (data[o + 3] < 180) continue;
      if (isBus && (yn < 0.8 || yn > 0.94)) continue;
      if (!isBus && (yn < 0.28 || yn > 0.72 || (xn > 0.32 && xn < 0.68))) continue;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (r > 125 && r > g * 1.85 && r > b * 1.85) {
        glow[o] = 255; glow[o + 1] = 38; glow[o + 2] = 38; glow[o + 3] = 235;
      }
    }
  }

  await sharp(glow, { raw: { width, height, channels: 4 } })
    .blur(4.5)
    .webp({ quality: 88, alphaQuality: 95 })
    .toFile(brakePath);
}

async function extractPaintMask(spritePath, maskPath) {
  const { data, info } = await sharp(spritePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const cand = new Uint8Array(width * height);

  for (let i = 0; i < width * height; i++) {
    const o = i * channels;
    if (data[o + 3] < 200) continue;
    const r = data[o], g = data[o + 1], b = data[o + 2];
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
    let sumY = 0, maxY = 0;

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
        maskOut[o] = 255; maskOut[o + 1] = 255; maskOut[o + 2] = 255; maskOut[o + 3] = 255;
      }
    }
  }

  await sharp(maskOut, { raw: { width, height, channels: 4 } }).png().toFile(maskPath);
}

async function detectPlateQuad(spritePath, isRear) {
  const { data, info } = await sharp(spritePath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const mask = new Uint8Array(width * height);

  const yMin = Math.floor(height * (isRear ? 0.45 : 0.62));
  const yMax = Math.floor(height * 0.94);
  const xMin = Math.floor(width * 0.25);
  const xMax = Math.floor(width * 0.75);

  for (let y = yMin; y < yMax; y++) {
    for (let x = xMin; x < xMax; x++) {
      const idx = y * width + x;
      const o = idx * channels;
      if (data[o + 3] < 200) continue;
      const r = data[o], g = data[o + 1], b = data[o + 2];
      if (isRear) {
        if (r > 165 && g > 130 && b < 95 && r - b > 80) mask[idx] = 1;
      } else {
        if (Math.min(r, g, b) > 195 && Math.max(r, g, b) - Math.min(r, g, b) < 16) mask[idx] = 1;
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
      if (comp.length > best.length && comp.length < width * height * 0.08) best = comp;
    }
  }

  if (best.length < 400) {
    return isRear
      ? { tl: [0.34, 0.54], tr: [0.66, 0.54], br: [0.66, 0.62], bl: [0.34, 0.62] }
      : { tl: [0.34, 0.72], tr: [0.66, 0.72], br: [0.66, 0.80], bl: [0.34, 0.80] };
  }

  let minX = width, maxX = 0, minY = height, maxY = 0;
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

async function main() {
  const roster = JSON.parse(fs.readFileSync(ROSTER_PATH, 'utf8'));
  const existingFleet = fs.existsSync(FLEET_JSON_PATH)
    ? JSON.parse(fs.readFileSync(FLEET_JSON_PATH, 'utf8'))
    : [];
  const byId = new Map(existingFleet.map((v) => [v.id, v]));

  const fleetJsonMtime = fs.existsSync(FLEET_JSON_PATH)
    ? fs.statSync(FLEET_JSON_PATH).mtimeMs
    : 0;
  const updatedEntries = new Map();

  let processedCount = 0;
  for (const item of roster) {
    const existing = byId.get(item.id);
    // Never overwrite an approved non-batch entry (including unmarked legacy Blender entries)
    if (existing && existing.producer !== 'batch-2d') {
      continue;
    }

    const safeId = item.id.replace(/-/g, '_');
    const frontRaw = findLatestArtifact(`${safeId}_front`);
    const rearRaw = findLatestArtifact(`${safeId}_rear`);

    // Ignore orphan root sprites when no existing batch-2d entry and no complete raw pair exist
    const hasBothRaw = Boolean(frontRaw && rearRaw);
    if (!existing && !hasBothRaw) {
      continue;
    }

    const frontOut = path.join(VEHICLES_OUT, `${item.id}-front.webp`);
    const rearOut = path.join(VEHICLES_OUT, `${item.id}-rear.webp`);

    const frontMaskOut = path.join(VEHICLES_OUT, `${item.id}-front-mask.png`);
    const frontDerived = item.allowRecolor ? [frontMaskOut] : [];
    // On first publication (!existing), always rebuild from supplied raw inputs rather than trusting retained files
    const frontRebuilt = !existing || shouldRebuild(frontRaw, frontOut, frontDerived);
    if (frontRebuilt) {
      const targetW = item.category === 'bus' ? 760 : item.category === 'van' ? 680 : 640;
      const meta = await chromaKeyAndTrim(frontRaw, frontOut, targetW);
      if (item.allowRecolor) {
        await extractPaintMask(frontOut, frontMaskOut);
      }
      console.log(`[batch] Processed ${item.id}-front (${meta.width}x${meta.height})`);
    }

    const rearBrakesOut = path.join(VEHICLES_OUT, `${item.id}-rear-brakes.webp`);
    const rearMaskOut = path.join(VEHICLES_OUT, `${item.id}-rear-mask.png`);
    const rearDerived = item.allowRecolor ? [rearBrakesOut, rearMaskOut] : [rearBrakesOut];
    const rearRebuilt = !existing || shouldRebuild(rearRaw, rearOut, rearDerived);
    if (rearRebuilt) {
      const targetW = item.category === 'bus' ? 760 : item.category === 'van' ? 680 : 640;
      const meta = await chromaKeyAndTrim(rearRaw, rearOut, targetW);
      await extractBrakeOverlay(rearOut, rearBrakesOut, item.category === 'bus');
      if (item.allowRecolor) {
        await extractPaintMask(rearOut, rearMaskOut);
      }
      console.log(`[batch] Processed ${item.id}-rear (${meta.width}x${meta.height})`);
    }

    if (fs.existsSync(frontOut) && fs.existsSync(rearOut)) {
      const frontHash = hashFile(frontOut);
      const rearHash = hashFile(rearOut);
      const frontHashChanged = Boolean(existing?.front?.sha256 && existing.front.sha256 !== frontHash);
      const rearHashChanged = Boolean(existing?.rear?.sha256 && existing.rear.sha256 !== rearHash);
      const frontChanged =
        frontRebuilt || frontHashChanged || (FORCE_REBUILD && Boolean(frontRaw)) || !existing;
      const rearChanged =
        rearRebuilt || rearHashChanged || (FORCE_REBUILD && Boolean(rearRaw)) || !existing;

      // Also recover after an interrupted run that wrote sprites newer than fleet.json with no recorded hash
      const frontInterrupted =
        !existing?.front?.sha256 && fs.statSync(frontOut).mtimeMs > fleetJsonMtime && Boolean(frontRaw);
      const rearInterrupted =
        !existing?.rear?.sha256 && fs.statSync(rearOut).mtimeMs > fleetJsonMtime && Boolean(rearRaw);

      if (existing && !frontChanged && !rearChanged && !frontInterrupted && !rearInterrupted) {
        // Preserve existing calibrated fleet.json entry (including manually tuned plateQuad values)
        processedCount++;
        continue;
      }

      const fMeta = await sharp(frontOut).metadata();
      const rMeta = await sharp(rearOut).metadata();
      const fQuad =
        !(frontChanged || frontInterrupted) && existing?.front?.plateQuad
          ? existing.front.plateQuad
          : await detectPlateQuad(frontOut, false);
      const rQuad =
        !(rearChanged || rearInterrupted) && existing?.rear?.plateQuad
          ? existing.rear.plateQuad
          : await detectPlateQuad(rearOut, true);

      const entry = {
        id: item.id,
        producer: 'batch-2d',
        makeModel: item.makeModel,
        category: item.category,
        isElectric: item.isElectric,
        isClassic: false,
        allowRecolor: item.allowRecolor,
        colors: item.allowRecolor ? DEFAULT_COLORS : ['#f8fafc'],
        ukWeight: item.ukWeight,
        widthMetres: item.widthMetres,
        front: {
          src: `/assets/vehicles/${item.id}-front.webp`,
          ...(item.allowRecolor ? { paintMaskSrc: `/assets/vehicles/${item.id}-front-mask.png` } : {}),
          sha256: frontHash,
          width: fMeta.width,
          height: fMeta.height,
          plateQuad: fQuad,
        },
        rear: {
          src: `/assets/vehicles/${item.id}-rear.webp`,
          ...(item.allowRecolor ? { paintMaskSrc: `/assets/vehicles/${item.id}-rear-mask.png` } : {}),
          brakeOverlaySrc: `/assets/vehicles/${item.id}-rear-brakes.webp`,
          sha256: rearHash,
          width: rMeta.width,
          height: rMeta.height,
          plateQuad: rQuad,
        },
      };
      updatedEntries.set(item.id, entry);
      byId.set(item.id, entry);
      processedCount++;
    }
  }

  // Re-read fleet.json immediately before writing so concurrent edits to other vehicles are preserved
  const latestFleet = fs.existsSync(FLEET_JSON_PATH)
    ? JSON.parse(fs.readFileSync(FLEET_JSON_PATH, 'utf8'))
    : [];
  const merged = new Map(latestFleet.map((v) => [v.id, v]));
  for (const [id, entry] of updatedEntries) {
    const current = merged.get(id);
    if (current && current.producer !== 'batch-2d') continue;
    merged.set(id, entry);
  }
  const fleet = [...merged.values()];
  const tmpPath = `${FLEET_JSON_PATH}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(fleet, null, 2));
    fs.renameSync(tmpPath, FLEET_JSON_PATH);
  } finally {
    if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
  }
  console.log(`[batch] fleet.json updated: ${fleet.length} vehicles ready (${processedCount} matched from roster, ${updatedEntries.size} updated).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
