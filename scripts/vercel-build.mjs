// Vercel build: produces .vercel/output (Build Output API v3).
//
//   static/            the Vite build, served by Vercel's CDN (Express never serves assets)
//   functions/api.func the whole Express API bundled into one Node function
//   config.json        routing: /api/* -> function, then real files, then the SPA fallback
//
// When DATABASE_URL is available at build time, pending SQL migrations are applied. Demo data
// is loaded only when SEED_DEMO_ON_DEPLOY=true AND the database is empty. Data is deleted only
// by the dated RESET_DEMO_ON_DEPLOY flag described below. Run locally with `npm run vercel-build` to inspect the output.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';

const run = (cmd, args, env = process.env) => {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

const OUT = '.vercel/output';
rmSync(OUT, { recursive: true, force: true });

// 1. frontend
run('npx', ['vite', 'build']);
mkdirSync(`${OUT}/static`, { recursive: true });
cpSync('dist/client', `${OUT}/static`, { recursive: true });

// 2. API function: one CommonJS file, no node_modules needed at runtime
const fn = `${OUT}/functions/api.func`;
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ['server/src/vercel.ts'],
  outfile: `${fn}/index.js`,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['pg-native', 'pg-cloudflare'],
  logLevel: 'warning',
});
writeFileSync(`${fn}/package.json`, JSON.stringify({ type: 'commonjs' }));
writeFileSync(
  `${fn}/.vc-config.json`,
  JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.js', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 30 }, null, 2),
);

// 3. routing
writeFileSync(
  `${OUT}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        // API first, so it can never be answered by the page fallback.
        { src: '^/api(?:/.*)?$', dest: '/api' },
        { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        { handle: 'filesystem' },
        // A missing asset is a real 404, not the app shell.
        { src: '^/assets/.*$', status: 404 },
        // Client-side routes (/login, /p/PRJ-001/requests/CR-005, ...) get the app shell.
        { src: '^/.*$', dest: '/index.html' },
      ],
    },
    null,
    2,
  ),
);

// 4. database (hosted only: needs the connection string in the build environment)
const dbUrl = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (process.env.VERCEL && dbUrl) {
  const env = { ...process.env, DATABASE_URL: dbUrl };
  console.log('Applying database migrations...');
  run('npx', ['tsx', 'server/src/db/migrate.ts'], env);
  // Explicit, self-expiring reset of the hosted demo data: only on a production deployment,
  // and only when RESET_DEMO_ON_DEPLOY is set to TODAY's date (UTC, YYYY-MM-DD). A value left
  // behind stops working the next day, so a forgotten flag cannot wipe data on a later deploy.
  const today = new Date().toISOString().slice(0, 10);
  const reset = process.env.RESET_DEMO_ON_DEPLOY;
  if (reset && reset === today && process.env.VERCEL_ENV === 'production') {
    console.log(`RESET_DEMO_ON_DEPLOY=${today}: deleting hosted demo data and reloading the starting dataset...`);
    run('npx', ['tsx', 'server/src/seed/run.ts', '--reset'], { ...env, ALLOW_DEMO_SEED: 'true' });
  } else if (reset) {
    console.log(`RESET_DEMO_ON_DEPLOY is set but ignored (needs today's UTC date ${today} on a production deployment). No data was deleted.`);
  }
  if (process.env.SEED_DEMO_ON_DEPLOY === 'true') {
    console.log('SEED_DEMO_ON_DEPLOY=true: loading demo data if the database is empty...');
    run('npx', ['tsx', 'server/src/seed/run.ts'], { ...env, ALLOW_DEMO_SEED: 'true' });
    // A demo database keeps its accounts on the current demo sign-in details (in place).
    run('npx', ['tsx', 'server/src/seed/run.ts', '--sync-credentials'], { ...env, ALLOW_DEMO_SEED: 'true' });
  }
} else if (process.env.VERCEL) {
  console.warn('DATABASE_URL is not set for this build: migrations were skipped and the API will answer 503 until it is configured.');
}
console.log(`Build output written to ${OUT} (static: ${existsSync(`${OUT}/static/index.html`) ? 'ok' : 'MISSING index.html'})`);
