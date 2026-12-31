import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { computeValidWidthScale } from '../../scripts/lib/batchState.mjs';
import { extractBrakeOverlay } from '../../scripts/lib/imageProcessing.mjs';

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
  const winRoot = 'C:\\Program Files\\Blender Foundation';
  if (fs.existsSync(winRoot)) {
    const versions = fs
      .readdirSync(winRoot)
      .filter((d) => /^Blender\s+\d+/i.test(d))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const dir of versions) {
      const candidate = path.join(winRoot, dir, 'blender.exe');
      if (fs.existsSync(candidate)) return candidate;
    }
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
    .resize({ width: targetWidth, height: 960, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86, alphaQuality: 90, effort: 5 })
    .toFile(outWebpPath);

  return {
    width: res.width,
    height: res.height,
    crop: { minX, minY, cropW, cropH, origW: width, origH: height },
  };
}

function remapQuadToCrop(quad, crop, label = 'quad') {
  let clipped = false;
  const clamp = (v) => {
    const r = Number(v.toFixed(4));
    if (r < 0) {
      clipped = true;
      return 0;
    }
    if (r > 1) {
      clipped = true;
      return 1;
    }
    return r;
  };
  const remap = ([u, v]) => {
    const px = u * crop.origW;
    const py = v * crop.origH;
    return [clamp((px - crop.minX) / crop.cropW), clamp((py - crop.minY) / crop.cropH)];
  };
  const out = {
    tl: remap(quad.tl),
    tr: remap(quad.tr),
    br: remap(quad.br),
    bl: remap(quad.bl),
  };
  if (clipped) {
    console.warn(`[baker] Warning: clamped out-of-bounds plateQuad coordinate(s) for ${label} to [0, 1]`);
  }
  return out;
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

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlySet = onlyArg
    ? new Set(
        onlyArg
          .slice('--only='.length)
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      )
    : null;

  const glbFiles = fs.readdirSync(MODELS_DIR).filter((f) => {
    if (!f.endsWith('.glb') && !f.endsWith('.gltf')) return false;
    if (!onlySet) return true;
    const base = path.basename(f, path.extname(f)).toLowerCase();
    const slug = base.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return onlySet.has(base) || onlySet.has(slug);
  });
  if (glbFiles.length === 0) {
    console.log(`[baker] No .glb/.gltf models matched in ${MODELS_DIR}. Drop models there and re-run npm run bake.`);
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

  const seenIds = new Map();
  for (const file of glbFiles) {
    const id = slugify(path.basename(file, path.extname(file)));
    if (seenIds.has(id)) {
      throw new Error(`Slug collision: "${seenIds.get(id)}" and "${file}" both map to "${id}"`);
    }
    seenIds.set(id, file);
  }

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
      const viewEntries = Object.entries(meta.views);
      const staged = [];
      try {
        for (const [viewName, viewMeta] of viewEntries) {
          const tmpFile = path.join(CANDIDATES_DIR, `${id}-${viewName}.${tmpSuffix}.webp.tmp`);
          const trim = await trimAndSaveWebp(viewMeta.rawPng, tmpFile, 640);
          staged.push({ viewName, viewMeta, tmpFile, trim });
        }

        const revision = hashFiles(staged.map((s) => s.tmpFile));

        const builtByName = new Map();
        const isBus = rosterMeta?.category === 'bus';
        for (const s of staged) {
          const finalName = `${id}-${revision}-${s.viewName}.webp`;
          const finalAbs = path.join(CANDIDATES_DIR, finalName);
          fs.renameSync(s.tmpFile, finalAbs);
          const plateQuad = remapQuadToCrop(s.viewMeta.plateQuad, s.trim.crop, `${id}-${s.viewName}`);
          let brakeOverlaySrc = null;
          const dir = s.viewMeta.direction ?? (s.viewName.startsWith('front') ? 'front' : 'rear');
          if (dir === 'rear') {
            const tmpBrakeAbs = path.join(CANDIDATES_DIR, `${id}-${s.viewName}.${tmpSuffix}-brakes.webp.tmp`);
            try {
              const brakeRes = await extractBrakeOverlay(
                finalAbs,
                tmpBrakeAbs,
                isBus,
                s.viewMeta.canonicalYawDeg ?? 0,
                plateQuad
              );
              if (brakeRes.hasBrakes && fs.existsSync(tmpBrakeAbs)) {
                const brakeRev = hashFiles([tmpBrakeAbs]);
                const brakeName = `${id}-${brakeRev}-${s.viewName}-brakes.webp`;
                fs.renameSync(tmpBrakeAbs, path.join(CANDIDATES_DIR, brakeName));
                brakeOverlaySrc = `/assets/vehicles/candidates/${brakeName}`;
              }
            } finally {
              if (fs.existsSync(tmpBrakeAbs)) fs.rmSync(tmpBrakeAbs, { force: true });
            }
          }
          builtByName.set(s.viewName, { finalName, plateQuad, brakeOverlaySrc, ...s });
        }

        const frontBase = builtByName.get('front-0') ?? builtByName.get('front');
        const rearBase = builtByName.get('rear-0') ?? builtByName.get('rear');
        if (!frontBase || !rearBase) {
          throw new Error(`Missing front/rear base views for ${id}`);
        }

        const toYawEntry = (item, baseTrim) => {
          const widthScale = computeValidWidthScale(
            item.trim.crop.cropW,
            baseTrim.crop.cropW,
            `${id}-${item.viewName}`
          );
          if (widthScale === null) return null;
          return {
            src: `/assets/vehicles/candidates/${item.finalName}`,
            ...(item.brakeOverlaySrc ? { brakeOverlaySrc: item.brakeOverlaySrc } : {}),
            width: item.trim.width,
            height: item.trim.height,
            yawDeg: item.viewMeta.canonicalYawDeg ?? 0,
            widthScale,
            plateQuad: item.plateQuad,
          };
        };

        const frontViews = staged
          .map((s) => builtByName.get(s.viewName))
          .filter((item) => item && item.finalName !== frontBase.finalName && (item.viewMeta.direction ?? (item.viewName.startsWith('front') ? 'front' : 'rear')) === 'front')
          .map((item) => toYawEntry(item, frontBase.trim))
          .filter(Boolean)
          .sort((a, b) => a.yawDeg - b.yawDeg);

        const rearViews = staged
          .map((s) => builtByName.get(s.viewName))
          .filter((item) => item && item.finalName !== rearBase.finalName && (item.viewMeta.direction ?? (item.viewName.startsWith('front') ? 'front' : 'rear')) === 'rear')
          .map((item) => toYawEntry(item, rearBase.trim))
          .filter(Boolean)
          .sort((a, b) => a.yawDeg - b.yawDeg);

        candidates.push({
          id,
          producer: 'blender',
          revision,
          makeModel: rosterMeta?.makeModel ?? id.replace(/-/g, ' '),
          category: rosterMeta?.category ?? 'hatchback',
          isElectric: Boolean(rosterMeta?.isElectric),
          isClassic: Boolean(rosterMeta?.isClassic),
          allowRecolor: Boolean(rosterMeta?.allowRecolor),
          colors: ['#cbd5e1'],
          ukWeight: typeof rosterMeta?.ukWeight === 'number' ? rosterMeta.ukWeight : 15,
          widthMetres: meta.widthMetres,
          front: {
            src: `/assets/vehicles/candidates/${frontBase.finalName}`,
            width: frontBase.trim.width,
            height: frontBase.trim.height,
            plateQuad: frontBase.plateQuad,
          },
          rear: {
            src: `/assets/vehicles/candidates/${rearBase.finalName}`,
            ...(rearBase.brakeOverlaySrc ? { brakeOverlaySrc: rearBase.brakeOverlaySrc } : {}),
            width: rearBase.trim.width,
            height: rearBase.trim.height,
            plateQuad: rearBase.plateQuad,
          },
          ...(frontViews.length > 0 ? { frontViews } : {}),
          ...(rearViews.length > 0 ? { rearViews } : {}),
        });
      } finally {
        for (const s of staged) {
          if (fs.existsSync(s.tmpFile)) fs.rmSync(s.tmpFile, { force: true });
        }
      }
    } finally {
      fs.rmSync(runOutDir, { recursive: true, force: true });
    }
  }

  let outputCandidates = candidates;
  if (onlySet && fs.existsSync(candidatesPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(candidatesPath, 'utf8'));
      if (Array.isArray(existing)) {
        const replacedIds = new Set(candidates.map((c) => c.id));
        const preserved = existing.filter((c) => c && !replacedIds.has(c.id));
        outputCandidates = [...preserved, ...candidates];
      }
    } catch {
      // Fall back to freshly baked candidates if existing file is unreadable
    }
  }

  const tmpCandidates = `${candidatesPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpCandidates, JSON.stringify(outputCandidates, null, 2));
    fs.renameSync(tmpCandidates, candidatesPath);
  } finally {
    if (fs.existsSync(tmpCandidates)) fs.rmSync(tmpCandidates, { force: true });
  }

  // Prune unreferenced candidate WebPs so superseded bakes never bloat public/ or dist/
  const referenced = new Set();
  for (const c of outputCandidates) {
    for (const view of [c.front, c.rear, ...(c.frontViews ?? []), ...(c.rearViews ?? [])]) {
      if (view?.src) referenced.add(path.basename(view.src));
      if (view?.brakeOverlaySrc) referenced.add(path.basename(view.brakeOverlaySrc));
    }
  }
  for (const f of fs.readdirSync(CANDIDATES_DIR)) {
    if (f.endsWith('.webp') && !referenced.has(f)) {
      fs.rmSync(path.join(CANDIDATES_DIR, f), { force: true });
    }
  }
  console.log(`[baker] Wrote ${candidates.length} baked vehicle(s) (${outputCandidates.length} total) to ${candidatesPath}. Inspect them at /review!`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
