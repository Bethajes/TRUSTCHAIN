import react from '@vitejs/plugin-react';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': join(import.meta.dirname, 'src') } },
  test: { environment: 'jsdom', include: ['src/**/*.test.{ts,tsx}'] },
});
