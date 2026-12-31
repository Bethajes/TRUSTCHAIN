import { defineConfig } from 'vitest/config';

// Integration tests import the compiled app from dist/, because Nest needs decorator metadata from tsc.
export default defineConfig({ test: { include: ['test/**/*.test.ts'], testTimeout: 60_000, hookTimeout: 90_000 } });
