import request from 'supertest';
import type { Express } from 'express';
import { getPool, one, query } from '../server/src/db/pool.js';
import { migrate } from '../server/src/db/migrate.js';
import { seed } from '../server/src/seed/seed.js';
import { createApp } from '../server/src/app.js';

let app: Express | null = null;
let migrated = false;

export function getApp(): Express {
  if (!app) app = createApp();
  return app;
}

/** Wipes every table and rebuilds the coherent demo dataset. */
export async function resetDb() {
  if (!process.env.DATABASE_URL?.includes('test')) throw new Error('Refusing to reset a non-test database.');
  if (!migrated) {
    await getPool().query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await migrate();
    migrated = true;
  }
  const tables = await query<{ tablename: string }>(
    getPool(),
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'`,
  );
  await getPool().query(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  await seed();
}

export const EMAIL = {
  maya: 'maya.chen@northbridge.example',
  jonas: 'jonas.weber@northbridge.example',
  daniel: 'daniel.ortiz@northbridge.example',
  sam: 'sam.rivera@northbridge.example',
  tom: 'tom.becker@northbridge.example',
  priya: 'priya.nair@acme.example',
  laura: 'laura.kim@acme.example',
  marcus: 'marcus.lee@acme.example',
  ravi: 'ravi.patel@kestrel.example',
  grace: 'grace.holt@borealis.example',
} as const;
export type Who = keyof typeof EMAIL;

export interface Client {
  get(path: string): request.Test;
  post(path: string, body?: object): request.Test;
  put(path: string, body?: object): request.Test;
  patch(path: string, body?: object): request.Test;
  del(path: string): request.Test;
}

/** A logged-in supertest agent that sends the app header required for mutations. */
export async function login(who: Who): Promise<Client> {
  const agent = request.agent(getApp());
  const res = await agent
    .post('/api/auth/login')
    .set('X-Requested-With', 'ScopeSync')
    .send({ email: EMAIL[who], password: 'scopesync-demo' });
  if (res.status !== 200) throw new Error(`login failed for ${who}: ${res.status} ${JSON.stringify(res.body)}`);
  const h = (t: request.Test) => t.set('X-Requested-With', 'ScopeSync');
  return {
    get: (p) => agent.get(p),
    post: (p, b) => h(agent.post(p)).send(b ?? {}),
    put: (p, b) => h(agent.put(p)).send(b ?? {}),
    patch: (p, b) => h(agent.patch(p)).send(b ?? {}),
    del: (p) => h(agent.delete(p)),
  };
}

export const P1 = '/api/projects/PRJ-001';

export async function currentVersion(projectCode: string, reqSeq: number) {
  return (await one<{ v: string; title: string; description: string }>(
    getPool(),
    `SELECT v.major || '.' || v.minor AS v, v.title, v.description FROM requirements r
       JOIN projects p ON p.id = r.project_id JOIN requirement_versions v ON v.id = r.current_version_id
      WHERE p.code = $1 AND r.seq = $2`,
    [projectCode, reqSeq],
  ))!;
}

export async function count(sql: string, params: unknown[] = []) {
  return (await one<{ n: number }>(getPool(), `SELECT COUNT(*)::int AS n FROM ${sql}`, params))!.n;
}

/** Snapshot of everything that constitutes approved scope for PRJ-001. */
export async function scopeSnapshot() {
  return query(
    getPool(),
    `SELECT 'R' || r.seq AS k, r.status, r.current_version_id::text AS v FROM requirements r WHERE r.project_id = 1
     UNION ALL SELECT 'D' || d.seq, d.status, d.due_date::text FROM deliverables d WHERE d.project_id = 1
     UNION ALL SELECT 'versions', '', COUNT(*)::text FROM requirement_versions
     UNION ALL SELECT 'changes', '', COUNT(*)::text FROM scope_changes
     ORDER BY 1`,
  );
}
