import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    // Long-running suites (balance bots etc.) run via `npm run test:long`.
    exclude: ['**/node_modules/**', 'tests/**/long/**'],
  },
});
