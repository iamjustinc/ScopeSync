import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { sessionMiddleware } from './auth/session.js';
import { requireAppHeader, requireAuth } from './auth/middleware.js';
import { HttpError } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { projectsRouter } from './routes/projects.js';
import { projectRouter } from './routes/project.js';

export function createApp(opts: { staticDir?: string } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false }));
  app.use(express.json({ limit: '200kb' }));
  app.use('/api', sessionMiddleware(), requireAppHeader);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });
  app.use('/api/auth', authRouter);
  app.use('/api', requireAuth);
  app.use('/api/projects', projectsRouter);
  app.use('/api/projects/:projectCode', projectRouter);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.', 'not_found')));

  if (opts.staticDir && existsSync(opts.staticDir)) {
    app.use(express.static(opts.staticDir, { index: false }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(opts.staticDir!, 'index.html')));
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, fields: err.fields } });
      return;
    }
    const e = err as { type?: string; code?: string; message?: string };
    if (e?.type === 'entity.parse.failed') {
      res.status(400).json({ error: { code: 'bad_json', message: 'Malformed JSON body.' } });
      return;
    }
    // Unique-violation races (e.g. a concurrent duplicate) surface as a conflict, not a 500.
    if (e?.code === '23505') {
      res.status(409).json({ error: { code: 'conflict', message: 'That change was already recorded. Reload to see the latest state.' } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong. Nothing was saved.' } });
  });
  return app;
}
