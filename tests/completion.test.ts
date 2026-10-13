import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closePool } from '../server/src/db/pool.js';
import { count, login, P1, resetDb } from './helpers';

beforeEach(resetDb);
afterAll(closePool);

describe('request submission is idempotent', () => {
  const body = { requestedChange: 'Add a renewal date field to accounts.', reason: 'Renewals are tracked in a spreadsheet today.' };

  it('returns the existing request for an identical resubmission instead of creating another', async () => {
    const priya = await login('priya');
    const before = await count('client_requests WHERE project_id = 1');
    const first = await priya.post(`${P1}/requests`, body);
    const again = await priya.post(`${P1}/requests`, body);
    expect(first.status).toBe(201);
    expect(first.body.duplicate).toBe(false);
    expect(again.body).toMatchObject({ key: first.body.key, duplicate: true });
    expect(await count('client_requests WHERE project_id = 1')).toBe(before + 1);
    expect(await count(`audit_events WHERE action = 'request.submitted' AND entity_key = $1`, [first.body.key])).toBe(1);
  });

  it('creates one request when the same submission arrives twice at once', async () => {
    const priya = await login('priya');
    const before = await count('client_requests WHERE project_id = 1');
    const results = await Promise.all([priya.post(`${P1}/requests`, body), priya.post(`${P1}/requests`, body), priya.post(`${P1}/requests`, body)]);
    expect(new Set(results.map((r) => r.body.key)).size).toBe(1);
    expect(await count('client_requests WHERE project_id = 1')).toBe(before + 1);
  });

  it('still creates separate requests for different text, a different person, or after the first one moved on', async () => {
    const priya = await login('priya');
    const laura = await login('laura');
    const maya = await login('maya');
    const a = await priya.post(`${P1}/requests`, body);
    const b = await priya.post(`${P1}/requests`, { ...body, reason: 'A different reason.' });
    const c = await laura.post(`${P1}/requests`, body);
    expect(new Set([a.body.key, b.body.key, c.body.key]).size).toBe(3);
    // once the manager has acted on it, the same text is a new request, not a retry
    await maya.post(`${P1}/requests/${a.body.key}/decision`, { outcome: 'clarify', reason: 'Which accounts?' });
    const d = await priya.post(`${P1}/requests`, body);
    expect(d.body.duplicate).toBe(false);
    expect(d.body.key).not.toBe(a.body.key);
  });
});

describe('affected work follows an approved change', () => {
  it('shows the proposal on the task while awaiting, and the applied change and new version afterwards', async () => {
    const [daniel, priya, laura] = await Promise.all([login('daniel'), login('priya'), login('laura')]);
    const task = async () => (await daniel.get(`${P1}/tasks`)).body.tasks.find((t: any) => t.key === 'T-006');

    const before = await task();
    expect(before.requirementKey).toBe('REQ-005');
    expect(before.requirementVersion).toBe('v1.1');
    expect(before.affectedBy).toEqual([{ requestKey: 'CR-005', scopeChangeKey: null, effectiveAt: null, state: 'awaiting' }]);

    const cycle = (await priya.get(`${P1}/requests/CR-005`)).body.openCycle;
    await priya.post(`${P1}/requests/CR-005/approval`, { decisionId: cycle.id, response: 'approved' });
    expect((await task()).affectedBy[0].state).toBe('awaiting'); // 1 of 2: nothing applied
    expect((await task()).requirementVersion).toBe('v1.1');
    await laura.post(`${P1}/requests/CR-005/approval`, { decisionId: cycle.id, response: 'approved' });

    const after = await task();
    expect(after.affectedBy).toHaveLength(1);
    expect(after.affectedBy[0]).toMatchObject({ requestKey: 'CR-005', scopeChangeKey: 'SC-003', state: 'applied' });
    expect(after.requirementVersion).toBe('v1.2');
    expect(after.requirementChangedSinceUpdate).toBe(true);
    // unrelated tasks are untouched
    const other = (await daniel.get(`${P1}/tasks`)).body.tasks.find((t: any) => t.key === 'T-001');
    expect(other.affectedBy).toEqual([]);
    expect(other.requirementChangedSinceUpdate).toBe(false);
  });

  it('drops the link when the proposal is declined', async () => {
    const [daniel, priya] = await Promise.all([login('daniel'), login('priya')]);
    const cycle = (await priya.get(`${P1}/requests/CR-005`)).body.openCycle;
    await priya.post(`${P1}/requests/CR-005/approval`, { decisionId: cycle.id, response: 'declined', comment: 'Not this quarter.' });
    const t = (await daniel.get(`${P1}/tasks`)).body.tasks.find((x: any) => x.key === 'T-006');
    expect(t.affectedBy).toEqual([]);
    expect(t.requirementVersion).toBe('v1.1');
  });
});

describe('date rules', () => {
  it('refuses a go-live date before the start date when creating or editing a project', async () => {
    const maya = await login('maya');
    const acme = (await maya.get('/api/projects/new/options')).body.clientOrganizations.find((o: any) => o.name === 'Acme Corporation');
    const projects = await count('projects');
    const create = await maya.post('/api/projects', { name: 'Dates', clientOrgId: acme.id, startDate: '2026-12-01', goLiveDate: '2026-11-01' });
    expect(create.status).toBe(400);
    expect(create.body.error.fields.goLiveDate).toBeTruthy();
    expect(await count('projects')).toBe(projects);

    // PRJ-001 starts Aug 3, 2026: moving go-live before it, or the start after go-live, is refused
    expect((await maya.patch(P1, { goLiveDate: '2026-08-01' })).status).toBe(400);
    expect((await maya.patch(P1, { startDate: '2027-01-01' })).status).toBe(400);
    expect((await maya.patch(P1, { goLiveDate: '2026-12-18' })).status).toBe(200);
    expect((await maya.get(P1)).body.project.goLiveDate).toBe('2026-12-18');
  });

  it('refuses a report cutoff in the future instead of relabelling the current state', async () => {
    const maya = await login('maya');
    const res = await maya.get(`${P1}/report?from=2026-09-01&to=2026-09-30&asOf=2999-01-01`);
    expect(res.status).toBe(400);
    expect(res.body.error.fields.asOf).toBeTruthy();
    const today = new Date().toISOString().slice(0, 10);
    expect((await maya.get(`${P1}/report?from=2026-09-01&to=2026-09-30&asOf=${today}`)).status).toBe(200);
  });
});

describe('demo sign-in details', () => {
  it('seeds the simple demo identities, each a separate account with its own role', async () => {
    const who = { maya: 'manager', priya: 'client', laura: 'client', daniel: 'specialist' } as const;
    for (const [k, role] of Object.entries(who)) {
      const s = await login(k as keyof typeof who);
      expect((await s.get(P1)).body.role).toBe(role);
    }
    expect(await count(`users WHERE email = 'test@gmail.com'`)).toBe(1);
    expect(await count(`users WHERE is_demo AND email LIKE 'test%@gmail.com'`)).toBe(await count('users'));
    expect(await count(`users WHERE email LIKE '%.example'`)).toBe(0);
  });

  it('updates an existing database in place: same ids, memberships and history, new sign-in', async () => {
    const { getPool, query } = await import('../server/src/db/pool.js');
    const { syncDemoCredentials } = await import('../server/src/seed/seed.js');
    const { default: request } = await import('supertest');
    const { getApp } = await import('./helpers');
    // put two accounts back on their previous details, as an older demo database would have them
    await getPool().query(`UPDATE users SET email = 'maya.chen@northbridge.example', password_hash = 'x', is_demo = false WHERE email = 'test@gmail.com'`);
    await getPool().query(`UPDATE users SET email = 'priya.nair@acme.example', password_hash = 'x' WHERE email = 'test+priya@gmail.com'`);
    const snap = () => query(getPool(), `SELECT (SELECT json_agg(u ORDER BY id) FROM (SELECT id, name, organization_id, org_role FROM users) u) AS users,
      (SELECT COUNT(*) FROM project_memberships) AS m, (SELECT COUNT(*) FROM client_approvals) AS a,
      (SELECT COUNT(*) FROM requirement_versions) AS v, (SELECT COUNT(*) FROM audit_events) AS e, (SELECT COUNT(*) FROM client_requests) AS r`);
    const before = JSON.stringify(await snap());

    const res = await syncDemoCredentials();
    expect(res).toEqual({ updated: await count('users'), missing: [] });
    expect(JSON.stringify(await snap())).toBe(before);
    expect((await syncDemoCredentials()).updated).toBe(await count('users')); // repeatable

    const post = (email: string, password: string) => request(getApp()).post('/api/auth/login').set('X-Requested-With', 'ScopeSync').send({ email, password });
    expect((await post('test@gmail.com', 'password')).status).toBe(200);
    expect((await post('maya.chen@northbridge.example', 'password')).status).toBe(401); // old address no longer signs in
    expect((await post('test@gmail.com', 'wrong')).status).toBe(401);
    const priya = await login('priya');
    expect((await priya.get(`${P1}/requests/CR-005`)).body.viewer.canRespond).toBe(true); // still a designated approver
  });
});
