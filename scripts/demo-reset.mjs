// Rebuilds the demo database (DATABASE_URL) to the documented starting state.
// Nothing calls this automatically: it runs only when you type the command with --confirm.
//
//   npm run demo:reset -- --confirm
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set (copy .env.example to .env).');
  process.exit(2);
}
const shown = url.replace(/:[^:@/]+@/, ':***@');
if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to reset: NODE_ENV is production.');
  process.exit(2);
}
if (!process.argv.includes('--confirm')) {
  console.log(`This deletes EVERYTHING in ${shown}`);
  console.log('and reloads the fictional Acme CRM demo dataset (starting state for DEMO.md).');
  console.log('\nNothing was changed. To go ahead, run:\n\n  npm run demo:reset -- --confirm\n');
  process.exit(1);
}
console.log(`Resetting ${shown} ...`);
const res = spawnSync('node', ['--import', 'tsx', 'server/src/seed/run.ts', '--reset'], { stdio: 'inherit', env: process.env });
if (res.status !== 0) process.exit(res.status ?? 1);
console.log('Demo data is back at its starting state. Anyone signed in keeps working after a page reload and a new sign-in.');
