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
      chunkSizeWarningLimit: 700,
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
