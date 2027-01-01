import fs from 'node:fs';
import path from 'node:path';

const manifestArg = process.argv.find((a) => a.startsWith('--manifest='));
const MANIFEST_PATH = manifestArg
  ? path.resolve(manifestArg.slice('--manifest='.length))
  : path.resolve('tools/sprite-baker/phase2d-manifest.json');
const MODELS_DIR = path.resolve('tools/sprite-baker/models');
const BASE_URL = 'https://raw.githubusercontent.com/pedrosoandre/carros/main/assets';

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
fs.mkdirSync(MODELS_DIR, { recursive: true });

const offsetArg = process.argv.find((a) => a.startsWith('--offset='));
const limitArg = process.argv.find((a) => a.startsWith('--limit='));
const offset = offsetArg ? Number(offsetArg.slice('--offset='.length)) : 0;
const limit = limitArg ? Number(limitArg.slice('--limit='.length)) : manifest.length;
const slice = manifest.slice(offset, offset + limit);

let downloaded = 0;
let skipped = 0;
let failed = 0;

const queue = [...slice];
const concurrency = 6;

async function downloadOne(item) {
  const dst = path.join(MODELS_DIR, `${item.id}.glb`);
  if (fs.existsSync(dst) && fs.statSync(dst).size > 10_000) {
    skipped++;
    return;
  }
  const url = `${BASE_URL}/${item.file}`;
  const res = await fetch(url);
  if (!res.ok) {
    console.warn(`[fetch] FAILED ${item.id} (${res.status}): ${url}`);
    failed++;
    return;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dst, buf);
  downloaded++;
}

async function worker() {
  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) return;
    try {
      await downloadOne(item);
    } catch (err) {
      console.warn(`[fetch] ERROR ${item.id}: ${err.message}`);
      failed++;
    }
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, slice.length) }, () => worker()));
console.log(`[fetch] Done: ${downloaded} downloaded, ${skipped} already cached, ${failed} failed (slice ${offset}..${offset + slice.length})`);
