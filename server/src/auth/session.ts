import session from 'express-session';
import connectPgSimple from 'connect-pg-simple';
import type { RequestHandler } from 'express';
import { getPool } from '../db/pool.js';

declare module 'express-session' {
  interface SessionData {
    userId?: number;
  }
}

export function sessionMiddleware(): RequestHandler {
  const secret = process.env.SESSION_SECRET;
  if (!secret || (process.env.NODE_ENV === 'production' && secret.length < 32)) {
    throw new Error('SESSION_SECRET must be set (at least 32 characters in production).');
  }
  const PgStore = connectPgSimple(session);
  return session({
    store: new PgStore({ pool: getPool(), tableName: 'user_sessions', createTableIfMissing: false }),
    name: 'scopesync.sid',
    secret,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 1000 * 60 * 60 * 8,
    },
  });
}
