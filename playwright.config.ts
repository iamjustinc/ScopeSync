import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Pick up E2E_DATABASE_URL from the local .env when present.
if (existsSync('.env')) process.loadEnvFile('.env');

const DB = process.env.E2E_DATABASE_URL ?? 'postgres://scopesync:scopesync_dev@localhost:5432/scopesync_e2e';
const env = {
  DATABASE_URL: DB,
  SESSION_SECRET: 'e2e-session-secret-e2e-session-secret',
  PORT: '3101',
  DEMO_MODE: 'true',
  SEED_PASSWORD: 'scopesync-demo',
};

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:3101',
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
    trace: 'retain-on-failure',
  },
  webServer: {
    // Fresh demo dataset, then the production build (API + built client on one port).
    // E2E_TARGET=vercel runs the same tests against the Vercel build output instead.
    command:
      process.env.E2E_TARGET === 'vercel'
        ? 'npm run vercel-build && node --import tsx server/src/seed/run.ts --reset && node scripts/vercel-local.mjs'
        : 'npm run build && node --import tsx server/src/seed/run.ts --reset && node dist/server/server/src/index.js',
    url: 'http://localhost:3101/api/health',
    env,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
