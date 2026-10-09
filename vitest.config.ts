import { defineConfig } from 'vitest/config';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // All files share one test database.
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
      SESSION_SECRET: 'test-session-secret-test-session-secret',
      DEMO_MODE: 'true',
      SEED_PASSWORD: 'scopesync-demo',
      NODE_ENV: 'test',
    },
  },
});
