import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Test runner config for module unit/route-handler tests.
// Tests run in Node with no network and no real database.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
