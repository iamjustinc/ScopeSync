import path from 'node:path';
import { createApp } from './app.js';
import { migrate } from './db/migrate.js';

const port = Number(process.env.PORT ?? 3001);

await migrate();
// The built client (npm run build) is served from dist/client when present.
const app = createApp({ staticDir: process.env.STATIC_DIR ?? path.resolve(process.cwd(), 'dist/client') });
app.listen(port, () => {
  console.log(`ScopeSync API listening on http://localhost:${port}`);
});
