/**
 * Coherent fictional demo dataset (PRD §10). Every record is created through the same
 * domain functions the API uses, with the clock pinned to each event's time, so the
 * history, versions, dashboard and report all derive from one consistent timeline.
 *
 * Request numbering is sequential (the app never skips numbers). Mapping to the
 * PRD/mockup examples: CR-001 = weekly pipeline email (mockup CR-009), CR-002 = historical
 * quotes (CR-011), CR-003 = partner referral source (CR-012), CR-004 = earlier go-live
 * (CR-013), CR-005 = regional dashboard (CR-014), CR-006 = single sign-on (CR-015).
 */
import { demoPassword } from '../lib/demo.js';
import { getPool, one, type Db } from '../db/pool.js';
import { hashPassword } from '../auth/passwords.js';
import { loadUser, type ProjectContext, type SessionUser } from '../auth/middleware.js';
import { setClock } from '../lib/clock.js';
import { createProject, updateProject } from '../domain/projects.js';
import { recordBaseline } from '../domain/scope.js';
import { addSpecialistInput, postMessage, saveAssessment, submitRequest, type AssessmentInput } from '../domain/requests.js';
import { recordDecision, respondToApproval } from '../domain/workflow.js';
import { createRisk, createTask, flagIssue, postIssueMessage, updateIssueStatus, updateRisk, updateTask } from '../domain/work.js';

type OrgKind = 'provider' | 'client';
const ORGS: Array<[string, OrgKind]> = [
  ['Northbridge Consulting', 'provider'],
  ['Acme Corporation', 'client'],
  ['Borealis Health', 'client'],
  ['Kestrel Logistics', 'client'],
  ['Harbor Credit Union', 'client'],
  ['Summit Retail Group', 'client'],
];

const USERS: Array<{ key: string; name: string; title: string; org: string; orgRole: SessionUser['orgRole']; email: string; legacyEmail: string }> = [
  { key: 'maya', name: 'Maya Chen', title: 'Implementation Manager', org: 'Northbridge Consulting', orgRole: 'provider_manager', email: 'test@gmail.com', legacyEmail: 'maya.chen@northbridge.example' },
  { key: 'jonas', name: 'Jonas Weber', title: 'Implementation Manager', org: 'Northbridge Consulting', orgRole: 'provider_manager', email: 'test+jonas@gmail.com', legacyEmail: 'jonas.weber@northbridge.example' },
  { key: 'aisha', name: 'Aisha Rahman', title: 'Implementation Manager', org: 'Northbridge Consulting', orgRole: 'provider_manager', email: 'test+aisha@gmail.com', legacyEmail: 'aisha.rahman@northbridge.example' },
  { key: 'daniel', name: 'Daniel Ortiz', title: 'Implementation Specialist', org: 'Northbridge Consulting', orgRole: 'provider_staff', email: 'test+specialist@gmail.com', legacyEmail: 'daniel.ortiz@northbridge.example' },
  { key: 'sam', name: 'Sam Rivera', title: 'Implementation Specialist', org: 'Northbridge Consulting', orgRole: 'provider_staff', email: 'test+sam@gmail.com', legacyEmail: 'sam.rivera@northbridge.example' },
  { key: 'tom', name: 'Tom Becker', title: 'Account Manager', org: 'Northbridge Consulting', orgRole: 'provider_staff', email: 'test+tom@gmail.com', legacyEmail: 'tom.becker@northbridge.example' },
  { key: 'priya', name: 'Priya Nair', title: 'VP Sales Operations', org: 'Acme Corporation', orgRole: 'client', email: 'test+priya@gmail.com', legacyEmail: 'priya.nair@acme.example' },
  { key: 'laura', name: 'Laura Kim', title: 'IT Director', org: 'Acme Corporation', orgRole: 'client', email: 'test+laura@gmail.com', legacyEmail: 'laura.kim@acme.example' },
  { key: 'marcus', name: 'Marcus Lee', title: 'Sales Operations Analyst', org: 'Acme Corporation', orgRole: 'client', email: 'test+marcus@gmail.com', legacyEmail: 'marcus.lee@acme.example' },
  { key: 'grace', name: 'Grace Holt', title: 'Digital Programs Lead', org: 'Borealis Health', orgRole: 'client', email: 'test+grace@gmail.com', legacyEmail: 'grace.holt@borealis.example' },
  { key: 'ravi', name: 'Ravi Patel', title: 'Operations Director', org: 'Kestrel Logistics', orgRole: 'client', email: 'test+ravi@gmail.com', legacyEmail: 'ravi.patel@kestrel.example' },
  { key: 'elena', name: 'Elena Brooks', title: 'Member Services VP', org: 'Harbor Credit Union', orgRole: 'client', email: 'test+elena@gmail.com', legacyEmail: 'elena.brooks@harbor.example' },
  { key: 'owen', name: 'Owen Fischer', title: 'Retail Systems Lead', org: 'Summit Retail Group', orgRole: 'client', email: 'test+owen@gmail.com', legacyEmail: 'owen.fischer@summit.example' },
];

const hashCache = new Map<string, string>();

/**
 * Brings the demo accounts of an EXISTING database to the current sign-in details without
 * touching anything else: each account is found by its current or previous address and only
 * its email, password hash and demo flag are updated. Ids, memberships, approvals and history
 * are untouched, and existing sessions stay valid. Safe to run repeatedly.
 */
export async function syncDemoCredentials(): Promise<{ updated: number; missing: string[] }> {
  const db = getPool();
  const hash = await hashPassword(demoPassword());
  let updated = 0;
  const missing: string[] = [];
  for (const u of USERS) {
    const res = await db.query(
      `UPDATE users SET email = $1, password_hash = $2, is_demo = true
        WHERE id = (SELECT id FROM users WHERE email IN ($1, $3) ORDER BY (email = $1) DESC LIMIT 1)`,
      [u.email, hash, u.legacyEmail],
    );
    if (res.rowCount) updated += 1;
    else missing.push(u.name);
  }
  return { updated, missing };
}

export async function seed(opts: { password?: string } = {}) {
  const db = getPool();
  const password = opts.password ?? demoPassword();
  const hash = hashCache.get(password) ?? (await hashPassword(password));
  hashCache.set(password, hash);

  const orgIds: Record<string, number> = {};
  for (const [name, kind] of ORGS) {
    orgIds[name] = (await one<{ id: number }>(db, 'INSERT INTO organizations (name, kind) VALUES ($1,$2) RETURNING id', [name, kind]))!.id;
  }
  const uid: Record<string, number> = {};
  for (const u of USERS) {
    uid[u.key] = (await one<{ id: number }>(
      db,
      `INSERT INTO users (email, name, title, organization_id, org_role, password_hash, is_demo, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,true,'2026-07-01T12:00:00Z') RETURNING id`,
      [u.email, u.name, u.title, orgIds[u.org], u.orgRole, hash],
    ))!.id;
  }
  const users: Record<string, SessionUser> = {};
  for (const k of Object.keys(uid)) users[k] = (await loadUser(uid[k]))!;
  const at = (iso: string) => setClock(iso);

  try {
    /* ============ PRJ-001 Acme CRM Implementation ============ */
    at('2026-08-03T15:00:00Z');
    const { code: acme } = await createProject(users.maya, {
      name: 'Acme CRM Implementation',
      description: 'CRM rollout for 85 sales users at Acme Corporation.',
      clientOrgId: orgIds['Acme Corporation'],
      status: 'active',
      startDate: '2026-08-03',
      goLiveDate: '2026-12-11',
      members: [
        { userId: uid.daniel, role: 'specialist' },
        { userId: uid.sam, role: 'specialist' },
        { userId: uid.tom, role: 'account_manager' },
        { userId: uid.priya, role: 'client' },
        { userId: uid.laura, role: 'client' },
        { userId: uid.marcus, role: 'client' },
      ],
    });
    const p1 = await ctx(db, acme, users.maya);
    await updateProject(users.maya, p1.id, {
      phase: 'Configuration and build',
      nextMilestone: 'Trial migration load (D-01)',
      nextMilestoneDate: '2026-10-16',
    });

    at('2026-08-14T17:00:00Z');
    await recordBaseline(users.maya, p1.id, {
      approvedByName: 'Priya Nair, VP Sales Operations, Acme Corporation',
      approvedOn: '2026-08-14',
      requirements: [
        { title: 'Contact and account data migration', ownerId: uid.daniel, description: 'Migrate 48,000 contacts and 6,200 accounts from the legacy system. Merge duplicate records before go-live.' },
        { title: 'Lead capture and assignment rules', ownerId: uid.sam, description: 'Capture web and event leads and assign them by territory within 15 minutes.' },
        { title: 'Sales pipeline and opportunity tracking', ownerId: uid.daniel, description: 'Six pipeline stages with required fields and a win probability for each stage.' },
        { title: 'Email and calendar integration', ownerId: uid.sam, description: 'Two-way sync with Microsoft 365 email and calendars for all sales users.' },
        { title: 'Standard sales reporting', ownerId: uid.daniel, description: 'Five standard reports: pipeline by stage, won/lost analysis, activity by rep, quarterly forecast, and lead source.' },
        { title: 'User roles and permissions', ownerId: uid.sam, description: 'Four roles (sales rep, sales manager, sales operations, administrator) with record access by territory.' },
        { title: 'User training and go-live support', ownerId: uid.maya, description: 'Role-based training for 85 users and two weeks of support after go-live.' },
      ],
      deliverables: [
        { name: 'Data migration plan and test load', ownerId: uid.daniel, dueDate: '2026-10-16' },
        { name: 'Configured CRM sandbox for user acceptance testing', ownerId: uid.sam, dueDate: '2026-11-06' },
        { name: 'Standard report pack', ownerId: uid.daniel, dueDate: '2026-11-13' },
        { name: 'Training materials and sessions', ownerId: uid.maya, dueDate: '2026-11-27' },
      ],
    });
    const req = await ids(db, p1.id, 'requirements');
    const del = await ids(db, p1.id, 'deliverables');

    // Assigned work
    const tasks: Array<[string, number, number, string, string, string]> = [
      ['Map legacy contact and account fields', 1, 1, 'daniel', '2026-09-11', '2026-08-17T16:00:00Z'],
      ['Run trial migration load', 1, 1, 'daniel', '2026-10-16', '2026-08-17T16:05:00Z'],
      ['Configure lead assignment rules', 2, 2, 'sam', '2026-10-09', '2026-08-17T16:10:00Z'],
      ['Configure pipeline stages and probabilities', 3, 2, 'daniel', '2026-10-23', '2026-08-17T16:15:00Z'],
      ['Set up Microsoft 365 email and calendar sync', 4, 2, 'sam', '2026-10-30', '2026-08-17T16:20:00Z'],
      ['Build standard report pack', 5, 3, 'daniel', '2026-11-13', '2026-08-17T16:25:00Z'],
      ['Configure roles and territory access', 6, 2, 'sam', '2026-11-04', '2026-08-17T16:30:00Z'],
      ['Prepare training materials', 7, 4, 'maya', '2026-11-20', '2026-08-17T16:35:00Z'],
    ];
    for (const [title, r, d, who, due, when] of tasks) {
      at(when);
      await createTask(users.maya, await ctx(db, acme, users.maya), { title, requirementId: req[r], deliverableId: del[d], assigneeId: uid[who], dueDate: due });
    }

    // ISS-001: resolved before any change requests
    at('2026-08-20T16:00:00Z');
    await flagIssue(users.daniel, await ctx(db, acme, users.daniel), { requirementId: req[1], description: 'The duplicate rule is unclear: match on email only, or on email plus company name?' });
    at('2026-08-21T15:30:00Z');
    await postIssueMessage(users.maya, await ctx(db, acme, users.maya), 'ISS-001', 'Priya, which rule should the migration use to merge duplicates?');
    at('2026-08-24T18:10:00Z');
    await postIssueMessage(users.priya, await ctx(db, acme, users.priya), 'ISS-001', 'Match on email plus company name. Email alone merges people who share a team inbox.');
    at('2026-08-25T15:00:00Z');
    await updateIssueStatus(users.maya, await ctx(db, acme, users.maya), 'ISS-001', {
      status: 'resolved',
      resolution: 'Merge duplicates on email plus company name. Confirmed by Priya Nair on Aug 24, 2026.',
    });

    at('2026-09-11T20:00:00Z');
    await updateTask(users.daniel, await ctx(db, acme, users.daniel), 'T-001', { rowVersion: 1, status: 'done', progressNote: 'Field mapping signed off by Acme sales operations.' });

    // CR-001: weekly pipeline email, fully approved -> REQ-005 v1.0 -> v1.1
    at('2026-08-31T16:00:00Z');
    await submitRequest(users.priya, await ctx(db, acme, users.priya), {
      title: 'Email the pipeline report to sales leads every week',
      requestedChange: 'Email the pipeline by stage report to the sales leads every Monday morning.',
      reason: 'Sales leads review the pipeline in their Monday meeting and do not log in beforehand.',
      onBehalfOf: null,
      requirementIds: [req[5]],
      isNewScope: false,
    });
    at('2026-09-02T17:00:00Z');
    await saveAssessment(users.maya, await ctx(db, acme, users.maya), 'CR-001', assessment({
      scopeImpact: 'Adds scheduled weekly email delivery of the pipeline report in REQ-005. No new reports.',
      timelineImpact: 'No change to milestones.',
      timelineBasis: 'confirmed',
      effortHours: 6,
      items: [{
        kind: 'modify_requirement',
        requirementId: req[5],
        proposedTitle: 'Standard sales reporting',
        proposedDescription: 'Five standard reports: pipeline by stage, won/lost analysis, activity by rep, quarterly forecast, and lead source. The pipeline report is emailed to sales leads every Monday at 7:00 AM.',
        changeSummary: 'Added weekly email delivery of the pipeline report',
      }],
    }));
    at('2026-09-04T16:30:00Z');
    await recordDecision(users.maya, await ctx(db, acme, users.maya), 'CR-001', { outcome: 'accept', reason: 'Small configuration change with no milestone impact.', approverIds: [uid.priya], assessmentRevision: 1 });
    at('2026-09-09T15:45:00Z');
    await respondToApproval(users.priya, await ctx(db, acme, users.priya), 'CR-001', { decisionId: await decisionId(db, p1.id, 1), response: 'approved', comment: 'Approved.' });

    // CR-002: historical quotes, rejected
    at('2026-09-10T17:20:00Z');
    await submitRequest(users.priya, await ctx(db, acme, users.priya), {
      title: 'Import historical quotes from the legacy system',
      requestedChange: 'Import historical quotes from the legacy system into the new CRM.',
      reason: 'Sales reps sometimes look up old quotes when renewing contracts.',
      onBehalfOf: null,
      requirementIds: [req[1]],
      isNewScope: false,
    });
    at('2026-09-14T16:00:00Z');
    await saveAssessment(users.maya, await ctx(db, acme, users.maya), 'CR-002', assessment({
      scopeImpact: 'Adds about 22,000 documents to the migration in REQ-001.',
      timelineImpact: 'Adds 3 weeks to data migration and moves go-live from Dec 11 to Jan 8, 2027.',
      timelineBasis: 'estimate',
      effortHours: 120,
      estimateBasis: 'Trial extract of 500 quotes; attachments need manual mapping.',
      items: [{
        kind: 'modify_requirement',
        requirementId: req[1],
        proposedTitle: 'Contact and account data migration',
        proposedDescription: 'Migrate 48,000 contacts, 6,200 accounts and about 22,000 historical quotes from the legacy system. Merge duplicate records before go-live.',
        changeSummary: 'Add historical quotes to the migration',
      }],
    }));
    at('2026-09-15T18:00:00Z');
    await recordDecision(users.maya, await ctx(db, acme, users.maya), 'CR-002', {
      outcome: 'reject',
      reason: 'The effort would move go-live by three weeks. The legacy archive stays available read-only.',
      approverIds: [],
      assessmentRevision: 1,
    });

    // CR-003: partner referral source, approved -> REQ-002 v1.0 -> v1.1
    at('2026-09-16T15:10:00Z');
    await submitRequest(users.laura, await ctx(db, acme, users.laura), {
      title: 'Add a field for partner referral source',
      requestedChange: 'Add a field on leads to record which partner referred the lead.',
      reason: 'Marketing pays partner commissions based on referred leads.',
      onBehalfOf: null,
      requirementIds: [req[2]],
      isNewScope: false,
    });
    at('2026-09-17T15:00:00Z');
    await saveAssessment(users.maya, await ctx(db, acme, users.maya), 'CR-003', assessment({
      scopeImpact: 'Adds one field to lead capture in REQ-002.',
      timelineImpact: 'No change to milestones.',
      timelineBasis: 'confirmed',
      effortHours: 4,
      items: [{
        kind: 'modify_requirement',
        requirementId: req[2],
        proposedTitle: 'Lead capture and assignment rules',
        proposedDescription: 'Capture web and event leads, including the referring partner, and assign them by territory within 15 minutes.',
        changeSummary: 'Added partner referral source field',
      }],
    }));
    at('2026-09-17T19:30:00Z');
    await recordDecision(users.maya, await ctx(db, acme, users.maya), 'CR-003', { outcome: 'accept', reason: 'Minor configuration change.', approverIds: [uid.priya], assessmentRevision: 1 });
    at('2026-09-18T16:00:00Z');
    await respondToApproval(users.priya, await ctx(db, acme, users.priya), 'CR-003', { decisionId: await decisionId(db, p1.id, 3), response: 'approved', comment: 'Approved for marketing.' });
    at('2026-09-18T18:00:00Z');
    await createTask(users.maya, await ctx(db, acme, users.maya), { title: 'Add partner referral source field', requirementId: req[2], deliverableId: del[2], assigneeId: uid.sam, dueDate: '2026-10-02' });

    // CR-004: earlier go-live, clarification requested
    at('2026-09-22T16:40:00Z');
    await submitRequest(users.priya, await ctx(db, acme, users.priya), {
      title: 'Move go-live one week earlier',
      requestedChange: 'Move go-live from Dec 11 to Dec 4, 2026.',
      reason: 'Acme wants the system live before its year-end sales push.',
      onBehalfOf: null,
      requirementIds: [req[7]],
      isNewScope: false,
    });
    at('2026-09-23T17:00:00Z');
    await saveAssessment(users.maya, await ctx(db, acme, users.maya), 'CR-004', assessment({
      scopeImpact: 'May reduce training sessions in REQ-007.',
      timelineImpact: 'All milestones after Nov 6 move one week earlier.',
      timelineBasis: 'estimate',
      effortHours: null,
      estimateBasis: 'Depends on trainer and user availability; effort not yet estimated.',
      items: [{ kind: 'reference_requirement', requirementId: req[7], changeSummary: 'Training schedule would be compressed' }],
    }));
    at('2026-09-24T15:20:00Z');
    await recordDecision(users.maya, await ctx(db, acme, users.maya), 'CR-004', {
      outcome: 'clarify',
      reason: 'Can Acme release users for training during the week of Nov 23?',
      approverIds: [],
      assessmentRevision: null,
    });

    // ISS-002: in discussion
    at('2026-09-25T16:00:00Z');
    await flagIssue(users.daniel, await ctx(db, acme, users.daniel), { requirementId: req[6], description: 'The requirement does not say whether regional managers can see opportunities outside their own region.' });
    at('2026-09-25T16:05:00Z');
    await postIssueMessage(users.daniel, await ctx(db, acme, users.daniel), 'ISS-002', 'Access is defined by territory, but regions contain several territories. Which rule applies to regional managers?');
    at('2026-09-26T17:30:00Z');
    await postIssueMessage(users.priya, await ctx(db, acme, users.priya), 'ISS-002', 'Regional managers should see only their own region. Sales operations sees everything.');
    at('2026-09-29T15:10:00Z');
    await postIssueMessage(users.maya, await ctx(db, acme, users.maya), 'ISS-002', 'Thanks. This also affects the dashboard in CR-005. We will confirm it in the role matrix before closing this.');

    // CR-005: regional dashboard, accepted, awaiting Priya and Laura
    at('2026-09-28T16:00:00Z');
    await submitRequest(users.priya, await ctx(db, acme, users.priya), {
      title: 'Add a dashboard for regional sales managers',
      requestedChange: 'Add a dashboard for regional sales managers that shows pipeline, quota attainment, top opportunities, and rep activity for their own region.',
      reason: 'Acme is reorganizing sales into four regions in January. Regional managers need one place to track their region without building their own reports.',
      onBehalfOf: null,
      requirementIds: [req[5], req[6]],
      isNewScope: false,
    });
    at('2026-09-28T19:00:00Z');
    await postMessage(users.maya, await ctx(db, acme, users.maya), 'CR-005', 'How many regions and regional managers should the dashboard cover?');
    at('2026-09-29T14:30:00Z');
    await postMessage(users.priya, await ctx(db, acme, users.priya), 'CR-005', 'Four regions: West, Central, East, and Canada. Twelve regional managers in total.');
    at('2026-09-29T16:00:00Z');
    await addSpecialistInput(users.daniel, await ctx(db, acme, users.daniel), 'CR-005',
      'The dashboard can be built with standard CRM dashboard components. It needs a Region field on user records, which is already planned under REQ-006. Four widgets: pipeline by region, quota attainment, top 10 open opportunities, and rep activity. Estimate: 32 hours including testing.');
    at('2026-09-29T19:00:00Z');
    await saveAssessment(users.maya, await ctx(db, acme, users.maya), 'CR-005', assessment({
      scopeImpact: 'Adds one dashboard with four widgets to REQ-005 (Standard sales reporting). Adds one deliverable: Regional sales manager dashboard. No change to the five standard reports. Depends on the Region field in REQ-006.',
      timelineImpact: 'The Standard report pack (D-03) moves 3 working days, from Nov 13 to Nov 18, 2026. Go-live on Dec 11, 2026 is not affected.',
      timelineBasis: 'estimate',
      effortHours: 32,
      estimateBasis: 'Specialist estimate from Daniel Ortiz, Sep 29.',
      dependencies: 'Region field on user records (REQ-006).',
      openRisks: 'Regional visibility rule is still under discussion in ISS-002.',
      internalNotes: 'Keep the 3-day buffer; Daniel is also carrying the trial migration load.',
      items: [
        {
          kind: 'modify_requirement',
          requirementId: req[5],
          proposedTitle: 'Standard sales reporting',
          proposedDescription: 'Five standard reports: pipeline by stage, won/lost analysis, activity by rep, quarterly forecast, and lead source. The pipeline report is emailed to sales leads every Monday at 7:00 AM. A regional sales manager dashboard shows pipeline, quota attainment, top opportunities, and rep activity for the manager\'s own region.',
          changeSummary: 'Added regional sales manager dashboard',
        },
        { kind: 'reference_requirement', requirementId: req[6], changeSummary: 'Referenced only, no change (Region field already planned)' },
        { kind: 'change_deliverable_date', deliverableId: del[3], proposedDueDate: '2026-11-18', changeSummary: 'Standard report pack moves from Nov 13 to Nov 18' },
        { kind: 'add_deliverable', proposedName: 'Regional sales manager dashboard', proposedOwnerId: uid.daniel, proposedDueDate: '2026-11-18', changeSummary: 'New deliverable for the dashboard' },
      ],
      affected: { taskIds: [await taskId(db, p1.id, 6)], deliverableIds: [del[3]], stakeholderIds: [uid.daniel, uid.priya] },
    }));
    at('2026-09-30T16:30:00Z');
    await recordDecision(users.maya, await ctx(db, acme, users.maya), 'CR-005', {
      outcome: 'accept',
      reason: "The dashboard supports Acme's regional rollout and fits the reporting milestone with a 3-day extension. Go-live is not affected.",
      approverIds: [uid.priya, uid.laura],
      assessmentRevision: 1,
    });

    // CR-006: single sign-on, pending, not assessed
    at('2026-09-30T18:15:00Z');
    await submitRequest(users.laura, await ctx(db, acme, users.laura), {
      title: "Single sign-on with Acme's identity provider",
      requestedChange: "Users sign in to the CRM with Acme's identity provider instead of separate passwords.",
      reason: 'Acme IT policy requires single sign-on for all new business systems.',
      onBehalfOf: null,
      requirementIds: [req[6]],
      isNewScope: false,
    });

    // Work progress and risks through early October
    at('2026-10-01T15:00:00Z');
    await updateTask(users.sam, await ctx(db, acme, users.sam), 'T-009', { rowVersion: 1, status: 'done', progressNote: 'Field added in sandbox and on web forms.' });
    at('2026-10-02T15:30:00Z');
    await updateTask(users.daniel, await ctx(db, acme, users.daniel), 'T-002', { rowVersion: 1, status: 'in_progress', progressNote: 'Trial load 1 complete; duplicate merge rule applied.' });
    at('2026-10-02T16:00:00Z');
    await flagIssue(users.sam, await ctx(db, acme, users.sam), { requirementId: req[5], description: 'The quarterly forecast report does not say whether it uses fiscal or calendar quarters.' });
    at('2026-10-05T15:00:00Z');
    await updateTask(users.sam, await ctx(db, acme, users.sam), 'T-003', { rowVersion: 1, status: 'done', progressNote: 'Assignment rules tested with 200 sample leads.' });
    await updateTask(users.daniel, await ctx(db, acme, users.daniel), 'T-004', { rowVersion: 1, status: 'in_progress', progressNote: 'Stages configured; probabilities pending sign-off.' });
    at('2026-10-06T17:00:00Z');
    await updateTask(users.sam, await ctx(db, acme, users.sam), 'T-005', { rowVersion: 1, status: 'blocked', blocker: 'Waiting for Acme IT to grant Microsoft 365 admin consent.' });
    at('2026-10-07T15:00:00Z');
    await updateTask(users.daniel, await ctx(db, acme, users.daniel), 'T-006', { rowVersion: 1, status: 'in_progress', progressNote: 'Three of five standard reports built.' });

    at('2026-08-18T15:00:00Z');
    await createRisk(users.maya, await ctx(db, acme, users.maya), { title: 'Legacy duplicate records', description: 'Duplicate contacts in the legacy system could inflate migrated record counts.', severity: 'low', ownerId: uid.daniel, requestId: null, requirementId: req[1] });
    at('2026-08-25T15:10:00Z');
    await updateRisk(users.maya, await ctx(db, acme, users.maya), 'RSK-001', { status: 'resolved', resolution: 'Duplicate rule agreed in ISS-001.' });
    at('2026-09-24T16:00:00Z');
    await createRisk(users.maya, await ctx(db, acme, users.maya), { title: 'Earlier go-live would compress training', description: 'If CR-004 is accepted, training for 85 users must fit into fewer sessions.', severity: 'medium', ownerId: uid.maya, requestId: await requestId(db, p1.id, 4), requirementId: req[7] });
    at('2026-09-29T15:30:00Z');
    await createRisk(users.maya, await ctx(db, acme, users.maya), { title: 'Regional access rule undecided', description: 'ISS-002 is unresolved; the role matrix and the regional dashboard in CR-005 depend on it.', severity: 'medium', ownerId: uid.maya, requestId: await requestId(db, p1.id, 5), requirementId: req[6] });
    await updateRisk(users.maya, await ctx(db, acme, users.maya), 'RSK-003', { status: 'mitigating' });
    at('2026-10-06T17:30:00Z');
    await createRisk(users.maya, await ctx(db, acme, users.maya), { title: 'Microsoft 365 admin consent delayed', description: 'Without admin consent by Oct 16, the email and calendar sync slips and the UAT sandbox (D-02, Nov 6) is at risk.', severity: 'high', ownerId: uid.sam, requestId: null, requirementId: req[4] });

    /* ============ Other workspaces ============ */
    at('2026-09-21T15:00:00Z');
    await createProject(users.maya, {
      name: 'Borealis Health Patient Portal',
      description: 'Patient self-service portal for appointment booking and records.',
      clientOrgId: orgIds['Borealis Health'],
      status: 'planning',
      startDate: '2026-11-02',
      goLiveDate: null,
      members: [
        { userId: uid.sam, role: 'specialist' },
        { userId: uid.grace, role: 'client' },
      ],
    });

    at('2026-07-06T15:00:00Z');
    const { code: kestrel } = await createProject(users.jonas, {
      name: 'Kestrel Logistics ERP Rollout',
      description: 'ERP finance and inventory rollout across three warehouses.',
      clientOrgId: orgIds['Kestrel Logistics'],
      status: 'active',
      startDate: '2026-07-06',
      goLiveDate: '2027-02-01',
      members: [
        { userId: uid.daniel, role: 'specialist' },
        { userId: uid.ravi, role: 'client' },
      ],
    });
    const p3 = await ctx(db, kestrel, users.jonas);
    at('2026-07-20T16:00:00Z');
    await recordBaseline(users.jonas, p3.id, {
      approvedByName: 'Ravi Patel, Operations Director, Kestrel Logistics',
      approvedOn: '2026-07-20',
      requirements: [
        { title: 'General ledger setup', ownerId: uid.jonas, description: 'Chart of accounts for three legal entities with monthly close.' },
        { title: 'Warehouse inventory tracking', ownerId: uid.daniel, description: 'Bin-level inventory for three warehouses with cycle counts.' },
        { title: 'Purchase order approvals', ownerId: uid.daniel, description: 'Two-step approval for purchase orders above $10,000.' },
      ],
      deliverables: [{ name: 'Finance configuration workbook', ownerId: uid.jonas, dueDate: '2026-09-30' }],
    });
    at('2026-09-14T16:00:00Z');
    await submitRequest(users.ravi, await ctx(db, kestrel, users.ravi), {
      title: 'Add a fourth warehouse',
      requestedChange: 'Include the new Reno warehouse in inventory tracking.',
      reason: 'The Reno site opens in January.',
      onBehalfOf: null,
      requirementIds: [],
      isNewScope: false,
    });

    at('2026-05-04T15:00:00Z');
    await createProject(users.aisha, {
      name: 'Harbor Credit Union Onboarding',
      description: 'Member onboarding workflow and document capture.',
      clientOrgId: orgIds['Harbor Credit Union'],
      status: 'on_hold',
      startDate: '2026-05-04',
      goLiveDate: null,
      members: [{ userId: uid.elena, role: 'client' }],
    });
    at('2026-02-02T15:00:00Z');
    await createProject(users.jonas, {
      name: 'Summit Retail POS Upgrade',
      description: 'Point-of-sale upgrade for 40 stores.',
      clientOrgId: orgIds['Summit Retail Group'],
      status: 'completed',
      startDate: '2026-02-02',
      goLiveDate: '2026-06-15',
      members: [{ userId: uid.owen, role: 'client' }, { userId: uid.tom, role: 'account_manager' }],
    });
  } finally {
    setClock(null);
  }
  return { users: USERS.map((u) => u.email), password };
}

/* ---------------- helpers ---------------- */

/** The acting user's real project context, exactly as the API middleware would build it. */
async function ctx(db: Db, code: string, user: SessionUser): Promise<ProjectContext> {
  const p = (await one(
    db,
    `SELECT p.id, p.code, p.name, p.client_org_id, p.provider_org_id, m.role FROM projects p
       JOIN project_memberships m ON m.project_id = p.id AND m.user_id = $2 WHERE p.code = $1`,
    [code, user.id],
  ))!;
  return { id: p.id, code: p.code, name: p.name, clientOrgId: p.client_org_id, providerOrgId: p.provider_org_id, role: p.role };
}

/** Maps sequence number -> id for a project's records. */
async function ids(db: Db, projectId: number, table: 'requirements' | 'deliverables') {
  const rows = (await db.query(`SELECT id, seq FROM ${table} WHERE project_id = $1`, [projectId])).rows;
  return Object.fromEntries(rows.map((r) => [r.seq, r.id])) as Record<number, number>;
}
async function decisionId(db: Db, projectId: number, requestSeq: number) {
  return (await one<{ id: number }>(
    db,
    `SELECT d.id FROM change_decisions d JOIN client_requests r ON r.id = d.request_id
      WHERE r.project_id = $1 AND r.seq = $2 AND d.cycle_status = 'awaiting'`,
    [projectId, requestSeq],
  ))!.id;
}
async function requestId(db: Db, projectId: number, seq: number) {
  return (await one<{ id: number }>(db, 'SELECT id FROM client_requests WHERE project_id = $1 AND seq = $2', [projectId, seq]))!.id;
}
async function taskId(db: Db, projectId: number, seq: number) {
  return (await one<{ id: number }>(db, 'SELECT id FROM implementation_tasks WHERE project_id = $1 AND seq = $2', [projectId, seq]))!.id;
}

function assessment(a: Partial<AssessmentInput> & Pick<AssessmentInput, 'scopeImpact' | 'timelineImpact'>): AssessmentInput {
  return {
    expectedRevision: 0,
    timelineBasis: 'estimate',
    effortHours: null,
    estimateBasis: null,
    dependencies: null,
    openRisks: null,
    internalNotes: null,
    items: [],
    affected: { taskIds: [], deliverableIds: [], stakeholderIds: [] },
    ...a,
  };
}
