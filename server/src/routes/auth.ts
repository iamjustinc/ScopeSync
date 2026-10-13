import { Router } from 'express';
import { z } from 'zod';
import { getPool, one, query } from '../db/pool.js';
import { loadUser } from '../auth/middleware.js';
import { DUMMY_HASH, verifyPassword } from '../auth/passwords.js';
import { clearFailures, isThrottled, recordFailure } from '../auth/throttle.js';
import { demoPassword } from '../lib/demo.js';
import { HttpError, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validation.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = parse(loginSchema, req.body);
  const throttleKey = `${email}|${req.ip}`;
  if (isThrottled(throttleKey)) throw new HttpError(429, 'Too many failed attempts. Try again in a few minutes.', 'throttled');
  const row = await one<{ id: number; password_hash: string }>(getPool(), 'SELECT id, password_hash FROM users WHERE email = $1', [email]);
  // Compare against a dummy hash when the user is unknown to keep timing similar.
  const ok = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row || !ok) {
    recordFailure(throttleKey);
    throw unauthorized('Email or password is incorrect.');
  }
  clearFailures(throttleKey);
  await new Promise<void>((resolve, reject) => req.session.regenerate((err) => (err ? reject(err) : resolve())));
  req.session.userId = row.id;
  await new Promise<void>((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
  res.json({ user: await loadUser(row.id) });
});

authRouter.post('/logout', (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('scopesync.sid');
    res.json({ ok: true });
  });
});

authRouter.get('/me', async (req, res) => {
  const user = req.session.userId ? await loadUser(req.session.userId) : undefined;
  res.json({ user: user ?? null, demoMode: process.env.DEMO_MODE === 'true' });
});

/**
 * Demo convenience only: lists the seeded fictional accounts so a reviewer can pick one.
 * Selecting an account only fills the sign-in form; the normal password check still runs.
 */
authRouter.get('/demo-accounts', async (_req, res) => {
  if (process.env.DEMO_MODE !== 'true') {
    res.json({ accounts: [] });
    return;
  }
  const accounts = await query(
    getPool(),
    `SELECT u.email, u.name, u.title, o.name AS org,
            (SELECT string_agg(DISTINCT m.role, ',') FROM project_memberships m WHERE m.user_id = u.id) AS roles
       FROM users u JOIN organizations o ON o.id = u.organization_id
      WHERE u.email LIKE '%.example' ORDER BY o.kind DESC, u.name`,
  );
  res.json({ accounts, password: demoPassword() });
});
