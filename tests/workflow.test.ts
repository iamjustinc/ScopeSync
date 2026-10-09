import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closePool, getPool, one } from '../server/src/db/pool.js';
import { count, currentVersion, login, P1, resetDb, scopeSnapshot } from './helpers.js';

beforeEach(resetDb);
afterAll(closePool);

async function openDecisionId(key: string) {
  const maya = await login('maya');
  const r = await maya.get(`${P1}/requests/${key}`);
  return r.body.openCycle?.id as number;
}

async function reqId(seq: number) {
  return (await one<{ id: number }>(getPool(), 'SELECT id FROM requirements WHERE project_id = 1 AND seq = $1', [seq]))!.id;
}

/** Submit + assess (modify REQ-n) and return the request key. */
async function proposeModify(reqSeq: number, newDescription: string) {
  const priya = await login('priya');
  const maya = await login('maya');
  const sub = await priya.post(`${P1}/requests`, {
    requestedChange: `Change REQ-00${reqSeq}`,
    reason: 'Testing',
    requirementIds: [await reqId(reqSeq)],
  });
  expect(sub.status).toBe(201);
  const key = sub.body.key;
  const cur = await currentVersion('PRJ-001', reqSeq);
  const a = await maya.post(`${P1}/requests/${key}/assessment`, {
    expectedRevision: 0,
    scopeImpact: 'Modifies the requirement.',
    timelineImpact: 'None.',
    effortHours: 2,
    items: [
      {
        kind: 'modify_requirement',
        requirementId: await reqId(reqSeq),
        proposedTitle: cur.title,
        proposedDescription: newDescription,
        changeSummary: 'Test change',
      },
    ],
  });
  expect(a.status).toBe(201);
  return key as string;
}

describe('two-client approval of CR-005 (the central invariant)', () => {
  it('leaves approved scope untouched until every designated client approves, then applies exactly once', async () => {
    const before = await scopeSnapshot();
    expect((await currentVersion('PRJ-001', 5)).v).toBe('1.1');
    const decisionId = await openDecisionId('CR-005');

    // Manager acceptance alone did not change scope (seeded state).
    const priya = await login('priya');
    const laura = await login('laura');

    // 1 of 2 approvals: still unchanged.
    const r1 = await priya.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: 'OK' });
    expect(r1.status).toBe(200);
    expect(r1.body).toMatchObject({ status: 'awaiting_client_approval', applied: false, received: 1, required: 2 });
    expect(await scopeSnapshot()).toEqual(before);

    // Duplicate click by the same approver is idempotent.
    const dup = await priya.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: 'OK' });
    expect(dup.status).toBe(200);
    expect(dup.body.alreadyRecorded).toBe(true);
    expect(await scopeSnapshot()).toEqual(before);

    // 2 of 2: applied once.
    const r2 = await laura.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: 'Approved' });
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ status: 'approved', applied: true });

    const v = await currentVersion('PRJ-001', 5);
    expect(v.v).toBe('1.2');
    expect(v.description).toContain('regional sales manager dashboard');
    expect(await count('scope_changes WHERE request_id = (SELECT id FROM client_requests WHERE project_id = 1 AND seq = 5)')).toBe(1);
    const d3 = await one(getPool(), `SELECT due_date FROM deliverables WHERE project_id = 1 AND seq = 3`);
    expect(d3.due_date).toBe('2026-11-18');
    expect(await count(`deliverables WHERE project_id = 1 AND name = 'Regional sales manager dashboard'`)).toBe(1);

    // History preserved: v1.0, v1.1, v1.2 all exist; REQ-006 (reference only) unchanged.
    const maya = await login('maya');
    const detail = await maya.get(`${P1}/requirements/REQ-005`);
    expect(detail.body.versions.map((x: any) => [x.version, x.state])).toEqual([
      ['v1.2', 'current'],
      ['v1.1', 'superseded'],
      ['v1.0', 'superseded'],
    ]);
    expect(detail.body.versions[0].requestKey).toBe('CR-005');
    expect(detail.body.proposals).toEqual([]);
    expect((await currentVersion('PRJ-001', 6)).v).toBe('1.0');

    // Retrying after application changes nothing.
    const versions = await count('requirement_versions');
    const again = await laura.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: 'Approved' });
    expect(again.status).toBe(200);
    expect(await count('requirement_versions')).toBe(versions);
    expect(await count('scope_changes')).toBe(3);
  });

  it('applies once when the final approval is sent concurrently', async () => {
    const decisionId = await openDecisionId('CR-005');
    const priya = await login('priya');
    const laura = await login('laura');
    await priya.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: null });
    const versions = await count('requirement_versions');
    const results = await Promise.all(
      Array.from({ length: 4 }, () => laura.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: null })),
    );
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await count('requirement_versions')).toBe(versions + 1);
    expect(await count('scope_changes WHERE decision_id = $1', [decisionId])).toBe(1);
  });

  it('keeps scope unchanged when a required client declines, and closes the cycle', async () => {
    const before = await scopeSnapshot();
    const decisionId = await openDecisionId('CR-005');
    const priya = await login('priya');
    const laura = await login('laura');
    await priya.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: null });

    const noComment = await laura.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'declined', comment: '' });
    expect(noComment.status).toBe(400);

    const dec = await laura.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'declined', comment: 'Not this quarter.' });
    expect(dec.status).toBe(200);
    expect(dec.body.status).toBe('rejected');
    expect(await scopeSnapshot()).toEqual(before);

    const maya = await login('maya');
    const d = await maya.get(`${P1}/requests/CR-005`);
    expect(d.body.statusReason).toMatch(/Declined by client approver Laura Kim/);
    expect(d.body.decisions.find((x: any) => x.outcome === 'accept').cycleStatus).toBe('declined');
    // Manager acceptance history is retained.
    expect(d.body.decisions.some((x: any) => x.outcome === 'accept' && x.decidedBy === 'Maya Chen')).toBe(true);
  });

  it('rejects responses from unlisted clients and from the manager', async () => {
    const decisionId = await openDecisionId('CR-005');
    const marcus = await login('marcus');
    const maya = await login('maya');
    expect((await marcus.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' })).status).toBe(403);
    expect((await maya.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' })).status).toBe(403);
    expect(await count(`client_approvals WHERE decision_id = $1 AND response = 'approved'`, [decisionId])).toBe(0);
  });
});

describe('decisions', () => {
  it('requires an assessment before accept/reject but allows clarification', async () => {
    const maya = await login('maya');
    const accept = await maya.post(`${P1}/requests/CR-006/decision`, { outcome: 'accept', reason: 'x', approverIds: [], assessmentRevision: 0 });
    expect(accept.status).toBe(409);
    expect(accept.body.error.code).toBe('assessment_required');
    const clarify = await maya.post(`${P1}/requests/CR-006/decision`, { outcome: 'clarify', reason: 'Which identity provider?' });
    expect(clarify.status).toBe(201);
    expect(clarify.body.status).toBe('clarification_requested');
  });

  it('requires a reason', async () => {
    const maya = await login('maya');
    const r = await maya.post(`${P1}/requests/CR-006/decision`, { outcome: 'clarify', reason: '  ' });
    expect(r.status).toBe(400);
    expect(r.body.error.fields.reason).toBeTruthy();
  });

  it('manager rejection never alters scope', async () => {
    const before = await scopeSnapshot();
    const key = await proposeModify(6, 'Roles plus SSO.');
    const maya = await login('maya');
    const r = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'reject', reason: 'Out of scope', assessmentRevision: 1 });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('rejected');
    // Only the new request rows exist; approved scope identical.
    expect(await scopeSnapshot()).toEqual(before);
    // Terminal: no further decisions or assessments.
    expect((await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'clarify', reason: 'x' })).status).toBe(409);
    expect(
      (await maya.post(`${P1}/requests/${key}/assessment`, { expectedRevision: 1, scopeImpact: 'a', timelineImpact: 'b' })).status,
    ).toBe(409);
  });

  it('accepting with no required approvers applies immediately, once', async () => {
    const key = await proposeModify(3, 'Seven pipeline stages.');
    const maya = await login('maya');
    const r = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'accept', reason: 'Internal only', approverIds: [], assessmentRevision: 1 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'approved', applied: true });
    expect((await currentVersion('PRJ-001', 3)).v).toBe('1.1');
  });

  it('refuses a decision on an assessment revision the manager did not review', async () => {
    const key = await proposeModify(3, 'Seven pipeline stages.');
    const maya = await login('maya');
    const r = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'accept', reason: 'ok', approverIds: [], assessmentRevision: 0 });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('stale_edit');
  });

  it('approvers must be client members of the project', async () => {
    const key = await proposeModify(3, 'Seven pipeline stages.');
    const maya = await login('maya');
    const danielId = (await one(getPool(), `SELECT id FROM users WHERE email LIKE 'daniel%'`)).id;
    const r = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'accept', reason: 'ok', approverIds: [danielId], assessmentRevision: 1 });
    expect(r.status).toBe(400);
  });
});

describe('clarification and assessment saves never change scope', () => {
  it('client answer returns the request to Pending', async () => {
    const before = await scopeSnapshot();
    const priya = await login('priya');
    const r = await priya.post(`${P1}/requests/CR-004/messages`, { body: 'Yes, users are available that week.' });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('pending');
    expect(await scopeSnapshot()).toEqual(before);
  });

  it('saving an assessment creates a revision and leaves scope unchanged; stale edits are refused', async () => {
    const before = await scopeSnapshot();
    const maya = await login('maya');
    const body = {
      expectedRevision: 0,
      scopeImpact: 'Changes sign-in for all users.',
      timelineImpact: 'Estimate: 1 week.',
      effortHours: 0,
      items: [
        { kind: 'modify_requirement', requirementId: await reqId(6), proposedTitle: 'User roles and permissions', proposedDescription: 'Roles plus SSO.', changeSummary: 'Add SSO' },
      ],
    };
    const r1 = await maya.post(`${P1}/requests/CR-006/assessment`, body);
    expect(r1.status).toBe(201);
    expect(r1.body.revision).toBe(1);
    const stale = await maya.post(`${P1}/requests/CR-006/assessment`, body);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('stale_edit');
    expect(await scopeSnapshot()).toEqual(before);
    // Zero effort is stored as 0, distinct from unknown (null).
    const d = await maya.get(`${P1}/requests/CR-006`);
    expect(d.body.assessment.effortHours).toBe(0);
    expect((await maya.get(`${P1}/requests/CR-004`)).body.assessment.effortHours).toBeNull();
  });

  it('negative effort is rejected', async () => {
    const maya = await login('maya');
    const r = await maya.post(`${P1}/requests/CR-006/assessment`, { expectedRevision: 0, scopeImpact: 'a', timelineImpact: 'b', effortHours: -1 });
    expect(r.status).toBe(400);
    expect(r.body.error.fields.effortHours).toBeTruthy();
  });

  it('revising the assessment while awaiting approval invalidates the cycle and its approvals', async () => {
    const decisionId = await openDecisionId('CR-005');
    const priya = await login('priya');
    await priya.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: null });
    const maya = await login('maya');
    const r = await maya.post(`${P1}/requests/CR-005/assessment`, {
      expectedRevision: 1,
      scopeImpact: 'Revised: five widgets.',
      timelineImpact: 'Five working days.',
      effortHours: 40,
      items: [
        { kind: 'modify_requirement', requirementId: await reqId(5), proposedTitle: 'Standard sales reporting', proposedDescription: 'Revised text', changeSummary: 'Revised' },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ revision: 2, status: 'pending', invalidatedCycle: true });

    const laura = await login('laura');
    const late = await laura.post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved', comment: null });
    expect(late.status).toBe(409);
    expect((await currentVersion('PRJ-001', 5)).v).toBe('1.1');
  });
});

describe('stale proposals cannot overwrite newer approved scope', () => {
  it('an accepted proposal built on a superseded version is marked stale and never applied', async () => {
    // CR-007 proposes REQ-005 based on v1.1, accepted, awaiting Priya.
    const key = await proposeModify(5, 'Competing edit to REQ-005.');
    const maya = await login('maya');
    const priyaId = (await one(getPool(), `SELECT id FROM users WHERE email LIKE 'priya%'`)).id;
    const acc = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'accept', reason: 'ok', approverIds: [priyaId], assessmentRevision: 1 });
    expect(acc.status).toBe(201);
    const staleDecision = (await maya.get(`${P1}/requests/${key}`)).body.openCycle.id;

    // CR-005 completes first: REQ-005 -> v1.2.
    const decisionId = await openDecisionId('CR-005');
    await (await login('priya')).post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' });
    await (await login('laura')).post(`${P1}/requests/CR-005/approval`, { decisionId, response: 'approved' });
    expect((await currentVersion('PRJ-001', 5)).v).toBe('1.2');

    // The competing proposal was moved back to review.
    const d = await maya.get(`${P1}/requests/${key}`);
    expect(d.body.status).toBe('pending');
    expect(d.body.statusReason).toMatch(/Superseded by SC-003/);
    expect(d.body.decisions.find((x: any) => x.id === staleDecision).cycleStatus).toBe('stale');
    expect(d.body.assessment.items[0].stale).toBe(true);

    // Its approver can no longer approve it, and REQ-005 keeps the newer content.
    const late = await (await login('priya')).post(`${P1}/requests/${key}/approval`, { decisionId: staleDecision, response: 'approved' });
    expect(late.status).toBe(409);
    expect((await currentVersion('PRJ-001', 5)).description).toContain('regional sales manager dashboard');

    // Accepting the stale assessment again is refused until it is reassessed.
    const again = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'accept', reason: 'ok', approverIds: [], assessmentRevision: 1 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('stale_proposal');
  });
});

describe('add and retire through the change workflow', () => {
  it('adds a new requirement and retires another, preserving history', async () => {
    const priya = await login('priya');
    const maya = await login('maya');
    const sub = await priya.post(`${P1}/requests`, { requestedChange: 'Add mobile app access and drop the legacy training scope', reason: 'Field sales', isNewScope: true });
    const key = sub.body.key;
    const mayaId = (await one(getPool(), `SELECT id FROM users WHERE email LIKE 'maya%'`)).id;
    await maya.post(`${P1}/requests/${key}/assessment`, {
      expectedRevision: 0,
      scopeImpact: 'New requirement; retire REQ-007.',
      timelineImpact: 'None.',
      items: [
        { kind: 'add_requirement', proposedTitle: 'Mobile app access', proposedDescription: 'Sales reps use the CRM mobile app.', proposedOwnerId: mayaId, changeSummary: 'New' },
        { kind: 'retire_requirement', requirementId: await reqId(7), changeSummary: 'Training handled by Acme' },
      ],
    });
    const r = await maya.post(`${P1}/requests/${key}/decision`, { outcome: 'accept', reason: 'ok', approverIds: [], assessmentRevision: 1 });
    expect(r.body.applied).toBe(true);
    const list = (await maya.get(`${P1}/requirements`)).body.requirements;
    expect(list.find((x: any) => x.key === 'REQ-008')).toMatchObject({ title: 'Mobile app access', version: 'v1.0' });
    const req7 = list.find((x: any) => x.key === 'REQ-007');
    expect(req7.status).toBe('retired');
    expect(req7.version).toBe('v1.1');
    expect((await maya.get(`${P1}/requirements/REQ-007`)).body.versions).toHaveLength(2);
  });
});

describe('approved scope baseline', () => {
  it('cannot be edited after it is recorded', async () => {
    const maya = await login('maya');
    expect((await maya.put(`${P1}/scope/draft`, { requirements: [], deliverables: [] })).status).toBe(409);
    expect((await maya.post(`${P1}/scope/record`, { requirements: [], deliverables: [] })).status).toBe(409);
  });

  it('records a complete draft once, with completeness checks', async () => {
    const maya = await login('maya');
    const P2 = '/api/projects/PRJ-002';
    const samId = (await one(getPool(), `SELECT id FROM users WHERE email LIKE 'sam%'`)).id;
    const graceId = (await one(getPool(), `SELECT id FROM users WHERE email LIKE 'grace%'`)).id;
    const incomplete = await maya.post(`${P2}/scope/record`, {
      requirements: [{ title: 'Booking', description: '', ownerId: graceId }],
      deliverables: [{ name: 'Portal', ownerId: samId, dueDate: '2026-02-30' }],
    });
    expect(incomplete.status).toBe(400);
    expect(incomplete.body.error.fields).toMatchObject({
      'requirements.0.description': expect.any(String),
      'requirements.0.ownerId': 'Owner must be a project team member.',
      'deliverables.0.dueDate': expect.any(String),
      approvedByName: expect.any(String),
    });
    const draft = {
      requirements: [{ title: 'Appointment booking', description: 'Patients book visits online.', ownerId: samId }],
      deliverables: [{ name: 'Portal pilot', ownerId: samId, dueDate: '2027-02-01' }],
      approvedByName: 'Grace Holt',
      approvedOn: '2026-10-08',
    };
    expect((await maya.put(`${P2}/scope/draft`, draft)).status).toBe(200);
    expect((await maya.post(`${P2}/scope/record`, draft)).status).toBe(201);
    const scope = (await maya.get(`${P2}/scope`)).body;
    expect(scope.baselineRecorded).toBe(true);
    expect(scope.requirements[0]).toMatchObject({ key: 'REQ-001', version: 'v1.0' });
    expect((await maya.post(`${P2}/scope/record`, draft)).status).toBe(409);
  });

  it('history tables are append-only at the database level', async () => {
    await expect(getPool().query(`UPDATE requirement_versions SET description = 'tampered'`)).rejects.toThrow(/append-only/);
    await expect(getPool().query(`DELETE FROM audit_events`)).rejects.toThrow(/append-only/);
    await expect(getPool().query(`UPDATE impact_assessments SET scope_impact = 'x'`)).rejects.toThrow(/append-only/);
  });
});
