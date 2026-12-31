import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { computeValidWidthScale } from '../../scripts/lib/batchState.mjs';
import { extractBrakeOverlay } from '../../scripts/lib/imageProcessing.mjs';

const manifestArg = process.argv.find((a) => a.startsWith('--manifest='));
const prefixArg = process.argv.find((a) => a.startsWith('--prefix='));
const MANIFEST_PATH = manifestArg
  ? path.resolve(manifestArg.slice('--manifest='.length))
  : path.resolve('tools/sprite-baker/phase2d-manifest.json');
const PREFIX = prefixArg ? prefixArg.slice('--prefix='.length) : 'phase2d';
const MODELS_DIR = path.resolve('tools/sprite-baker/models');
const RAW_OUT_DIR = path.resolve('tools/sprite-baker/out');
const STAGE_DIR = path.resolve('tools/sprite-baker/out/phase2d-stage');
const CONFIG_PATH = path.resolve('tools/sprite-baker/config.json');
const SCRIPT_PATH = path.resolve('tools/sprite-baker/bake_vehicles.py');

const offsetArg = process.argv.find((a) => a.startsWith('--offset='));
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const offset = offsetArg ? Number(offsetArg.slice('--offset='.length)) : 0;
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : 25;

fs.mkdirSync(RAW_OUT_DIR, { recursive: true });
fs.mkdirSync(STAGE_DIR, { recursive: true });

function findBlender() {
  if (process.env.BLENDER_BIN && fs.existsSync(process.env.BLENDER_BIN)) return process.env.BLENDER_BIN;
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

function hashFiles(paths) {
  const h = crypto.createHash('sha256');
  for (const p of paths) h.update(fs.readFileSync(p));
  return h.digest('hex').slice(0, 12);
}

function remapQuadToCrop(quad, crop) {
  const clamp = (v) => Math.max(0, Math.min(1, Number(v.toFixed(4))));
  const remap = ([u, v]) => [
    clamp((u * crop.origW - crop.minX) / crop.cropW),
    clamp((v * crop.origH - crop.minY) / crop.cropH),
  ];
  return { tl: remap(quad.tl), tr: remap(quad.tr), br: remap(quad.br), bl: remap(quad.bl) };
}

async function trimAndSaveWebp(rawPngPath, outWebpPath, targetWidth = 640) {
  const { data, info } = await sharp(rawPngPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  let lumaSum = 0, opaqueCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * channels;
      const a = data[o + 3];
      if (a > 12) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        lumaSum += 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
        opaqueCount++;
      }
    }
  }
  if (maxX < minX || maxY < minY) throw new Error(`Empty PNG: ${rawPngPath}`);
  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const res = await sharp(rawPngPath)
    .extract({ left: minX, top: minY, width: cropW, height: cropH })
    .resize({ width: targetWidth, height: 960, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 86, alphaQuality: 90, effort: 4 })
    .toFile(outWebpPath);
  return {
    width: res.width,
    height: res.height,
    bytes: fs.statSync(outWebpPath).size,
    meanLuma: opaqueCount > 0 ? Number((lumaSum / opaqueCount).toFixed(1)) : 0,
    crop: { minX, minY, cropW, cropH, origW: width, origH: height },
  };
}

async function buildContactSheet(entries, outPngPath) {
  const cols = 4;
  const cellW = 240, cellH = 190;
  const rows = entries.length;
  if (rows === 0) return;
  const composites = [];
  for (let r = 0; r < rows; r++) {
    const e = entries[r];
    const panels = [
      { label: `${e.id} f-0 (L${e.meanLuma})`, view: e.front },
      { label: `${e.id} r-0`, view: e.rear },
      { label: `${e.id} f-20`, view: e.frontViews.find((v) => v.yawDeg === 20) },
      { label: `${e.id} r-20`, view: e.rearViews.find((v) => v.yawDeg === 20) },
    ];
    for (let c = 0; c < 4; c++) {
      const p = panels[c];
      const bg = Buffer.from(
        `<svg width="${cellW}" height="${cellH}" xmlns="http://www.w3.org/2000/svg">` +
          `<rect width="100%" height="100%" fill="#1e293b" stroke="#334155"/>` +
          `<text x="5" y="13" fill="#f8fafc" font-family="sans-serif" font-size="10">${p.label}</text>` +
          `</svg>`
      );
      composites.push({ input: bg, left: c * cellW, top: r * cellH });
      if (!p.view) continue;
      const abs = path.join(STAGE_DIR, path.basename(p.view.src));
      if (!fs.existsSync(abs)) continue;
      const scale = Math.min((cellW - 10) / p.view.width, (cellH - 22) / p.view.height);
      const rw = Math.max(1, Math.round(p.view.width * scale));
      const rh = Math.max(1, Math.round(p.view.height * scale));
      const ox = c * cellW + Math.floor((cellW - rw) / 2);
      const oy = r * cellH + 17 + Math.floor((cellH - 22 - rh) / 2);
      const buf = await sharp(abs).resize(rw, rh).png().toBuffer();
      composites.push({ input: buf, left: ox, top: oy });
    }
  }
  await sharp({
    create: { width: cols * cellW, height: rows * cellH, channels: 4, background: { r: 15, g: 23, b: 42, alpha: 1 } },
  })
    .composite(composites)
    .png()
    .toFile(outPngPath);
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const slice = manifest.slice(offset, offset + limit);
const blender = findBlender();
const batchOutPath = path.join(RAW_OUT_DIR, `${PREFIX}-batch-${offset}.json`);
const sheetPath = path.join(RAW_OUT_DIR, `${PREFIX}-sheet-${offset}.png`);

const results = [];
let failed = 0;

for (let i = 0; i < slice.length; i++) {
  const item = slice[i];
  const glbPath = path.join(MODELS_DIR, `${item.id}.glb`);
  if (!fs.existsSync(glbPath)) {
    console.warn(`[phase2d] Missing GLB: ${glbPath}`);
    failed++;
    continue;
  }
  const runDir = fs.mkdtempSync(path.join(RAW_OUT_DIR, `p2d-${item.id}-`));
  try {
    console.log(`[phase2d] [${offset + i + 1}/${manifest.length}] Baking ${item.id} (${item.widthMetres}m)...`);
    execFileSync(
      blender,
      ['--background', '--python-exit-code', '1', '--python', SCRIPT_PATH, '--', glbPath, runDir, item.id, String(item.widthMetres), CONFIG_PATH],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    const meta = JSON.parse(fs.readFileSync(path.join(runDir, `${item.id}-meta.json`), 'utf8'));
    const staged = [];
    for (const [viewName, viewMeta] of Object.entries(meta.views)) {
      const tmp = path.join(STAGE_DIR, `${item.id}-${viewName}.tmp.webp`);
      const trim = await trimAndSaveWebp(viewMeta.rawPng, tmp, 640);
      staged.push({ viewName, viewMeta, tmp, trim });
    }
    const rev = hashFiles(staged.map((s) => s.tmp));
    const builtByName = new Map();
    for (const s of staged) {
      const fname = `${item.id}-${rev}-${s.viewName}.webp`;
      const fabs = path.join(STAGE_DIR, fname);
      fs.renameSync(s.tmp, fabs);
      const plateQuad = remapQuadToCrop(s.viewMeta.plateQuad, s.trim.crop);
      let brakeOverlaySrc = null;
      const dir = s.viewMeta.direction ?? (s.viewName.startsWith('front') ? 'front' : 'rear');
      if (dir === 'rear') {
        const tmpBrake = path.join(STAGE_DIR, `${item.id}-${s.viewName}-brakes.tmp.webp`);
        try {
          const bres = await extractBrakeOverlay(fabs, tmpBrake, item.category === 'bus', s.viewMeta.canonicalYawDeg ?? 0, plateQuad);
          if (bres.hasBrakes && fs.existsSync(tmpBrake)) {
            const brev = hashFiles([tmpBrake]);
            const bname = `${item.id}-${brev}-${s.viewName}-brakes.webp`;
            fs.renameSync(tmpBrake, path.join(STAGE_DIR, bname));
            brakeOverlaySrc = `/assets/vehicles/${bname}`;
          }
        } finally {
          if (fs.existsSync(tmpBrake)) fs.rmSync(tmpBrake, { force: true });
        }
      }
      builtByName.set(s.viewName, { fname, plateQuad, brakeOverlaySrc, ...s });
    }
    const frontBase = builtByName.get('front-0');
    const rearBase = builtByName.get('rear-0');
    if (!frontBase || !rearBase) throw new Error('Missing front-0 or rear-0');

    const toYaw = (it, baseTrim) => {
      const widthScale = computeValidWidthScale(it.trim.crop.cropW, baseTrim.crop.cropW, `${item.id}-${it.viewName}`);
      if (widthScale === null) return null;
      return {
        src: `/assets/vehicles/${it.fname}`,
        ...(it.brakeOverlaySrc ? { brakeOverlaySrc: it.brakeOverlaySrc } : {}),
        width: it.trim.width,
        height: it.trim.height,
        yawDeg: it.viewMeta.canonicalYawDeg ?? 0,
        widthScale,
        plateQuad: it.plateQuad,
      };
    };

    const frontViews = staged
      .map((s) => builtByName.get(s.viewName))
      .filter((it) => it && it.fname !== frontBase.fname && it.viewMeta.direction === 'front')
      .map((it) => toYaw(it, frontBase.trim))
      .filter(Boolean)
      .sort((a, b) => a.yawDeg - b.yawDeg);
    const rearViews = staged
      .map((s) => builtByName.get(s.viewName))
      .filter((it) => it && it.fname !== rearBase.fname && it.viewMeta.direction === 'rear')
      .map((it) => toYaw(it, rearBase.trim))
      .filter(Boolean)
      .sort((a, b) => a.yawDeg - b.yawDeg);

    results.push({
      id: item.id,
      producer: 'blender',
      makeModel: item.makeModel,
      category: item.category,
      isElectric: Boolean(item.isElectric),
      isClassic: Boolean(item.isClassic),
      allowRecolor: false,
      colors: ['#cbd5e1', '#1e293b', '#2563eb', '#dc2626', '#f8fafc', '#475569'],
      ukWeight: item.ukWeight,
      widthMetres: item.widthMetres,
      meanLuma: frontBase.trim.meanLuma,
      front: {
        src: `/assets/vehicles/${frontBase.fname}`,
        width: frontBase.trim.width,
        height: frontBase.trim.height,
        plateQuad: frontBase.plateQuad,
      },
      rear: {
        src: `/assets/vehicles/${rearBase.fname}`,
        ...(rearBase.brakeOverlaySrc ? { brakeOverlaySrc: rearBase.brakeOverlaySrc } : {}),
        width: rearBase.trim.width,
        height: rearBase.trim.height,
        plateQuad: rearBase.plateQuad,
      },
      ...(frontViews.length > 0 ? { frontViews } : {}),
      ...(rearViews.length > 0 ? { rearViews } : {}),
      _credit: item.credit,
    });
  } catch (err) {
    console.warn(`[phase2d] FAILED ${item.id}: ${err.message.split('\n')[0]}`);
    failed++;
  } finally {
    fs.rmSync(runDir, { recursive: true, force: true });
  }
}

fs.writeFileSync(batchOutPath, JSON.stringify(results, null, 2) + '\n');
await buildContactSheet(results, sheetPath);
console.log(`[phase2d] Batch ${offset}..${offset + slice.length} complete: ${results.length} baked, ${failed} failed -> ${sheetPath}`);
