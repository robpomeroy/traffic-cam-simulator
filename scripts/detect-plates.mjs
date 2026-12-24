import path from 'node:path';
import { detectPlateQuad } from './lib/imageProcessing.mjs';

const DIR = path.resolve('public/assets/vehicles');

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
    const res = await detectPlateQuad(path.join(DIR, f), isRear, { mode: 'corners' });
    console.log(JSON.stringify(res ? { file: f, ...res } : null));
  }
}

main();
