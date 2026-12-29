import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  chromaKeyAndTrim,
  extractBrakeOverlay,
  extractPaintMask,
  findLatestArtifact,
} from './lib/imageProcessing.mjs';

const ARTIFACT_DIR = process.env.ASSET_INPUT_DIR
  ? path.resolve(process.env.ASSET_INPUT_DIR)
  : path.resolve('raw-assets');
const SCENES_OUT = path.resolve('public/assets/scenes');
const VEHICLES_OUT = path.resolve('public/assets/vehicles');

fs.mkdirSync(SCENES_OUT, { recursive: true });
fs.mkdirSync(VEHICLES_OUT, { recursive: true });

async function processScene(prefix, outName) {
  const src = findLatestArtifact(ARTIFACT_DIR, prefix);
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
  const src = findLatestArtifact(ARTIFACT_DIR, prefix);
  if (!src) {
    console.warn(`[vehicle] Missing artifact for prefix: ${prefix}`);
    return null;
  }

  const outPath = path.join(VEHICLES_OUT, `${outName}.webp`);
  const trimmed = await chromaKeyAndTrim(src, outPath, targetWidth);
  console.log(`[vehicle] Wrote ${outPath} (${trimmed.width}x${trimmed.height})`);

  if (outName.endsWith('-rear')) {
    const brakePath = path.join(VEHICLES_OUT, `${outName}-brakes.webp`);
    const brakeRes = await extractBrakeOverlay(outPath, brakePath, outName.startsWith('bus-'));
    if (brakeRes.hasBrakes) {
      console.log(`[brakes] Wrote ${brakePath} (${brakeRes.pixelCount} px)`);
    } else {
      if (fs.existsSync(brakePath)) {
        fs.rmSync(brakePath, { force: true });
      }
      console.warn(`[brakes] Cleared/skipped ${brakePath}: only ${brakeRes.pixelCount} qualifying red pixels`);
    }
  }

  if (
    outName.startsWith('hatchback-') ||
    outName.startsWith('suv-') ||
    outName.startsWith('ev-')
  ) {
    const maskPath = path.join(VEHICLES_OUT, `${outName}-mask.png`);
    await extractPaintMask(outPath, maskPath);
    console.log(`[mask] Wrote ${maskPath}`);
  }

  return { name: outName, width: trimmed.width, height: trimmed.height };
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
