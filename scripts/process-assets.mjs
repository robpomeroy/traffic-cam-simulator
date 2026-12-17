import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const ARTIFACT_DIR = process.env.ASSET_INPUT_DIR
  ? path.resolve(process.env.ASSET_INPUT_DIR)
  : path.resolve('raw-assets');
const SCENES_OUT = path.resolve('public/assets/scenes');
const VEHICLES_OUT = path.resolve('public/assets/vehicles');

fs.mkdirSync(SCENES_OUT, { recursive: true });
fs.mkdirSync(VEHICLES_OUT, { recursive: true });

function findLatestArtifact(prefix) {
  if (!fs.existsSync(ARTIFACT_DIR)) return null;
  const files = fs
    .readdirSync(ARTIFACT_DIR)
    .filter((f) => f.startsWith(prefix) && (f.endsWith('.jpg') || f.endsWith('.png')))
    .sort();
  if (files.length === 0) return null;
  return path.join(ARTIFACT_DIR, files[files.length - 1]);
}

async function processScene(prefix, outName) {
  const src = findLatestArtifact(prefix);
  if (!src) {
    console.warn(`[scene] Missing artifact for prefix: ${prefix}`);
    return;
  }
  const outPath = path.join(SCENES_OUT, `${outName}.webp`);
  await sharp(src)
    .resize(1920, 1080, { fit: 'cover' })
    .webp({ quality: 88 })
    .toFile(outPath);
  console.log(`[scene] Wrote ${outPath}`);
}

async function processVehicle(prefix, outName, targetWidth = 640) {
  const src = findLatestArtifact(prefix);
  if (!src) {
    console.warn(`[vehicle] Missing artifact for prefix: ${prefix}`);
    return null;
  }

  const { data, info } = await sharp(src)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const out = Buffer.from(data);

  // Flood-fill / edge-connected magenta removal + global despill
  // Using flood-fill from image borders ensures any interior pink/red (like taillights!) is NEVER keyed out.
  const visited = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let qHead = 0;
  let qTail = 0;

  const isMagenta = (idx) => {
    const o = idx * channels;
    const r = out[o];
    const g = out[o + 1];
    const b = out[o + 2];
    const magentaScore = Math.min(r - g, b - g);
    return magentaScore > 32 && r > 110 && b > 110;
  };

  // Seed borders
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

    const o = idx * channels;
    out[o + 3] = 0; // transparent

    const neighbors = [];
    if (x > 0) neighbors.push(idx - 1);
    if (x < width - 1) neighbors.push(idx + 1);
    if (y > 0) neighbors.push(idx - width);
    if (y < height - 1) neighbors.push(idx + width);

    for (const n of neighbors) {
      if (!visited[n] && isMagenta(n)) {
        visited[n] = 1;
        queue[qTail++] = n;
      }
    }
  }

  // Also remove any enclosed pure-magenta holes (e.g. inside wing-mirror brackets)
  // and neutralise any remaining magenta tint in translucent glass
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
      // Neutralise magenta sky reflection in windows to cool overcast slate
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
      const hasTransparentNeighbor =
        visited[idx - 1] || visited[idx + 1] || visited[idx - width] || visited[idx + width];
      if (hasTransparentNeighbor) {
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

  const outPath = path.join(VEHICLES_OUT, `${outName}.webp`);
  const trimmed = await sharp(out, { raw: { width, height, channels } })
    .trim()
    .resize({ width: targetWidth })
    .webp({ quality: 90, alphaQuality: 95 })
    .toFile(outPath);

  console.log(`[vehicle] Wrote ${outPath} (${trimmed.width}x${trimmed.height})`);

  // For rear sprites, extract a pixel-exact taillight glow overlay
  if (outName.endsWith('-rear')) {
    await extractBrakeOverlay(outPath, outName);
  }

  // For recolourable silver/white cars, extract a connected-component body-paint mask
  if (
    outName.startsWith('hatchback-') ||
    outName.startsWith('suv-') ||
    outName.startsWith('ev-')
  ) {
    await extractPaintMask(outPath, outName);
  }

  return { name: outName, width: trimmed.width, height: trimmed.height };
}

async function extractPaintMask(spritePath, outName) {
  const { data, info } = await sharp(spritePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const cand = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * channels;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const a = data[o + 3];
      if (a < 200) continue;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;
      const lum = (r + g + b) / 3;

      // Candidate body paint: bright neutral metallic silver/white, excluding darker glass & trim
      if (sat < 22 && lum >= 128 && lum <= 242) {
        cand[idx] = 1;
      }
    }
  }

  // Keep only large connected components (>= 2200 px) whose centroid is NOT in the upper glass cab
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

      const nbs = [];
      if (cx > 0) nbs.push(cur - 1);
      if (cx < width - 1) nbs.push(cur + 1);
      if (cy > 0) nbs.push(cur - width);
      if (cy < height - 1) nbs.push(cur + width);
      for (const n of nbs) {
        if (cand[n] && !visited[n]) {
          visited[n] = 1;
          q.push(n);
        }
      }
    }

    const avgYn = sumY / comp.length / height;
    const maxYn = maxY / height;
    // Exclude small alloy-wheel spokes/headlights (<2200px) and enclosed glass panels (avgYn < 0.36 & maxYn < 0.50)
    const isGlassPanel = avgYn < 0.36 && maxYn < 0.5;
    if (comp.length >= 2200 && !isGlassPanel) {
      for (const idx of comp) {
        const o = idx * 4;
        maskOut[o] = 255;
        maskOut[o + 1] = 255;
        maskOut[o + 2] = 255;
        maskOut[o + 3] = 255;
      }
    }
  }

  const maskPath = path.join(VEHICLES_OUT, `${outName}-mask.png`);
  await sharp(maskOut, { raw: { width, height, channels: 4 } })
    .png()
    .toFile(maskPath);

  console.log(`[mask] Wrote ${maskPath}`);
}

async function extractBrakeOverlay(spritePath, outName) {
  const { data, info } = await sharp(spritePath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const glow = Buffer.alloc(width * height * 4, 0);
  const isBus = outName.startsWith('bus-');

  for (let y = 0; y < height; y++) {
    const yn = y / height;
    for (let x = 0; x < width; x++) {
      const xn = x / width;
      const idx = y * width + x;
      const o = idx * channels;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const a = data[o + 3];
      if (a < 180) continue;

      // On the red London bus, only sample the lower bumper taillight strip (yn > 0.80)
      if (isBus && (yn < 0.80 || yn > 0.94)) continue;
      // On cars/vans, taillights sit in the rear cluster band (yn 0.30..0.72) on left & right edges
      if (!isBus && (yn < 0.28 || yn > 0.72 || (xn > 0.32 && xn < 0.68))) continue;

      // Strong red taillight signature
      if (r > 125 && r > g * 1.85 && r > b * 1.85) {
        glow[o] = 255;
        glow[o + 1] = 38;
        glow[o + 2] = 38;
        glow[o + 3] = 235;
      }
    }
  }

  const brakePath = path.join(VEHICLES_OUT, `${outName}-brakes.webp`);
  await sharp(glow, { raw: { width, height, channels: 4 } })
    .blur(4.5)
    .webp({ quality: 88, alphaQuality: 95 })
    .toFile(brakePath);

  console.log(`[brakes] Wrote ${brakePath}`);
}

async function main() {
  await processScene('abbey_road_raw', 'abbey-road');
  await processScene('car_park_raw_1', 'car-park');

  const vehicles = [
    ['silver_hatchback_front_magenta', 'hatchback-front', 640],
    ['uk_hatchback_rear_magenta', 'hatchback-rear', 640],
    ['uk_crossover_suv_front', 'suv-front', 640],
    ['uk_suv_rear_silver', 'suv-rear', 640],
    ['uk_white_panel_van_front', 'van-front', 680],
    ['uk_white_van_rear', 'van-rear', 680],
    ['uk_ev_saloon_front_v2', 'ev-front', 640],
    ['uk_ev_saloon_rear_magenta', 'ev-rear', 640],
    ['london_bus_front_magenta_1', 'bus-front', 760],
    ['london_bus_rear_magenta', 'bus-rear', 760],
  ];

  const meta = {};
  for (const [prefix, outName, w] of vehicles) {
    const res = await processVehicle(prefix, outName, w);
    if (res) meta[outName] = res;
  }
  console.log('Vehicle metadata:', JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
