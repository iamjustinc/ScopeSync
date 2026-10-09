import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closePool, getPool, one } from '../server/src/db/pool.js';
import { getApp, login, P1, resetDb } from './helpers.js';

// These tests only read or are rejected, so one seed is enough.
beforeAll(resetDb);
afterAll(closePool);

const id = async (table: string, where: string) => (await one(getPool(), `SELECT id FROM ${table} WHERE ${where}`)).id;

describe('authentication', () => {
  it('rejects unauthenticated access and bad passwords', async () => {
    expect((await request(getApp()).get('/api/projects')).status).toBe(401);
    const bad = await request(getApp())
      .post('/api/auth/login')
      .set('X-Requested-With', 'ScopeSync')
      .send({ email: 'maya.chen@northbridge.example', password: 'wrong' });
    expect(bad.status).toBe(401);
  });

  it('requires the app header on mutations (CSRF guard)', async () => {
    const res = await request(getApp()).post('/api/auth/login').send({ email: 'maya.chen@northbridge.example', password: 'scopesync-demo' });
    expect(res.status).toBe(403);
  });

  it('logs in, reports the user, and logs out', async () => {
    const agent = request.agent(getApp());
    await agent.post('/api/auth/login').set('X-Requested-With', 'ScopeSync').send({ email: 'priya.nair@acme.example', password: 'scopesync-demo' }).expect(200);
    const me = await agent.get('/api/auth/me');
    expect(me.body.user).toMatchObject({ name: 'Priya Nair', orgRole: 'client' });
    await agent.post('/api/auth/logout').set('X-Requested-With', 'ScopeSync').expect(200);
    expect((await agent.get('/api/projects')).status).toBe(401);
  });
});

describe('project isolation', () => {
  it('lists only member projects', async () => {
    const maya = await login('maya');
    const codes = (await maya.get('/api/projects')).body.projects.map((p: any) => p.code);
    expect(codes.sort()).toEqual(['PRJ-001', 'PRJ-002']);
    const ravi = await login('ravi');
    expect((await ravi.get('/api/projects')).body.projects.map((p: any) => p.code)).toEqual(['PRJ-003']);
  });

  it('returns 404 for every record of a project the user is not a member of', async () => {
    const ravi = await login('ravi');
    for (const path of ['', '/requests', '/requests/CR-001', '/requirements/REQ-001', '/dashboard', '/report?from=2026-09-01&to=2026-09-30', '/issues/ISS-001']) {
      expect((await ravi.get(`${P1}${path}`)).status, path).toBe(404);
    }
    expect((await ravi.post(`${P1}/requests`, { requestedChange: 'x', reason: 'y' })).status).toBe(404);
    const maya = await login('maya');
    expect((await maya.get('/api/projects/PRJ-003/requests/CR-001')).status).toBe(404);
  });

  it('rejects ids that belong to another project', async () => {
    const maya = await login('maya');
    const kestrelReq = await id('requirements', 'project_id = 3 AND seq = 1');
    const sub = await maya.post(`${P1}/requests`, { requestedChange: 'x', reason: 'y', requirementIds: [kestrelReq] });
    expect(sub.status).toBe(400);
    const assess = await maya.post(`${P1}/requests/CR-006/assessment`, {
      expectedRevision: 0,
      scopeImpact: 'a',
      timelineImpact: 'b',
      items: [{ kind: 'modify_requirement', requirementId: kestrelReq, proposedTitle: 't', proposedDescription: 'd', changeSummary: 's' }],
    });
    expect(assess.status).toBe(400);
    const flag = await maya.post(`${P1}/issues`, { requirementId: kestrelReq, description: 'x' });
    expect(flag.status).toBe(400);
  });
});

describe('role permissions (server-side)', () => {
  it('only managers record decisions and binding assessments', async () => {
    for (const who of ['daniel', 'priya', 'tom'] as const) {
      const c = await login(who);
      expect((await c.post(`${P1}/requests/CR-006/decision`, { outcome: 'clarify', reason: 'x' })).status, who).toBe(403);
      expect((await c.post(`${P1}/requests/CR-006/assessment`, { expectedRevision: 0, scopeImpact: 'a', timelineImpact: 'b' })).status, who).toBe(403);
    }
  });

  it('specialists and account managers cannot submit requests; clients cannot add specialist input', async () => {
    for (const who of ['daniel', 'tom'] as const) {
      expect((await (await login(who)).post(`${P1}/requests`, { requestedChange: 'x', reason: 'y' })).status, who).toBe(403);
    }
    expect((await (await login('priya')).post(`${P1}/requests/CR-006/specialist-input`, { body: 'x' })).status).toBe(403);
    expect((await (await login('tom')).post(`${P1}/requests/CR-006/messages`, { body: 'x' })).status).toBe(403);
  });

  it('only provider managers create projects, and organization boundaries hold', async () => {
    const daniel = await login('daniel');
    expect((await daniel.post('/api/projects', { name: 'X', clientOrgId: 2 })).status).toBe(403);
    expect((await (await login('priya')).post('/api/projects', { name: 'X', clientOrgId: 2 })).status).toBe(403);
    const maya = await login('maya');
    const missing = await maya.post('/api/projects', { name: '', clientOrgId: 0 });
    expect(missing.status).toBe(400);
    expect(Object.keys(missing.body.error.fields)).toEqual(expect.arrayContaining(['name', 'clientOrgId']));
    const danielId = await id('users', `email LIKE 'daniel%'`);
    const priyaId = await id('users', `email LIKE 'priya%'`);
    const borealisClient = await id('users', `email LIKE 'grace%'`);
    expect((await maya.post('/api/projects', { name: 'X', clientOrgId: 2, members: [{ userId: danielId, role: 'client' }] })).status).toBe(400);
    expect((await maya.post('/api/projects', { name: 'X', clientOrgId: 2, members: [{ userId: borealisClient, role: 'client' }] })).status).toBe(400);
    const ok = await maya.post('/api/projects', { name: 'Acme Customer Portal Phase 2', clientOrgId: 2, members: [{ userId: priyaId, role: 'client' }] });
    expect(ok.status).toBe(201);
    const p = await maya.get(`/api/projects/${ok.body.code}`);
    expect(p.body.role).toBe('manager');
    expect((await (await login('laura')).get(`/api/projects/${ok.body.code}`)).status).toBe(404);
  });

  it('only managers manage members, and an open approver cannot be removed', async () => {
    const daniel = await login('daniel');
    const marcusId = await id('users', `email LIKE 'marcus%'`);
    expect((await daniel.del(`${P1}/members/${marcusId}`)).status).toBe(403);
    const maya = await login('maya');
    const lauraId = await id('users', `email LIKE 'laura%'`);
    expect((await maya.del(`${P1}/members/${lauraId}`)).status).toBe(409);
    const mayaId = await id('users', `email LIKE 'maya%'`);
    expect((await maya.patch(`${P1}/members/${mayaId}`, { role: 'specialist' })).status).toBe(409);
  });

  it('specialists update only their own tasks and cannot reassign', async () => {
    const daniel = await login('daniel');
    const tasks = (await daniel.get(`${P1}/tasks`)).body.tasks;
    const samTask = tasks.find((t: any) => t.assigneeName === 'Sam Rivera');
    const ownTask = tasks.find((t: any) => t.assigneeName === 'Daniel Ortiz' && t.status === 'not_started') ?? tasks.find((t: any) => t.assigneeName === 'Daniel Ortiz');
    expect((await daniel.patch(`${P1}/tasks/${samTask.key}`, { rowVersion: samTask.rowVersion, status: 'done' })).status).toBe(403);
    expect((await daniel.patch(`${P1}/tasks/${ownTask.key}`, { rowVersion: ownTask.rowVersion, assigneeId: samTask.assigneeId })).status).toBe(403);
    const blockedNoText = await daniel.patch(`${P1}/tasks/${ownTask.key}`, { rowVersion: ownTask.rowVersion, status: 'blocked', blocker: '' });
    expect(blockedNoText.status).toBe(400);
  });

  it('clients cannot resolve issues, account managers cannot post', async () => {
    const priya = await login('priya');
    expect((await priya.patch(`${P1}/issues/ISS-002`, { status: 'resolved', resolution: 'x' })).status).toBe(403);
    expect((await priya.post(`${P1}/issues`, { requirementId: 1, description: 'x' })).status).toBe(403);
    expect((await (await login('tom')).post(`${P1}/issues/ISS-002/messages`, { body: 'x' })).status).toBe(403);
  });
});

describe('internal notes are never sent to clients', () => {
  const SPECIALIST_TEXT = 'standard CRM dashboard components';
  const INTERNAL_NOTE = 'Keep the 3-day buffer';

  it('request detail omits specialist input and internal assessment notes for clients', async () => {
    const priya = await login('priya');
    const r = await priya.get(`${P1}/requests/CR-005`);
    expect(r.status).toBe(200);
    expect(r.body.specialistInputs).toBeUndefined();
    expect(r.body.assessment.internalNotes).toBeUndefined();
    expect(r.body.proposal.internalNotes).toBeUndefined();
    const raw = JSON.stringify(r.body);
    expect(raw).not.toContain(SPECIALIST_TEXT);
    expect(raw).not.toContain(INTERNAL_NOTE);
    // The client still sees the exact proposal they are asked to approve.
    expect(r.body.proposal.items.find((i: any) => i.kind === 'modify_requirement').proposedVersion).toBe('v1.2');
    expect(r.body.viewer.canRespond).toBe(true);

    const maya = await login('maya');
    const m = await maya.get(`${P1}/requests/CR-005`);
    expect(JSON.stringify(m.body)).toContain(SPECIALIST_TEXT);
    expect(m.body.assessment.internalNotes).toContain(INTERNAL_NOTE);
  });

  it('client dashboard, activity and report contain no internal content', async () => {
    const priya = await login('priya');
    const dash = await priya.get(`${P1}/dashboard`);
    expect(dash.body.risks).toBeNull();
    expect(dash.body.blockedTasks).toBeNull();
    expect(dash.body.metrics.unresolvedRisks).toBeNull();
    const act = await priya.get(`${P1}/activity`);
    expect(act.body.events.some((e: any) => e.action === 'request.specialist_input')).toBe(false);
    expect(act.body.events.some((e: any) => e.entityType === 'task' || e.entityType === 'risk')).toBe(false);
    const rep = await priya.get(`${P1}/report?from=2026-09-01&to=2026-09-30`);
    expect(JSON.stringify(rep.body)).not.toContain(SPECIALIST_TEXT);
    expect(JSON.stringify(rep.body)).not.toContain(INTERNAL_NOTE);
    expect((await priya.get(`${P1}/tasks`)).status).toBe(403);
    expect((await priya.get(`${P1}/risks`)).status).toBe(403);
  });
});

describe('project details and membership (UC1)', () => {
  it('manager edits project details and adds a member; others cannot', async () => {
    const maya = await login('maya');
    const r = await maya.patch(P1, { phase: 'User acceptance testing', goLiveDate: '2026-12-18' });
    expect(r.status).toBe(200);
    const p = (await maya.get(P1)).body.project;
    expect(p).toMatchObject({ phase: 'User acceptance testing', goLiveDate: '2026-12-18', name: 'Acme CRM Implementation' });
    expect((await maya.patch(P1, { goLiveDate: '2026-13-45' })).status).toBe(400);
    expect((await (await login('daniel')).patch(P1, { phase: 'x' })).status).toBe(403);

    const jonasId = await id('users', `email LIKE 'jonas%'`);
    expect((await maya.post(`${P1}/members`, { userId: jonasId, role: 'client' })).status).toBe(400);
    expect((await maya.post(`${P1}/members`, { userId: jonasId, role: 'specialist' })).status).toBe(201);
    expect((await maya.post(`${P1}/members`, { userId: jonasId, role: 'specialist' })).status).toBe(409);
    const jonas = await login('jonas');
    expect((await jonas.get(P1)).body.role).toBe('specialist');
    expect((await maya.del(`${P1}/members/${jonasId}`)).status).toBe(200);
    expect((await jonas.get(P1)).status).toBe(404);
  });
});
