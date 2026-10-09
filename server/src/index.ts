import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3001);

await migrate();
// In production the built client lives in dist/client.
const app = createApp({ staticDir: path.resolve(here, '../../../client') });
app.listen(port, () => {
  console.log(`ScopeSync API listening on http://localhost:${port}`);
});
