import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/long/**/*.test.ts'],
    testTimeout: 15 * 60 * 1000, // ms
    hookTimeout: 15 * 60 * 1000, // ms
    pool: 'threads',
  },
});
