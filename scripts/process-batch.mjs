import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  computeValidWidthScale as validateWidthScale,
  loadBatchState,
  saveBatchState,
  shouldRebuild as shouldRebuildFile,
  stripAngleBuildFields,
} from './lib/batchState.mjs';
import {
  chromaKeyAndTrim,
  detectPlateQuad,
  extractBrakeOverlay,
  extractPaintMask,
  findLatestArtifact,
} from './lib/imageProcessing.mjs';

function hashFile(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 12);
}

const ARTIFACT_DIR = process.env.ASSET_INPUT_DIR
  ? path.resolve(process.env.ASSET_INPUT_DIR)
  : path.resolve('raw-assets');
const ROSTER_PATH = path.resolve('scripts/fleet-roster.json');
const BATCH_STATE_PATH = path.resolve('scripts/.batch-state.json');
const VEHICLES_OUT = path.resolve('public/assets/vehicles');
const FLEET_JSON_PATH = path.join(VEHICLES_OUT, 'fleet.json');
const FORCE_REBUILD = process.argv.includes('--force');

const shouldRebuild = (rawPath, outPath, derivedPaths = []) =>
  shouldRebuildFile(rawPath, outPath, derivedPaths, FORCE_REBUILD);

fs.mkdirSync(VEHICLES_OUT, { recursive: true });

const DEFAULT_COLORS = ['#cbd5e1', '#1e293b', '#2563eb', '#dc2626', '#f8fafc', '#475569'];

async function main() {
  const roster = JSON.parse(fs.readFileSync(ROSTER_PATH, 'utf8'));
  const existingFleet = fs.existsSync(FLEET_JSON_PATH)
    ? JSON.parse(fs.readFileSync(FLEET_JSON_PATH, 'utf8'))
    : [];
  const batchState = loadBatchState(BATCH_STATE_PATH);
  const byId = new Map(existingFleet.map((v) => [v.id, v]));

  const fleetJsonMtime = fs.existsSync(FLEET_JSON_PATH)
    ? fs.statSync(FLEET_JSON_PATH).mtimeMs
    : 0;
  const updatedEntries = new Map();
  const staleBrakesToDelete = new Map();

  let processedCount = 0;
  for (const item of roster) {
    const existing = byId.get(item.id);
    // Never overwrite an approved non-batch entry (including unmarked legacy Blender entries)
    if (existing && existing.producer !== 'batch-2d') {
      continue;
    }

    const safeId = item.id.replace(/-/g, '_');
    const yawSuffixRe = /_(10|20)(?:_[^.]*)?\.(jpg|png)$/i;
    const frontRaw = findLatestArtifact(ARTIFACT_DIR, `${safeId}_front`, yawSuffixRe);
    const rearRaw = findLatestArtifact(ARTIFACT_DIR, `${safeId}_rear`, yawSuffixRe);

    // Ignore orphan root sprites when no existing batch-2d entry and no complete raw pair exist
    const hasBothRaw = Boolean(frontRaw && rearRaw);
    if (!existing && !hasBothRaw) {
      continue;
    }

    const prevState = batchState[item.id] ?? {};
    const prevYawState =
      prevState.yawViews && typeof prevState.yawViews === 'object' ? prevState.yawViews : {};
    const nextYawState = { ...prevYawState };
    const storedFrontSha =
      typeof prevState.frontSha256 === 'string' ? prevState.frontSha256 : existing?.front?.sha256 ?? null;
    const storedRearSha =
      typeof prevState.rearSha256 === 'string' ? prevState.rearSha256 : existing?.rear?.sha256 ?? null;
    const storedFrontCropWidth =
      typeof prevState.frontCropWidth === 'number' ? prevState.frontCropWidth : existing?.front?.cropWidth ?? null;
    const storedRearCropWidth =
      typeof prevState.rearCropWidth === 'number' ? prevState.rearCropWidth : existing?.rear?.cropWidth ?? null;
    const storedRearBrakeChecked = Boolean(
      typeof prevState.rearBrakeChecked === 'boolean'
        ? prevState.rearBrakeChecked
        : existing?.rear?.brakeChecked
    );

    const frontOut = path.join(VEHICLES_OUT, `${item.id}-front.webp`);
    const rearOut = path.join(VEHICLES_OUT, `${item.id}-rear.webp`);
    const targetW = item.category === 'bus' ? 760 : item.category === 'van' ? 680 : 640;

    let frontCropWidth = storedFrontCropWidth;
    const frontMaskOut = path.join(VEHICLES_OUT, `${item.id}-front-mask.png`);
    const frontDerived = item.allowRecolor ? [frontMaskOut] : [];
    // On first publication (!existing), always rebuild from supplied raw inputs rather than trusting retained files
    const frontRebuilt = !existing || shouldRebuild(frontRaw, frontOut, frontDerived);
    if (frontRebuilt) {
      const meta = await chromaKeyAndTrim(frontRaw, frontOut, targetW);
      frontCropWidth = meta.cropWidth;
      if (item.allowRecolor) {
        await extractPaintMask(frontOut, frontMaskOut);
      }
      console.log(`[batch] Processed ${item.id}-front (${meta.width}x${meta.height})`);
    }

    let rearCropWidth = storedRearCropWidth;
    const rearBrakesOut = path.join(VEHICLES_OUT, `${item.id}-rear-brakes.webp`);
    const rearMaskOut = path.join(VEHICLES_OUT, `${item.id}-rear-mask.png`);
    const rearDerived = [
      ...(existing?.rear?.brakeOverlaySrc ? [rearBrakesOut] : []),
      ...(item.allowRecolor ? [rearMaskOut] : []),
    ];
    const rearRebuilt = !existing || shouldRebuild(rearRaw, rearOut, rearDerived);
    let rearBrakeChecked = storedRearBrakeChecked;
    let rearHasBrakes = Boolean(existing?.rear?.brakeOverlaySrc && fs.existsSync(rearBrakesOut));
    let rearQuadResolved = null;
    if (rearRebuilt) {
      const meta = await chromaKeyAndTrim(rearRaw, rearOut, targetW);
      rearCropWidth = meta.cropWidth;
      rearQuadResolved = await detectPlateQuad(rearOut, true, { mode: 'bbox' });
      const brakeRes = await extractBrakeOverlay(rearOut, rearBrakesOut, item.category === 'bus', 0, rearQuadResolved);
      rearBrakeChecked = true;
      rearHasBrakes = brakeRes.hasBrakes;
      if (!brakeRes.hasBrakes && fs.existsSync(rearBrakesOut)) {
        staleBrakesToDelete.set(rearBrakesOut, hashFile(rearBrakesOut));
      }
      if (item.allowRecolor) {
        await extractPaintMask(rearOut, rearMaskOut);
      }
      console.log(`[batch] Processed ${item.id}-rear (${meta.width}x${meta.height})`);
    }

    if (fs.existsSync(frontOut) && fs.existsSync(rearOut)) {
      const frontHash = hashFile(frontOut);
      const rearHash = hashFile(rearOut);
      const frontHashChanged = Boolean(storedFrontSha && storedFrontSha !== frontHash);
      const rearHashChanged = Boolean(storedRearSha && storedRearSha !== rearHash);
      const frontChanged =
        frontRebuilt || frontHashChanged || (FORCE_REBUILD && Boolean(frontRaw)) || !existing;
      const rearChanged =
        rearRebuilt || rearHashChanged || (FORCE_REBUILD && Boolean(rearRaw)) || !existing;

      // Also recover after an interrupted run that wrote sprites newer than fleet.json with no recorded hash
      const frontInterrupted =
        !storedFrontSha && fs.statSync(frontOut).mtimeMs > fleetJsonMtime && Boolean(frontRaw);
      const rearInterrupted =
        !storedRearSha && fs.statSync(rearOut).mtimeMs > fleetJsonMtime && Boolean(rearRaw);

      // Re-measure base cropWidth in memory when an interrupted/changed base sprite was not rebuilt in this run
      if ((frontChanged || frontInterrupted) && !frontRebuilt && frontRaw) {
        const fInfo = await chromaKeyAndTrim(frontRaw, null, targetW);
        frontCropWidth = fInfo.cropWidth;
      }
      if ((rearChanged || rearInterrupted) && !rearRebuilt && rearRaw) {
        const rInfo = await chromaKeyAndTrim(rearRaw, null, targetW);
        rearCropWidth = rInfo.cropWidth;
      }
      const rearNeedsBrakeBackfill =
        !rearRebuilt && Boolean(existing && !storedRearBrakeChecked && !rearHasBrakes);
      if ((rearChanged || rearInterrupted || rearNeedsBrakeBackfill) && !rearRebuilt) {
        rearQuadResolved =
          !(rearChanged || rearInterrupted) && existing?.rear?.plateQuad
            ? existing.rear.plateQuad
            : await detectPlateQuad(rearOut, true, { mode: 'bbox' });
        const brakeRes = await extractBrakeOverlay(rearOut, rearBrakesOut, item.category === 'bus', 0, rearQuadResolved);
        rearBrakeChecked = true;
        rearHasBrakes = brakeRes.hasBrakes;
        if (!brakeRes.hasBrakes && fs.existsSync(rearBrakesOut)) {
          staleBrakesToDelete.set(rearBrakesOut, hashFile(rearBrakesOut));
        }
        if ((rearChanged || rearInterrupted) && item.allowRecolor) {
          await extractPaintMask(rearOut, rearMaskOut);
        }
      }

      // Process optional multi-yaw sprites before deciding whether to skip this vehicle
      const computeValidWidthScale = (num, denom, label, yawBrakesOut) => {
        const scale = validateWidthScale(num, denom, label);
        if (scale === null && yawBrakesOut && fs.existsSync(yawBrakesOut)) {
          staleBrakesToDelete.set(yawBrakesOut, hashFile(yawBrakesOut));
        }
        return scale;
      };

      const processYawList = async (dir, baseRaw, baseOut, baseMeta, baseCropWidth, prevBaseCropWidth, prevViews = []) => {
        const prevByDeg = new Map(prevViews.map((v) => [v.yawDeg, v]));
        const list = [];
        let changed = false;
        let resolvedBaseCropWidth = baseCropWidth;
        const baseCropChanged =
          Boolean(baseCropWidth && prevBaseCropWidth && baseCropWidth !== prevBaseCropWidth);
        const recordYawState = (yawKey, cropWidth, brakeChecked) => {
          if (cropWidth || dir === 'rear') {
            nextYawState[yawKey] = {
              ...(cropWidth ? { cropWidth } : {}),
              ...(dir === 'rear' ? { brakeChecked } : {}),
            };
          }
        };
        for (const yawDeg of [10, 20]) {
          const yawKey = `${dir}-${yawDeg}`;
          const outName = `${item.id}-${yawKey}`;
          const rawYaw = findLatestArtifact(ARTIFACT_DIR, `${safeId}_${dir}_${yawDeg}`);
          const prev = prevByDeg.get(yawDeg);
          const yState =
            prevYawState[yawKey] && typeof prevYawState[yawKey] === 'object' ? prevYawState[yawKey] : {};
          const storedYawCropWidth =
            typeof yState.cropWidth === 'number' ? yState.cropWidth : prev?.cropWidth ?? null;
          const storedYawBrakeChecked = Boolean(
            typeof yState.brakeChecked === 'boolean' ? yState.brakeChecked : prev?.brakeChecked
          );
          if (!rawYaw) {
            if (prev) {
              const prevBrakePath = path.join(VEHICLES_OUT, `${outName}-brakes.webp`);
              if (baseCropChanged && storedYawCropWidth && resolvedBaseCropWidth) {
                changed = true;
                const widthScale = computeValidWidthScale(storedYawCropWidth, resolvedBaseCropWidth, outName, prevBrakePath);
                if (widthScale !== null) {
                  recordYawState(yawKey, storedYawCropWidth, storedYawBrakeChecked);
                  list.push(stripAngleBuildFields({ ...prev, widthScale }));
                }
              } else {
                recordYawState(yawKey, storedYawCropWidth, storedYawBrakeChecked);
                list.push(stripAngleBuildFields(prev));
              }
            }
            continue;
          }
          const yawOut = path.join(VEHICLES_OUT, `${outName}.webp`);
          const yawMaskOut = path.join(VEHICLES_OUT, `${outName}-mask.png`);
          const yawBrakesOut = path.join(VEHICLES_OUT, `${outName}-brakes.webp`);
          const derived = [
            ...(item.allowRecolor ? [yawMaskOut] : []),
            ...(dir === 'rear' && prev?.brakeOverlaySrc ? [yawBrakesOut] : []),
          ];
          const rebuilt = !prev || shouldRebuild(rawYaw, yawOut, derived);
          let yawCropWidth = storedYawCropWidth;
          let yawBrakeChecked = storedYawBrakeChecked;
          let yawHasBrakes = Boolean(prev?.brakeOverlaySrc && fs.existsSync(yawBrakesOut));
          let yQuadResolved = null;
          if (rebuilt) {
            const yInfo = await chromaKeyAndTrim(rawYaw, yawOut, targetW);
            yawCropWidth = yInfo.cropWidth;
            if (dir === 'rear') {
              yQuadResolved = await detectPlateQuad(yawOut, true, { mode: 'bbox' });
              const brakeRes = await extractBrakeOverlay(yawOut, yawBrakesOut, item.category === 'bus', yawDeg, yQuadResolved);
              yawBrakeChecked = true;
              yawHasBrakes = brakeRes.hasBrakes;
              if (!brakeRes.hasBrakes && fs.existsSync(yawBrakesOut)) {
                staleBrakesToDelete.set(yawBrakesOut, hashFile(yawBrakesOut));
              }
            }
            if (item.allowRecolor) {
              await extractPaintMask(yawOut, yawMaskOut);
            }
            changed = true;
            console.log(`[batch] Processed ${outName}`);
          }
          if (fs.existsSync(yawOut)) {
            const yMeta = await sharp(yawOut).metadata();
            const interrupted = fs.statSync(yawOut).mtimeMs > fleetJsonMtime;
            const needsBrakeBackfill =
              dir === 'rear' && !rebuilt && !storedYawBrakeChecked && !yawHasBrakes;
            if (!rebuilt && !interrupted && !needsBrakeBackfill && prev) {
              if (baseCropChanged && storedYawCropWidth && resolvedBaseCropWidth) {
                changed = true;
                const widthScale = computeValidWidthScale(storedYawCropWidth, resolvedBaseCropWidth, outName, yawBrakesOut);
                if (widthScale !== null) {
                  recordYawState(yawKey, storedYawCropWidth, storedYawBrakeChecked);
                  list.push(stripAngleBuildFields({ ...prev, widthScale }));
                }
              } else {
                recordYawState(yawKey, storedYawCropWidth, storedYawBrakeChecked);
                list.push(stripAngleBuildFields(prev));
              }
              continue;
            }
            if ((interrupted || needsBrakeBackfill) && !rebuilt && rawYaw) {
              const yInfo = await chromaKeyAndTrim(rawYaw, null, targetW);
              yawCropWidth = yInfo.cropWidth;
            }
            if ((interrupted || needsBrakeBackfill) && !rebuilt && dir === 'rear') {
              yQuadResolved =
                !interrupted && prev?.plateQuad
                  ? prev.plateQuad
                  : await detectPlateQuad(yawOut, true, { mode: 'bbox' });
              const brakeRes = await extractBrakeOverlay(yawOut, yawBrakesOut, item.category === 'bus', yawDeg, yQuadResolved);
              yawBrakeChecked = true;
              yawHasBrakes = brakeRes.hasBrakes;
              if (!brakeRes.hasBrakes && fs.existsSync(yawBrakesOut)) {
                staleBrakesToDelete.set(yawBrakesOut, hashFile(yawBrakesOut));
              }
              changed = true;
            }
            if (interrupted) changed = true;
            // If yaw has a pre-resize cropWidth but the existing base entry lacked cropWidth, measure baseRaw in memory without overwriting baseOut
            if (yawCropWidth && !resolvedBaseCropWidth && baseRaw) {
              const baseInfo = await chromaKeyAndTrim(baseRaw, null, targetW);
              resolvedBaseCropWidth = baseInfo.cropWidth;
              if (dir === 'front') frontCropWidth = resolvedBaseCropWidth;
              else rearCropWidth = resolvedBaseCropWidth;
            }
            const yQuad =
              yQuadResolved ??
              (!(rebuilt || interrupted) && prev?.plateQuad
                ? prev.plateQuad
                : await detectPlateQuad(yawOut, dir === 'rear', { mode: 'bbox' }));
            let widthScale;
            if (yawCropWidth && resolvedBaseCropWidth) {
              widthScale = computeValidWidthScale(yawCropWidth, resolvedBaseCropWidth, outName, yawBrakesOut);
            } else if (!(rebuilt || interrupted) && typeof prev?.widthScale === 'number' && prev.widthScale > 0 && prev.widthScale <= 4) {
              widthScale = prev.widthScale;
            } else {
              if (yawCropWidth && !resolvedBaseCropWidth) {
                console.warn(`[batch] Warning: ${outName} missing base cropWidth; defaulting widthScale to 1`);
              }
              widthScale = computeValidWidthScale(yMeta.width, baseMeta.width, outName, yawBrakesOut);
            }
            if (widthScale === null) continue;
            recordYawState(yawKey, yawCropWidth, yawBrakeChecked);
            list.push({
              src: `/assets/vehicles/${outName}.webp`,
              ...(item.allowRecolor ? { paintMaskSrc: `/assets/vehicles/${outName}-mask.png` } : {}),
              ...(dir === 'rear' && yawHasBrakes
                ? { brakeOverlaySrc: `/assets/vehicles/${outName}-brakes.webp` }
                : {}),
              yawDeg,
              widthScale,
              width: yMeta.width,
              height: yMeta.height,
              plateQuad: yQuad,
            });
          }
        }
        return { list, changed };
      };

      const fMeta = await sharp(frontOut).metadata();
      const rMeta = await sharp(rearOut).metadata();
      const frontYawRes = await processYawList('front', frontRaw, frontOut, fMeta, frontCropWidth, storedFrontCropWidth, existing?.frontViews ?? []);
      const rearYawRes = await processYawList('rear', rearRaw, rearOut, rMeta, rearCropWidth, storedRearCropWidth, existing?.rearViews ?? []);

      if (
        existing &&
        !frontChanged &&
        !rearChanged &&
        !frontInterrupted &&
        !rearInterrupted &&
        !rearNeedsBrakeBackfill &&
        !frontYawRes.changed &&
        !rearYawRes.changed
      ) {
        // Preserve existing calibrated fleet.json entry (including manually tuned plateQuad values)
        processedCount++;
        continue;
      }

      const fQuad =
        !(frontChanged || frontInterrupted) && existing?.front?.plateQuad
          ? existing.front.plateQuad
          : await detectPlateQuad(frontOut, false, { mode: 'bbox' });
      const rQuad =
        rearQuadResolved ??
        (!(rearChanged || rearInterrupted) && existing?.rear?.plateQuad
          ? existing.rear.plateQuad
          : await detectPlateQuad(rearOut, true, { mode: 'bbox' }));
      const frontViews = frontYawRes.list;
      const rearViews = rearYawRes.list;

      const entry = {
        id: item.id,
        producer: 'batch-2d',
        makeModel: item.makeModel,
        category: item.category,
        isElectric: item.isElectric,
        isClassic: Boolean(item.isClassic),
        allowRecolor: item.allowRecolor,
        colors:
          Array.isArray(existing?.colors) && existing.colors.length > 0
            ? existing.colors
            : item.allowRecolor
              ? DEFAULT_COLORS
              : ['#f8fafc'],
        ukWeight: item.ukWeight,
        widthMetres: item.widthMetres,
        front: {
          src: `/assets/vehicles/${item.id}-front.webp`,
          ...(item.allowRecolor ? { paintMaskSrc: `/assets/vehicles/${item.id}-front-mask.png` } : {}),
          width: fMeta.width,
          height: fMeta.height,
          plateQuad: fQuad,
        },
        rear: {
          src: `/assets/vehicles/${item.id}-rear.webp`,
          ...(item.allowRecolor ? { paintMaskSrc: `/assets/vehicles/${item.id}-rear-mask.png` } : {}),
          ...(rearHasBrakes
            ? { brakeOverlaySrc: `/assets/vehicles/${item.id}-rear-brakes.webp` }
            : {}),
          width: rMeta.width,
          height: rMeta.height,
          plateQuad: rQuad,
        },
        ...(frontViews.length > 0 ? { frontViews } : {}),
        ...(rearViews.length > 0 ? { rearViews } : {}),
      };
      updatedEntries.set(item.id, entry);
      byId.set(item.id, entry);
      batchState[item.id] = {
        frontSha256: frontHash,
        rearSha256: rearHash,
        ...(frontCropWidth ? { frontCropWidth } : {}),
        ...(rearCropWidth ? { rearCropWidth } : {}),
        rearBrakeChecked,
        ...(Object.keys(nextYawState).length > 0 ? { yawViews: nextYawState } : {}),
      };
      processedCount++;
    }
  }

  if (updatedEntries.size === 0 && staleBrakesToDelete.size === 0) {
    console.log(`[batch] No changes detected (${processedCount} matched from roster); skipping rewrite.`);
    return;
  }

  // Re-read fleet.json and batch state immediately before writing so concurrent edits are preserved
  const latestFleet = fs.existsSync(FLEET_JSON_PATH)
    ? JSON.parse(fs.readFileSync(FLEET_JSON_PATH, 'utf8'))
    : [];
  const merged = new Map(latestFleet.map((v) => [v.id, v]));
  const latestBatchState = loadBatchState(BATCH_STATE_PATH);
  for (const [id, entry] of updatedEntries) {
    const current = merged.get(id);
    if (current && current.producer !== 'batch-2d') continue;
    merged.set(id, entry);
    if (batchState[id]) latestBatchState[id] = batchState[id];
  }
  const fleet = [...merged.values()];
  const tmpPath = `${FLEET_JSON_PATH}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(fleet, null, 2));
    fs.renameSync(tmpPath, FLEET_JSON_PATH);
    saveBatchState(BATCH_STATE_PATH, latestBatchState);
    const referencedBrakes = new Set();
    for (const v of fleet) {
      if (v.rear?.brakeOverlaySrc) {
        referencedBrakes.add(path.resolve('public', v.rear.brakeOverlaySrc.replace(/^\/+/, '')));
      }
      for (const y of v.rearViews ?? []) {
        if (y.brakeOverlaySrc) {
          referencedBrakes.add(path.resolve('public', y.brakeOverlaySrc.replace(/^\/+/, '')));
        }
      }
    }
    for (const [stalePath, expectedHash] of staleBrakesToDelete) {
      if (referencedBrakes.has(path.resolve(stalePath))) continue;
      if (fs.existsSync(stalePath) && hashFile(stalePath) === expectedHash) {
        try {
          fs.rmSync(stalePath, { force: true });
        } catch (err) {
          console.warn(`[batch] Warning: could not remove stale overlay ${stalePath}: ${err.message}`);
        }
      }
    }
  } finally {
    if (fs.existsSync(tmpPath)) fs.rmSync(tmpPath, { force: true });
  }
  console.log(`[batch] fleet.json updated: ${fleet.length} vehicles ready (${processedCount} matched from roster, ${updatedEntries.size} updated).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
