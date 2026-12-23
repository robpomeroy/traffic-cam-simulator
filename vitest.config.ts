import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/engine/**/*.ts'],
      exclude: ['src/engine/types.ts', 'src/engine/plate/types.ts'],
    },
  },
});
