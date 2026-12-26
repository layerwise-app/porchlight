import { defineConfig } from 'vitest/config';

// `pnpm test` runs the tests. `pnpm measure` runs tests/cost.measure.ts.
export default defineConfig(({ mode }) => ({
  resolve: { tsconfigPaths: true },
  test: {
    include: [mode === 'measure' ? 'tests/*.measure.ts' : 'tests/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000
  }
}));
