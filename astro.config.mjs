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
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) {
              return 'three-vendor';
            }
          },
        },
      },
    },
  },
});
