import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closePool } from '../server/src/db/pool.js';
import { login, P1, resetDb } from './helpers.js';

beforeEach(resetDb);
afterAll(closePool);

const SEPT = `${P1}/report?from=2026-09-01&to=2026-09-30`;

describe('dashboard metrics derive from stored records', () => {
  it('matches the seeded state', async () => {
    const tom = await login('tom');
    const d = (await tom.get(`${P1}/dashboard`)).body;
    expect(d.metrics).toMatchObject({ approvedRequirements: 7, pendingRequests: 3, approvedChanges: 2, unresolvedRisks: 3, openIssues: 2 });
    expect(d.work).toMatchObject({ total: 9, done: 3, inProgress: 3, blocked: 1, percent: 33 });
    // Accepted-but-awaiting CR-005 is pending, not an approved change.
    expect(d.approvedChanges.map((c: any) => c.requestKey)).toEqual(['CR-003', 'CR-001']);
    const cr5 = d.pendingRequests.find((r: any) => r.key === 'CR-005');
    expect(cr5).toMatchObject({ status: 'awaiting_client_approval', responsible: 'Laura Kim, Priya Nair' });
    expect(d.pendingRequests.find((r: any) => r.key === 'CR-004').responsible).toBe('Priya Nair');
    expect(d.risks.every((k: any) => k.ownerName)).toBe(true);
  });

  it('updates after task, approval and risk mutations', async () => {
    const daniel = await login('daniel');
    const tasks = (await daniel.get(`${P1}/tasks?mine=true`)).body.tasks;
    const t = tasks.find((x: any) => x.key === 'T-002');
    expect((await daniel.patch(`${P1}/tasks/T-002`, { rowVersion: t.rowVersion, status: 'done' })).status).toBe(200);
    // Stale edit of the same task is refused.
    expect((await daniel.patch(`${P1}/tasks/T-002`, { rowVersion: t.rowVersion, status: 'in_progress' })).status).toBe(409);

    const maya = await login('maya');
    const decisionId = (await maya.get(`${P1}/requests/CR-005`)).body.openCycle.id;
    await (await login('priya')).post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' });
    await (await login('laura')).post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' });
    await maya.patch(`${P1}/risks/RSK-003`, { status: 'resolved', resolution: 'Rule agreed.' });

    const d = (await maya.get(`${P1}/dashboard`)).body;
    expect(d.work).toMatchObject({ done: 4, percent: 44 });
    expect(d.metrics).toMatchObject({ pendingRequests: 2, approvedChanges: 3, unresolvedRisks: 2 });
    expect(d.approvedChanges[0]).toMatchObject({ requestKey: 'CR-005', versionChanges: 'REQ-005 v1.1 → v1.2' });
  });

  it('shows "no work recorded" (null percent) for a project without tasks', async () => {
    const d = (await (await login('maya')).get('/api/projects/PRJ-002/dashboard')).body;
    expect(d.work.total).toBe(0);
    expect(d.work.percent).toBeNull();
  });
});

describe('requirement issues', () => {
  it('flag → discuss (client) → resolve requires a resolution and keeps the thread', async () => {
    const sam = await login('sam');
    const flag = await sam.post(`${P1}/issues`, { requirementId: 2, description: 'Does territory include partner leads?' });
    expect(flag.status).toBe(201);
    const key = flag.body.key;
    expect(key).toBe('ISS-004');
    await (await login('laura')).post(`${P1}/issues/${key}/messages`, { body: 'Yes, partner leads follow territory.' });
    let issue = (await sam.get(`${P1}/issues/${key}`)).body;
    expect(issue.status).toBe('in_discussion');
    expect((await sam.patch(`${P1}/issues/${key}`, { status: 'resolved', resolution: '' })).status).toBe(400);
    expect((await sam.patch(`${P1}/issues/${key}`, { status: 'resolved', resolution: 'Partner leads follow territory (Laura Kim).' })).status).toBe(200);
    issue = (await sam.get(`${P1}/issues/${key}`)).body;
    expect(issue).toMatchObject({ status: 'resolved', resolvedBy: 'Sam Rivera' });
    expect(issue.messages).toHaveLength(1);
    expect(issue.messages[0]).toMatchObject({ authorName: 'Laura Kim' });
    // Requirement list overlay
    const reqs = (await sam.get(`${P1}/requirements`)).body.requirements;
    expect(reqs.find((r: any) => r.key === 'REQ-006').displayStatus).toBe('issue_open');
    expect(reqs.find((r: any) => r.key === 'REQ-005').displayStatus).toBe('change_pending');
    expect(reqs.find((r: any) => r.key === 'REQ-005').pendingChanges[0]).toMatchObject({ requestKey: 'CR-005', proposedVersion: 'v1.2' });
  });
});

describe('requests list filters run against stored records', () => {
  it('search, status, submitter and mine filters', async () => {
    const priya = await login('priya');
    const all = (await priya.get(`${P1}/requests`)).body;
    expect(all.total).toBe(6);
    expect((await priya.get(`${P1}/requests?status=approved`)).body.requests.map((r: any) => r.key)).toEqual(['CR-003', 'CR-001']);
    expect((await priya.get(`${P1}/requests?q=CR-005`)).body.requests.map((r: any) => r.key)).toEqual(['CR-005']);
    expect((await priya.get(`${P1}/requests?q=dashboard`)).body.requests.map((r: any) => r.key)).toEqual(['CR-005']);
    expect((await priya.get(`${P1}/requests?mine=true`)).body.requests).toHaveLength(4);
    const laura = all.submitters.find((s: any) => s.name === 'Laura Kim');
    expect((await priya.get(`${P1}/requests?submitterId=${laura.id}`)).body.requests.map((r: any) => r.key)).toEqual(['CR-006', 'CR-003']);
  });

  it('manager submission on behalf of a client keeps the actual submitter', async () => {
    const maya = await login('maya');
    const lauraId = (await maya.get(`${P1}/requests`)).body.submitters.find((s: any) => s.name === 'Laura Kim').id;
    const r = await maya.post(`${P1}/requests`, { requestedChange: 'Add a renewal date field to accounts.', reason: 'Renewals team', onBehalfOf: lauraId });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ key: 'CR-007', status: 'pending' });
    const d = (await maya.get(`${P1}/requests/CR-007`)).body;
    expect(d.submittedBy.name).toBe('Maya Chen');
    expect(d.onBehalfOf.name).toBe('Laura Kim');
    const empty = await maya.post(`${P1}/requests`, { requestedChange: ' ', reason: '' });
    expect(empty.status).toBe(400);
    expect(Object.keys(empty.body.error.fields).sort()).toEqual(['reason', 'requestedChange']);
  });
});

describe('detailed scope change report', () => {
  it('September report as of Sep 30 reconciles with the register', async () => {
    const maya = await login('maya');
    const r = (await maya.get(`${SEPT}&asOf=2026-09-30`)).body;
    expect(r.header).toMatchObject({ projectCode: 'PRJ-001', clientOrganization: 'Acme Corporation', includedRecords: 5, statusAsOf: '2026-09-30', historical: true });
    const groups = Object.fromEntries(r.groups.map((g: any) => [g.status, g.requests.map((x: any) => x.key)]));
    expect(groups).toEqual({
      pending: ['CR-006'],
      clarification_requested: ['CR-004'],
      awaiting_client_approval: ['CR-005'],
      approved: ['CR-003'],
      rejected: ['CR-002'],
    });
    expect(r.totals.reduce((s: number, t: any) => s + t.count, 0)).toBe(r.header.includedRecords);
    expect(r.accepted.map((x: any) => x.key)).toEqual(['CR-003', 'CR-005']);
    expect(r.notAccepted.map((x: any) => x.key)).toEqual(['CR-002', 'CR-004', 'CR-006']);

    const cr5 = r.accepted.find((x: any) => x.key === 'CR-005');
    expect(cr5.scopeChange).toBeNull(); // never described as applied
    expect(cr5.approvalStatus).toBe('Outstanding: 0 of 2 received');
    expect(cr5.relatedRequirements.find((q: any) => q.key === 'REQ-005').versionAsOf).toBe('v1.1');
    const cr3 = r.accepted.find((x: any) => x.key === 'CR-003');
    expect(cr3.approvalStatus).toBe('Complete: 1 of 1 approved');
    expect(cr3.scopeChange.versions[0]).toMatchObject({ requirementKey: 'REQ-002', from: 'v1.0', to: 'v1.1' });
    const cr6 = r.notAccepted.find((x: any) => x.key === 'CR-006');
    expect(cr6.assessment).toBeNull(); // not assessed, distinct from zero impact
    expect(cr6.decision).toBeNull();
  });

  it('reconstructs earlier as-of dates and stays historical after later changes', async () => {
    const maya = await login('maya');
    const sep29 = (await maya.get(`${SEPT}&asOf=2026-09-29`)).body;
    expect(sep29.header.includedRecords).toBe(4); // CR-006 was submitted Sep 30
    const cr5 = [...sep29.accepted, ...sep29.notAccepted].find((x: any) => x.key === 'CR-005');
    expect(cr5.status).toBe('pending'); // accepted only on Sep 30
    expect(cr5.assessment).not.toBeNull();

    // Complete CR-005 now; the Sep 30 report must still show it awaiting approval.
    const decisionId = (await maya.get(`${P1}/requests/CR-005`)).body.openCycle.id;
    await (await login('priya')).post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' });
    await (await login('laura')).post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' });
    const hist = (await maya.get(`${SEPT}&asOf=2026-09-30`)).body;
    const h5 = hist.accepted.find((x: any) => x.key === 'CR-005');
    expect(h5.status).toBe('awaiting_client_approval');
    expect(h5.scopeChange).toBeNull();
    expect(h5.relatedRequirements.find((q: any) => q.key === 'REQ-005').versionAsOf).toBe('v1.1');
    const today = (await maya.get(SEPT)).body;
    const t5 = today.accepted.find((x: any) => x.key === 'CR-005');
    expect(t5.status).toBe('approved');
    expect(t5.approvalStatus).toBe('Complete: 2 of 2 approved');
    expect(t5.scopeChange.versions[0]).toMatchObject({ requirementKey: 'REQ-005', from: 'v1.1', to: 'v1.2' });
  });

  it('validates the period', async () => {
    const maya = await login('maya');
    expect((await maya.get(`${P1}/report?from=2026-10-01&to=2026-09-01`)).status).toBe(400);
    expect((await maya.get(`${P1}/report?from=bad&to=2026-09-01`)).status).toBe(400);
  });
});

describe('report reconciles with the database', () => {
  it('group counts equal statuses reconstructed directly from request_status_history', async () => {
    const { getPool } = await import('../server/src/db/pool.js');
    const maya = await login('maya');
    for (const asOf of ['2026-09-15', '2026-09-24', '2026-09-30']) {
      const r = (await maya.get(`${SEPT}&asOf=${asOf}`)).body;
      const cutoff = `${asOf}T23:59:59.999Z`;
      const rows = (
        await getPool().query(
          `SELECT (SELECT h.status FROM request_status_history h WHERE h.request_id = c.id AND h.changed_at <= $1
                    ORDER BY h.changed_at DESC, h.id DESC LIMIT 1) AS status
             FROM client_requests c
            WHERE c.project_id = 1 AND c.submitted_at >= '2026-09-01T00:00:00Z' AND c.submitted_at <= '2026-09-30T23:59:59.999Z'
              AND c.submitted_at <= $1`,
          [cutoff],
        )
      ).rows;
      const expected: Record<string, number> = {};
      for (const x of rows) expected[x.status] = (expected[x.status] ?? 0) + 1;
      const got = Object.fromEntries(r.totals.filter((t: any) => t.count).map((t: any) => [t.status, t.count]));
      expect(got, asOf).toEqual(expected);
      expect(r.header.includedRecords).toBe(rows.length);
    }
  });

  it('rejects a status-as-of date in the future', async () => {
    const maya = await login('maya');
    const r = await maya.get(`${SEPT}&asOf=2999-01-01`);
    expect(r.status).toBe(400);
    expect(r.body.error.fields.asOf).toBeTruthy();
  });
});

describe('follow-up requests reference closed requests', () => {
  it('links a new request to a rejected one and refuses open ones', async () => {
    const priya = await login('priya');
    const list = (await priya.get(`${P1}/requests`)).body.requests;
    const cr2 = list.find((r: any) => r.key === 'CR-002');
    const cr5 = list.find((r: any) => r.key === 'CR-005');
    const open = await priya.post(`${P1}/requests`, { requestedChange: 'x', reason: 'y', followsRequestId: cr5.id });
    expect(open.status).toBe(400);
    const ok = await priya.post(`${P1}/requests`, {
      requestedChange: 'Import only quotes from the last 12 months.',
      reason: 'Smaller migration than CR-002.',
      followsRequestId: cr2.id,
    });
    expect(ok.status).toBe(201);
    const d = (await priya.get(`${P1}/requests/${ok.body.key}`)).body;
    expect(d.followsRequest).toMatchObject({ key: 'CR-002', status: 'rejected' });
    expect((await priya.get(`${P1}/requests/CR-002`)).body.followUps.map((f: any) => f.key)).toEqual([ok.body.key]);
  });
});
