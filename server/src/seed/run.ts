import { closePool, getPool, one } from '../db/pool.js';
import { dropAll, migrate } from '../db/migrate.js';
import { seed, syncDemoCredentials } from './seed.js';

async function main() {
  const reset = process.argv.includes('--reset');
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Refusing to seed fictional demo data in production. Set ALLOW_DEMO_SEED=true to override.');
  }
  if (reset) await dropAll();
  await migrate();
  if (process.argv.includes('--sync-credentials')) {
    const { updated, missing } = await syncDemoCredentials();
    console.log(`Demo sign-in details updated in place for ${updated} accounts${missing.length ? ` (not present: ${missing.join(', ')})` : ''}. No other data was changed.`);
    return;
  }
  const existing = await one(getPool(), 'SELECT 1 FROM users LIMIT 1');
  if (existing) {
    console.log('Database already has data; nothing seeded. Use `npm run db:reset` to rebuild the demo dataset.');
    return;
  }
  const { users, password } = await seed();
  console.log(`Seeded ${users.length} fictional demo accounts (password: ${password}).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(closePool);
