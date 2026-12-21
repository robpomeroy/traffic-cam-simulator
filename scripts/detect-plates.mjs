import path from 'node:path';
import sharp from 'sharp';

const DIR = path.resolve('public/assets/vehicles');

async function detectPlateQuad(file, isRear) {
  const { data, info } = await sharp(path.join(DIR, file))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  const mask = new Uint8Array(width * height);

  for (let y = Math.floor(height * 0.45); y < Math.floor(height * 0.96); y++) {
    const xStart = Math.floor(width * 0.25);
    const xEnd = Math.floor(width * 0.75);
    for (let x = xStart; x < xEnd; x++) {
      const idx = y * width + x;
      const o = idx * channels;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      const a = data[o + 3];
      if (a < 200) continue;

      if (isRear) {
        // Yellow plate
        if (r > 165 && g > 130 && b < 95 && r - b > 80) {
          mask[idx] = 1;
        }
      } else {
        // Bright neutral white/light-grey plate
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (minC > 195 && maxC - minC < 18) {
          mask[idx] = 1;
        }
      }
    }
  }

  // Find largest connected component
  const visited = new Uint8Array(width * height);
  let bestPixels = [];

  for (let y = Math.floor(height * 0.45); y < Math.floor(height * 0.96); y++) {
    for (let x = Math.floor(width * 0.25); x < Math.floor(width * 0.75); x++) {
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
      if (comp.length > bestPixels.length) {
        bestPixels = comp;
      }
    }
  }

  if (bestPixels.length < 100) {
    return null;
  }

  // Estimate 4 corners using (x+y) and (x-y) extrema!
  let minSum = Infinity, maxSum = -Infinity, minDiff = Infinity, maxDiff = -Infinity;
  let tl = [0, 0], br = [0, 0], bl = [0, 0], tr = [0, 0];

  for (const idx of bestPixels) {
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
    file,
    pixelCount: bestPixels.length,
    quad: {
      tl: norm(tl),
      tr: norm(tr),
      br: norm(br),
      bl: norm(bl),
    },
  };
}

async function main() {
  const files = [
    ['hatchback-front.webp', false],
    ['hatchback-rear.webp', true],
    ['suv-front.webp', false],
    ['suv-rear.webp', true],
    ['van-front.webp', false],
    ['van-rear.webp', true],
    ['ev-front.webp', false],
    ['ev-rear.webp', true],
    ['bus-front.webp', false],
    ['bus-rear.webp', true],
  ];

  for (const [f, isRear] of files) {
    const res = await detectPlateQuad(f, isRear);
    console.log(JSON.stringify(res));
  }
}

main();
