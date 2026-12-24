import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const MODELS_DIR = path.resolve('tools/sprite-baker/models');
const RAW_OUT_DIR = path.resolve('tools/sprite-baker/out');
const VEHICLES_OUT = path.resolve('public/assets/vehicles');
const CANDIDATES_DIR = path.join(VEHICLES_OUT, 'candidates');
const CONFIG_PATH = path.resolve('tools/sprite-baker/config.json');
const SCRIPT_PATH = path.resolve('tools/sprite-baker/bake_vehicles.py');

function hashFiles(paths) {
  const h = crypto.createHash('sha256');
  for (const p of paths) {
    h.update(fs.readFileSync(p));
  }
  return h.digest('hex').slice(0, 12);
}

function findBlenderExecutable() {
  if (process.env.BLENDER_BIN && fs.existsSync(process.env.BLENDER_BIN)) {
    return process.env.BLENDER_BIN;
  }
  const winDefault = 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe';
  if (fs.existsSync(winDefault)) {
    return winDefault;
  }
  return 'blender';
}

async function trimAndSaveWebp(rawPngPath, outWebpPath, targetWidth) {
  const { data, info } = await sharp(rawPngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = data[(y * width + x) * channels + 3];
      if (a > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    throw new Error(`Rendered PNG is empty: ${rawPngPath}`);
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  const res = await sharp(rawPngPath)
    .extract({ left: minX, top: minY, width: cropW, height: cropH })
    .resize({ width: targetWidth })
    .webp({ quality: 92, alphaQuality: 95 })
    .toFile(outWebpPath);

  return {
    width: res.width,
    height: res.height,
    crop: { minX, minY, cropW, cropH, origW: width, origH: height },
  };
}

function remapQuadToCrop(quad, crop) {
  const remap = ([u, v]) => {
    const px = u * crop.origW;
    const py = v * crop.origH;
    return [
      Number(((px - crop.minX) / crop.cropW).toFixed(4)),
      Number(((py - crop.minY) / crop.cropH).toFixed(4)),
    ];
  };
  return {
    tl: remap(quad.tl),
    tr: remap(quad.tr),
    br: remap(quad.br),
    bl: remap(quad.bl),
  };
}

async function main() {
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  fs.mkdirSync(RAW_OUT_DIR, { recursive: true });
  fs.mkdirSync(VEHICLES_OUT, { recursive: true });
  fs.mkdirSync(CANDIDATES_DIR, { recursive: true });

  const blender = findBlenderExecutable();
  try {
    const ver = execFileSync(blender, ['--version'], { encoding: 'utf8' }).split('\n')[0].trim();
    console.log(`[baker] Using ${ver} (${blender})`);
  } catch {
    console.error(`[baker] Could not run Blender at "${blender}". Set BLENDER_BIN or add Blender to PATH.`);
    process.exit(1);
  }

  const glbFiles = fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith('.glb') || f.endsWith('.gltf'));
  if (glbFiles.length === 0) {
    console.log(`[baker] No .glb/.gltf models found in ${MODELS_DIR}. Drop models there and re-run npm run bake.`);
    return;
  }

  const candidatesPath = path.join(VEHICLES_OUT, 'candidates.json');
  const candidates = [];

  const rosterPath = path.resolve('scripts/fleet-roster.json');
  const rosterById = new Map();
  if (fs.existsSync(rosterPath)) {
    try {
      for (const entry of JSON.parse(fs.readFileSync(rosterPath, 'utf8'))) {
        if (entry?.id) rosterById.set(entry.id, entry);
      }
    } catch {
      // Ignore malformed optional roster file
    }
  }

  const slugify = (raw) =>
    raw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'vehicle';

  for (const file of glbFiles) {
    const id = slugify(path.basename(file, path.extname(file)));
    const rosterMeta = rosterById.get(id);
    const widthM = String(
      typeof rosterMeta?.widthMetres === 'number' && rosterMeta.widthMetres > 0
        ? rosterMeta.widthMetres
        : 1.85
    );
    const glbPath = path.join(MODELS_DIR, file);
    console.log(`[baker] Baking ${id} from ${file} (width ${widthM}m)...`);

    // Isolate raw PNGs and metadata JSON in a unique per-run temp directory so overlapping bakes never collide
    const runOutDir = fs.mkdtempSync(path.join(RAW_OUT_DIR, `run-${id}-`));
    try {
      execFileSync(
        blender,
        ['--background', '--python-exit-code', '1', '--python', SCRIPT_PATH, '--', glbPath, runOutDir, id, widthM, CONFIG_PATH],
        { stdio: 'inherit' }
      );

      const meta = JSON.parse(fs.readFileSync(path.join(runOutDir, `${id}-meta.json`), 'utf8'));
      // Stage baked sprites under revision-stamped filenames so later bakes never mutate inspected URLs
      const tmpSuffix = `${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
      const frontTmp = path.join(CANDIDATES_DIR, `${id}-front.${tmpSuffix}.webp`);
      const rearTmp = path.join(CANDIDATES_DIR, `${id}-rear.${tmpSuffix}.webp`);

      const fTrim = await trimAndSaveWebp(meta.views.front.rawPng, frontTmp, 640);
      const rTrim = await trimAndSaveWebp(meta.views.rear.rawPng, rearTmp, 640);
      const revision = hashFiles([frontTmp, rearTmp]);

      const frontName = `${id}-${revision}-front.webp`;
      const rearName = `${id}-${revision}-rear.webp`;
      try {
        fs.renameSync(frontTmp, path.join(CANDIDATES_DIR, frontName));
        fs.renameSync(rearTmp, path.join(CANDIDATES_DIR, rearName));
      } finally {
        if (fs.existsSync(frontTmp)) fs.rmSync(frontTmp, { force: true });
        if (fs.existsSync(rearTmp)) fs.rmSync(rearTmp, { force: true });
      }

      candidates.push({
        id,
        producer: 'blender',
        revision,
        makeModel: rosterMeta?.makeModel ?? id.replace(/-/g, ' '),
        category: rosterMeta?.category ?? 'hatchback',
        isElectric: Boolean(rosterMeta?.isElectric),
        isClassic: false,
        allowRecolor: Boolean(rosterMeta?.allowRecolor),
        colors: ['#cbd5e1'],
        ukWeight: typeof rosterMeta?.ukWeight === 'number' ? rosterMeta.ukWeight : 15,
        widthMetres: meta.widthMetres,
        front: {
          src: `/assets/vehicles/candidates/${frontName}`,
          width: fTrim.width,
          height: fTrim.height,
          plateQuad: remapQuadToCrop(meta.views.front.plateQuad, fTrim.crop),
        },
        rear: {
          src: `/assets/vehicles/candidates/${rearName}`,
          width: rTrim.width,
          height: rTrim.height,
          plateQuad: remapQuadToCrop(meta.views.rear.plateQuad, rTrim.crop),
        },
      });
    } finally {
      fs.rmSync(runOutDir, { recursive: true, force: true });
    }
  }

  const tmpCandidates = `${candidatesPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpCandidates, JSON.stringify(candidates, null, 2));
    fs.renameSync(tmpCandidates, candidatesPath);
  } finally {
    if (fs.existsSync(tmpCandidates)) fs.rmSync(tmpCandidates, { force: true });
  }
  console.log(`[baker] Wrote ${candidates.length} baked vehicle(s) to ${candidatesPath}. Inspect them at /review!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
