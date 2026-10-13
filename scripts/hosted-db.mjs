// Explicit maintenance of the HOSTED demo database (never the local one).
//
//   npm run hosted:db -- status              what is in it (counts only)
//   npm run hosted:db -- migrate             apply pending migrations
//   npm run hosted:db -- seed                load demo data if the database is empty
//   npm run hosted:db -- reset --confirm     delete everything and reload the demo data
//
// The connection string is read from HOSTED_DATABASE_URL in .env.hosted (git-ignored). It is
// never printed. The script refuses to run against localhost or against DATABASE_URL from .env.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';

const parseEnv = (file) =>
  Object.fromEntries(
    (existsSync(file) ? readFileSync(file, 'utf8') : '')
      .split('\n')
      .map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
      .filter(Boolean)
      .map((m) => [m[1], m[2].replace(/^["']|["']$/g, '')]),
  );
const hosted = parseEnv('.env.hosted');
const local = parseEnv('.env');
const url = process.env.HOSTED_DATABASE_URL || hosted.HOSTED_DATABASE_URL || hosted.DATABASE_URL_UNPOOLED || hosted.DATABASE_URL;
const [action, ...flags] = process.argv.slice(2);

const fail = (msg) => {
  console.error(msg);
  process.exit(2);
};
if (!['status', 'migrate', 'seed', 'reset'].includes(action)) fail('Usage: npm run hosted:db -- <status|migrate|seed|reset --confirm>');
if (!url) fail('No hosted connection string. Create .env.hosted with one line:\n\n  HOSTED_DATABASE_URL=<the hosted Postgres connection string>\n');
let host;
try {
  host = new URL(url).hostname;
} catch {
  fail('HOSTED_DATABASE_URL is not a valid connection string.');
}
if (['localhost', '127.0.0.1', '::1', ''].includes(host)) fail('Refusing: HOSTED_DATABASE_URL points at this computer. This command is only for the hosted database.');
if (local.DATABASE_URL && url === local.DATABASE_URL) fail('Refusing: HOSTED_DATABASE_URL is the same as the local DATABASE_URL.');
console.log(`Hosted database host: ${host}`); // host only; never the credentials

const env = { ...process.env, DATABASE_URL: url, ALLOW_DEMO_SEED: 'true', NODE_ENV: 'development' };
const run = (args) => {
  const r = spawnSync('node', ['--import', 'tsx', ...args], { stdio: 'inherit', env });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

if (action === 'status') {
  const pool = new pg.Pool({ connectionString: url, max: 1 });
  try {
    const t = await pool.query(`SELECT to_regclass('public.users') AS users`);
    if (!t.rows[0].users) console.log('No ScopeSync tables yet. Run: npm run hosted:db -- migrate');
    else {
      const q = async (s) => Number((await pool.query(s)).rows[0].n);
      console.log({
        users: await q('SELECT COUNT(*) n FROM users'),
        projects: await q('SELECT COUNT(*) n FROM projects'),
        requests: await q('SELECT COUNT(*) n FROM client_requests'),
        requirementVersions: await q('SELECT COUNT(*) n FROM requirement_versions'),
        scopeChanges: await q('SELECT COUNT(*) n FROM scope_changes'),
        sessions: await q('SELECT COUNT(*) n FROM user_sessions'),
      });
    }
  } finally {
    await pool.end();
  }
} else if (action === 'migrate') run(['server/src/db/migrate.ts']);
else if (action === 'seed') run(['server/src/seed/run.ts']);
else if (action === 'reset') {
  if (!flags.includes('--confirm')) {
    console.log(`This deletes EVERYTHING in the hosted database on ${host} and reloads the demo dataset.`);
    console.log('Nothing was changed. To go ahead:\n\n  npm run hosted:db -- reset --confirm\n');
    process.exit(1);
  }
  run(['server/src/seed/run.ts', '--reset']);
  console.log('Hosted demo data is back at its starting state.');
}
