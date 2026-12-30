import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { defineConfig } from 'astro/config';

const devOnlyReviewRoute = {
  name: 'dev-only-review-route',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command === 'dev') {
        injectRoute({
          pattern: '/review',
          entrypoint: './src/dev/review.astro',
        });
      }
    },
    'astro:build:done': ({ dir }) => {
      const outDir = fileURLToPath(dir);
      const candidatesDir = path.join(outDir, 'assets', 'vehicles', 'candidates');
      const candidatesJson = path.join(outDir, 'assets', 'vehicles', 'candidates.json');
      if (fs.existsSync(candidatesDir)) fs.rmSync(candidatesDir, { recursive: true, force: true });
      if (fs.existsSync(candidatesJson)) fs.rmSync(candidatesJson, { force: true });
    },
  },
};

export default defineConfig({
  output: 'static',
  integrations: [devOnlyReviewRoute],
  build: {
    assets: '_astro',
  },
  vite: {
    build: {
      target: 'es2022',
      chunkSizeWarningLimit: 600,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'three-vendor',
                test: /node_modules[\\/]three/,
              },
            ],
          },
        },
      },
    },
  },
});
