import path from 'node:path';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';

const port = Number(process.env.PORT ?? 3001);

try {
  await migrate();
} catch (err) {
  const e = err as { code?: string; message?: string };
  if (e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND') {
    // The usual cause locally: the database has not been started yet.
    console.error(`\nScopeSync cannot reach its database (${e.message}).`);
    console.error('Start the database first (see "Before the demo" in DEMO.md), then run this command again.\n');
    process.exit(1);
  }
  throw err;
}
// The built client (npm run build) is served from dist/client when present.
const app = createApp({ staticDir: process.env.STATIC_DIR ?? path.resolve(process.cwd(), 'dist/client') });
app.listen(port, () => {
  console.log(`ScopeSync API listening on http://localhost:${port}`);
});
