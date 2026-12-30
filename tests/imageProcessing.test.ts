import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import {
  chromaKeyAndTrim,
  detectPlateQuad,
  extractBrakeOverlay,
  extractPaintMask,
  findLatestArtifact,
} from '../scripts/lib/imageProcessing.mjs';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tcs-img-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

async function writeRawPng(
  filePath: string,
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number, number]
): Promise<void> {
  const buf = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const o = (y * width + x) * 4;
      buf[o] = r;
      buf[o + 1] = g;
      buf[o + 2] = b;
      buf[o + 3] = a;
    }
  }
  await sharp(buf, { raw: { width, height, channels: 4 } }).png().toFile(filePath);
}

describe('scripts/lib/imageProcessing.mjs', () => {
  it('findLatestArtifact returns the newest matching jpg/png or null', () => {
    const dir = makeTempDir();
    expect(findLatestArtifact(path.join(dir, 'missing'), 'car')).toBeNull();
    expect(findLatestArtifact(dir, 'car')).toBeNull();

    fs.writeFileSync(path.join(dir, 'car_01.png'), 'a');
    fs.writeFileSync(path.join(dir, 'car_02.jpg'), 'b');
    fs.writeFileSync(path.join(dir, 'car_03.txt'), 'c');
    fs.writeFileSync(path.join(dir, 'van_01.png'), 'd');

    expect(findLatestArtifact(dir, 'car')).toBe(path.join(dir, 'car_02.jpg'));

    fs.writeFileSync(path.join(dir, 'car_20.png'), 'yaw');
    expect(findLatestArtifact(dir, 'car', /_(10|20)\.(jpg|png)$/i)).toBe(
      path.join(dir, 'car_02.jpg')
    );
  });

  it('chromaKeyAndTrim removes border magenta, trims, and preserves interior red', async () => {
    const dir = makeTempDir();
    const src = path.join(dir, 'raw.png');
    const out = path.join(dir, 'out.webp');

    await writeRawPng(src, 40, 40, (x, y) => {
      if (x >= 10 && x < 30 && y >= 10 && y < 30) {
        // Interior bright red taillight should survive flood fill
        if (x >= 12 && x < 16 && y >= 18 && y < 22) return [220, 20, 20, 255];
        return [180, 180, 185, 255];
      }
      // Magenta background
      return [255, 0, 255, 255];
    });

    const meta = await chromaKeyAndTrim(src, out, 20);
    expect(meta.width).toBe(20);
    expect(meta.cropWidth).toBe(20);
    expect(fs.existsSync(out)).toBe(true);

    const measured = await chromaKeyAndTrim(src, null, 10);
    expect(measured.cropWidth).toBe(20);
  });

  it('extractBrakeOverlay writes taillight glow overlay for car and bus', async () => {
    const dir = makeTempDir();
    const carSrc = path.join(dir, 'car.png');
    const carOut = path.join(dir, 'car-brakes.webp');
    const busOut = path.join(dir, 'bus-brakes.webp');

    await writeRawPng(carSrc, 100, 100, (x, y) => {
      if (x >= 10 && x < 22 && y >= 45 && y < 55) return [230, 30, 30, 255];
      if (x >= 78 && x < 90 && y >= 82 && y < 90) return [230, 30, 30, 255];
      return [190, 190, 190, 255];
    });

    const carRes = await extractBrakeOverlay(carSrc, carOut, false);
    const busRes = await extractBrakeOverlay(carSrc, busOut, true);
    expect(carRes.hasBrakes).toBe(true);
    expect(busRes.hasBrakes).toBe(true);
    expect(fs.existsSync(carOut)).toBe(true);
    expect(fs.existsSync(busOut)).toBe(true);

    // No red pixels -> skips writing empty overlay file
    const greySrc = path.join(dir, 'grey.png');
    const greyOut = path.join(dir, 'grey-brakes.webp');
    await writeRawPng(greySrc, 40, 40, () => [180, 180, 180, 255]);
    const greyRes = await extractBrakeOverlay(greySrc, greyOut, false);
    expect(greyRes.hasBrakes).toBe(false);
    expect(fs.existsSync(greyOut)).toBe(false);

    // Angled rear sprite (yawDeg > 0) keeps inner red taillights inside 0.32..0.68
    const angledSrc = path.join(dir, 'angled.png');
    const angledOut = path.join(dir, 'angled-brakes.webp');
    await writeRawPng(angledSrc, 100, 100, (x, y) => {
      if (x >= 44 && x < 56 && y >= 45 && y < 55) return [230, 30, 30, 255];
      return [190, 190, 190, 255];
    });
    expect((await extractBrakeOverlay(angledSrc, angledOut, false, 0)).hasBrakes).toBe(false);
    expect((await extractBrakeOverlay(angledSrc, angledOut, false, 20)).hasBrakes).toBe(true);

    // When plateQuad is provided on an angled sprite, red pixels inside the plate region are excluded
    const plateQuad = {
      tl: [0.42, 0.44] as [number, number],
      tr: [0.58, 0.44] as [number, number],
      br: [0.58, 0.56] as [number, number],
      bl: [0.42, 0.56] as [number, number],
    };
    expect((await extractBrakeOverlay(angledSrc, angledOut, false, 20, plateQuad)).hasBrakes).toBe(false);

    // Red taillight pixels ABOVE the plate at the same x coordinates are preserved (2D quad exclusion)
    const highTailSrc = path.join(dir, 'high-tail.png');
    const highTailOut = path.join(dir, 'high-tail-brakes.webp');
    await writeRawPng(highTailSrc, 100, 100, (x, y) => {
      if (x >= 44 && x < 56 && y >= 32 && y < 40) return [230, 30, 30, 255];
      return [190, 190, 190, 255];
    });
    expect((await extractBrakeOverlay(highTailSrc, highTailOut, false, 20, plateQuad)).hasBrakes).toBe(true);

    // Bus plateQuad exclusion: red pixels inside a bus's plateQuad are excluded too
    const busPlateQuad = {
      tl: [0.75, 0.81] as [number, number],
      tr: [0.92, 0.81] as [number, number],
      br: [0.92, 0.91] as [number, number],
      bl: [0.75, 0.91] as [number, number],
    };
    const busOnlyRedSrc = path.join(dir, 'bus-plate-red.png');
    const busOnlyRedOut = path.join(dir, 'bus-plate-red-brakes.webp');
    await writeRawPng(busOnlyRedSrc, 100, 100, (x, y) => {
      if (x >= 78 && x < 90 && y >= 82 && y < 90) return [230, 30, 30, 255];
      return [190, 190, 190, 255];
    });
    expect((await extractBrakeOverlay(busOnlyRedSrc, busOnlyRedOut, true, 0, busPlateQuad)).hasBrakes).toBe(false);

    // Non-bus red-body guard: >10% qualifying red opaque pixels skips writing a full-body glow
    const redBodySrc = path.join(dir, 'red-van.png');
    const redBodyOut = path.join(dir, 'red-van-brakes.webp');
    await writeRawPng(redBodySrc, 100, 100, (x, y) => {
      if (x >= 10 && x < 90 && y >= 35 && y < 65) return [220, 20, 20, 255];
      return [190, 190, 190, 255];
    });
    expect((await extractBrakeOverlay(redBodySrc, redBodyOut, false, 0, null)).hasBrakes).toBe(false);
    expect(fs.existsSync(redBodyOut)).toBe(false);
  });

  it('extractPaintMask keeps large neutral metallic body components', async () => {
    const dir = makeTempDir();
    const src = path.join(dir, 'silver.png');
    const maskOut = path.join(dir, 'mask.png');

    await writeRawPng(src, 100, 100, (x, y) => {
      if (x >= 15 && x < 85 && y >= 45 && y < 95) return [185, 185, 188, 255];
      return [40, 45, 55, 255];
    });

    await extractPaintMask(src, maskOut);
    const { data, info } = await sharp(maskOut).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    // Center of body band should be white (masked in)
    const centerO = (70 * info.width + 50) * info.channels;
    expect(data[centerO + 3]).toBe(255);
    // Dark corner should be transparent
    expect(data[3]).toBe(0);
  });

  it('detectPlateQuad supports both bbox and corners modes', async () => {
    const dir = makeTempDir();
    const rearSrc = path.join(dir, 'rear.png');
    const frontSrc = path.join(dir, 'front.png');
    const blankSrc = path.join(dir, 'blank.png');

    await writeRawPng(rearSrc, 200, 200, (x, y) => {
      if (x >= 70 && x < 130 && y >= 130 && y < 146) return [245, 210, 20, 255];
      return [80, 80, 85, 255];
    });
    await writeRawPng(frontSrc, 200, 200, (x, y) => {
      if (x >= 70 && x < 130 && y >= 140 && y < 156) return [240, 240, 240, 255];
      return [80, 80, 85, 255];
    });
    await writeRawPng(blankSrc, 100, 100, () => [80, 80, 85, 255]);

    const rearBbox = await detectPlateQuad(rearSrc, true, { mode: 'bbox' });
    expect(rearBbox).not.toBeNull();
    expect(rearBbox!.tl![0]).toBeCloseTo(0.35, 2);

    const frontCorners = await detectPlateQuad(frontSrc, false, { mode: 'corners' });
    expect(frontCorners).not.toBeNull();
    expect(frontCorners!.pixelCount).toBeGreaterThan(400);

    expect(await detectPlateQuad(blankSrc, true, { mode: 'corners' })).toBeNull();
    // bbox fallback when no plate found
    expect(await detectPlateQuad(blankSrc, true, { mode: 'bbox' })).toEqual({
      tl: [0.34, 0.54],
      tr: [0.66, 0.54],
      br: [0.66, 0.62],
      bl: [0.34, 0.62],
    });
  });
});
