import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/engine/**/*.ts', 'src/client/settingsStore.ts'],
      exclude: ['src/engine/types.ts', 'src/engine/plate/types.ts'],
      thresholds: {
        lines: 70,
        statements: 70,
        functions: 85,
        branches: 80,
      },
    },
  },
});
