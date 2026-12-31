import fs from 'node:fs';
import path from 'node:path';

const creditsPath = path.resolve('src/data/credits.json');
const docPath = path.resolve('docs/CREDITS.md');

const credits = JSON.parse(fs.readFileSync(creditsPath, 'utf8'));

const rows = credits
  .map(
    (c) =>
      `| ${c.vehicle} | [${c.sourceName}](${c.sourceUrl}) | [${c.author}](${c.authorUrl}) | ${c.license} |`
  )
  .join('\n');

const md = `# Asset Credits & Attributions

Traffic Cam Simulator uses open-licensed 3D vehicle models (baked into multi-yaw \`0° / 10° / 20°\` photorealistic 2.5D sprites via Blender 5.3) under **CC Attribution (CC-BY 4.0)** licences. Many models were curated via [pedrosoandre/carros](https://github.com/pedrosoandre/carros).

| Vehicle | Source Model | Author | Licence |
| :--- | :--- | :--- | :--- |
${rows}

## Typography

- **Barlow Condensed Bold (700):** SIL Open Font License 1.1 (\`public/fonts/OFL-BarlowCondensed.txt\`).
`;

fs.writeFileSync(docPath, md, 'utf8');
console.log(`[credits] Synced ${credits.length} attributions to ${docPath}`);
