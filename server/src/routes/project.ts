import { Router } from 'express';
import { z } from 'zod';
import { assertCan, projectContext } from '../auth/middleware.js';
import { getPool, query } from '../db/pool.js';
import { permissionsFor, ROLES, ROLE_LABEL } from '../domain/permissions.js';
import {
  addMember,
  changeMemberRole,
  directory,
  getProjectDetail,
  listMembers,
  PROJECT_STATUSES,
  removeMember,
  updateProject,
} from '../domain/projects.js';
import {
  addSpecialistInput,
  getRequestDetail,
  listRequests,
  postMessage,
  REQUEST_STATUSES,
  saveAssessment,
  submitRequest,
} from '../domain/requests.js';
import { completenessErrors, draftSchema, getRequirementDetail, getScopeOverview, listRequirements, recordBaseline, saveDraft } from '../domain/scope.js';
import { recordDecision, respondToApproval } from '../domain/workflow.js';
import {
  createRisk,
  createTask,
  flagIssue,
  getIssue,
  listIssues,
  listRisks,
  listTasks,
  postIssueMessage,
  TASK_STATUSES,
  updateIssueStatus,
  updateRisk,
  updateTask,
} from '../domain/work.js';
import { activity, dashboard, scopeChangeReport } from '../domain/insights.js';
import { badRequest } from '../lib/errors.js';
import { now } from '../lib/clock.js';
import { id, isoDate, optionalDate, optionalText, parse, text } from '../lib/validation.js';

export const projectRouter = Router({ mergeParams: true });
projectRouter.use(projectContext);

/* ---------------- project & team ---------------- */

projectRouter.get('/', async (req, res) => {
  const p = req.project!;
  const counts = (await query(
    getPool(),
    `SELECT
       (SELECT COUNT(*)::int FROM client_requests WHERE project_id = $1
          AND status IN ('pending', 'clarification_requested', 'awaiting_client_approval')) AS "openRequests",
       (SELECT COUNT(*)::int FROM client_approvals a JOIN change_decisions d ON d.id = a.decision_id
          JOIN client_requests r ON r.id = d.request_id
         WHERE r.project_id = $1 AND d.cycle_status = 'awaiting' AND a.response = 'pending' AND a.approver_id = $2) AS "awaitingMyApproval",
       (SELECT COUNT(*)::int FROM requirement_issues WHERE project_id = $1 AND status <> 'resolved') AS "openIssues",
       EXISTS (SELECT 1 FROM approved_scopes WHERE project_id = $1) AS "baselineRecorded"`,
    [p.id, req.user!.id],
  ))[0];
  res.json({
    project: await getProjectDetail(p.id),
    role: p.role,
    roleLabel: ROLE_LABEL[p.role],
    permissions: permissionsFor(p.role),
    counts,
  });
});

const projectUpdateSchema = z.object({
  name: text('Project name', 200).optional(),
  description: optionalText(2000),
  status: z.enum(PROJECT_STATUSES).optional(),
  phase: optionalText(200),
  startDate: optionalDate('Start date'),
  goLiveDate: optionalDate('Go-live date'),
  nextMilestone: optionalText(200),
  nextMilestoneDate: optionalDate('Milestone date'),
});

projectRouter.patch('/', async (req, res) => {
  assertCan(req, 'manageProject');
  const raw = parse(projectUpdateSchema, req.body);
  // Only apply keys the caller actually sent.
  const input = Object.fromEntries(Object.entries(raw).filter(([k]) => k in req.body));
  await updateProject(req.user!, req.project!.id, input);
  res.json({ ok: true });
});

projectRouter.get('/members', async (req, res) => {
  res.json({ members: await listMembers(req.project!.id) });
});

projectRouter.get('/directory', async (req, res) => {
  assertCan(req, 'manageMembers');
  res.json({ people: await directory(req.project!.providerOrgId, req.project!.clientOrgId) });
});

const memberSchema = z.object({ userId: id, role: z.enum(ROLES) });
projectRouter.post('/members', async (req, res) => {
  assertCan(req, 'manageMembers');
  await addMember(req.user!, req.project!.id, parse(memberSchema, req.body));
  res.status(201).json({ ok: true });
});
projectRouter.patch('/members/:userId', async (req, res) => {
  assertCan(req, 'manageMembers');
  const { role } = parse(z.object({ role: z.enum(ROLES) }), req.body);
  await changeMemberRole(req.user!, req.project!.id, { userId: parse(id, req.params.userId), role });
  res.json({ ok: true });
});
projectRouter.delete('/members/:userId', async (req, res) => {
  assertCan(req, 'manageMembers');
  await removeMember(req.user!, req.project!.id, parse(id, req.params.userId));
  res.json({ ok: true });
});

/* ---------------- approved scope & requirements (UC2, UC7) ---------------- */

projectRouter.get('/scope', async (req, res) => {
  res.json(await getScopeOverview(req.project!.id, req.project!.role));
});
projectRouter.put('/scope/draft', async (req, res) => {
  assertCan(req, 'recordBaseline');
  const draft = parse(draftSchema, req.body);
  await saveDraft(req.user!, req.project!.id, draft);
  res.json({ ok: true, completeness: await completenessErrors(getPool(), req.project!.id, draft) });
});
projectRouter.post('/scope/record', async (req, res) => {
  assertCan(req, 'recordBaseline');
  res.status(201).json(await recordBaseline(req.user!, req.project!.id, parse(draftSchema, req.body)));
});

projectRouter.get('/requirements', async (req, res) => {
  res.json({ requirements: await listRequirements(req.project!.id) });
});
projectRouter.get('/requirements/:key', async (req, res) => {
  res.json(await getRequirementDetail(req.project!.id, String(req.params.key)));
});

/** Small lookup lists used by forms (requirements, deliverables, tasks, people). */
projectRouter.get('/lookups', async (req, res) => {
  const pid = req.project!.id;
  const db = getPool();
  const [requirements, deliverables, members] = await Promise.all([
    query(
      db,
      `SELECT q.id, 'REQ-' || lpad(q.seq::text, 3, '0') AS key, v.title, q.status, v.major, v.minor, v.description, v.owner_id AS "ownerId"
         FROM requirements q JOIN requirement_versions v ON v.id = q.current_version_id WHERE q.project_id = $1 ORDER BY q.seq`,
      [pid],
    ),
    query(
      db,
      `SELECT id, 'D-' || lpad(seq::text, 2, '0') AS key, name, due_date AS "dueDate" FROM deliverables WHERE project_id = $1 ORDER BY seq`,
      [pid],
    ),
    listMembers(pid),
  ]);
  const tasks = permissionsFor(req.project!.role).viewTasks
    ? await query(db, `SELECT id, 'T-' || lpad(seq::text, 3, '0') AS key, title FROM implementation_tasks WHERE project_id = $1 ORDER BY seq`, [pid])
    : [];
  res.json({
    requirements: requirements.map((r) => ({ ...r, version: `v${r.major}.${r.minor}` })),
    deliverables,
    members,
    tasks,
  });
});

/* ---------------- requests (UC3, UC4, UC10) ---------------- */

const submitSchema = z.object({
  title: optionalText(200),
  requestedChange: text('Requested change', 5000),
  reason: text('Reason for the change', 5000),
  onBehalfOf: id.nullable().optional().transform((v) => v ?? null),
  requirementIds: z.array(id).max(50).default([]),
  isNewScope: z.boolean().default(false),
});
projectRouter.post('/requests', async (req, res) => {
  res.status(201).json(await submitRequest(req.user!, req.project!, parse(submitSchema, req.body)));
});

const listSchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: z.enum(REQUEST_STATUSES).optional().or(z.literal('').transform(() => undefined)),
  submitterId: id.optional().or(z.literal('').transform(() => undefined)),
  mine: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
projectRouter.get('/requests', async (req, res) => {
  res.json(await listRequests(req.project!, req.user!.id, parse(listSchema, req.query)));
});
projectRouter.get('/requests/:key', async (req, res) => {
  res.json(await getRequestDetail(req.project!, req.user!, String(req.params.key)));
});
projectRouter.post('/requests/:key/messages', async (req, res) => {
  const { body } = parse(z.object({ body: text('Message', 5000) }), req.body);
  res.status(201).json(await postMessage(req.user!, req.project!, String(req.params.key), body));
});
projectRouter.post('/requests/:key/specialist-input', async (req, res) => {
  const { body } = parse(z.object({ body: text('Specialist input', 5000) }), req.body);
  await addSpecialistInput(req.user!, req.project!, String(req.params.key), body);
  res.status(201).json({ ok: true });
});

const itemSchema = z.object({
  kind: z.enum([
    'modify_requirement',
    'add_requirement',
    'retire_requirement',
    'reference_requirement',
    'add_deliverable',
    'change_deliverable_date',
  ]),
  requirementId: id.nullable().optional(),
  proposedTitle: optionalText(200),
  proposedDescription: optionalText(5000),
  proposedOwnerId: id.nullable().optional(),
  deliverableId: id.nullable().optional(),
  proposedName: optionalText(200),
  proposedDueDate: optionalDate('Due date'),
  changeSummary: text('Change summary', 500),
});
const assessmentSchema = z.object({
  expectedRevision: z.number().int().min(0),
  scopeImpact: text('Scope impact', 5000),
  timelineImpact: text('Timeline impact', 5000),
  timelineBasis: z.enum(['estimate', 'confirmed', 'none']).default('estimate'),
  // null = unknown (distinct from 0 hours).
  effortHours: z.number().min(0, 'Effort cannot be negative.').max(100000).nullable().default(null),
  estimateBasis: optionalText(2000),
  dependencies: optionalText(2000),
  openRisks: optionalText(2000),
  internalNotes: optionalText(5000),
  items: z.array(itemSchema).max(50).default([]),
  affected: z
    .object({
      taskIds: z.array(id).max(100).default([]),
      deliverableIds: z.array(id).max(100).default([]),
      stakeholderIds: z.array(id).max(100).default([]),
    })
    .default({ taskIds: [], deliverableIds: [], stakeholderIds: [] }),
});
projectRouter.post('/requests/:key/assessment', async (req, res) => {
  res.status(201).json(await saveAssessment(req.user!, req.project!, String(req.params.key), parse(assessmentSchema, req.body)));
});

const decisionSchema = z.object({
  outcome: z.enum(['accept', 'reject', 'clarify'], { error: 'Choose a decision.' }),
  reason: text('Reason for the decision', 5000),
  approverIds: z.array(id).max(20).default([]),
  assessmentRevision: z.number().int().min(0).nullable().default(null),
});
projectRouter.post('/requests/:key/decision', async (req, res) => {
  res.status(201).json(await recordDecision(req.user!, req.project!, String(req.params.key), parse(decisionSchema, req.body)));
});

const approvalSchema = z.object({
  decisionId: id,
  response: z.enum(['approved', 'declined']),
  comment: optionalText(2000),
});
projectRouter.post('/requests/:key/approval', async (req, res) => {
  res.json(await respondToApproval(req.user!, req.project!, String(req.params.key), parse(approvalSchema, req.body)));
});

/** Proposals awaiting client approval, for the Client Approvals screen. */
projectRouter.get('/approvals', async (req, res) => {
  const rows = await query(
    getPool(),
    `SELECT r.seq, r.title, d.id AS "decisionId", d.decided_at AS "decidedAt", u.name AS "decidedBy",
            COUNT(a.id)::int AS required, COUNT(a.id) FILTER (WHERE a.response = 'approved')::int AS received,
            bool_or(a.approver_id = $2 AND a.response = 'pending') AS "awaitingMe",
            string_agg(au.name, ', ' ORDER BY au.name) AS approvers
       FROM change_decisions d JOIN client_requests r ON r.id = d.request_id JOIN users u ON u.id = d.decided_by
       JOIN client_approvals a ON a.decision_id = d.id JOIN users au ON au.id = a.approver_id
      WHERE r.project_id = $1 AND d.cycle_status = 'awaiting'
      GROUP BY r.seq, r.title, d.id, d.decided_at, u.name ORDER BY d.decided_at`,
    [req.project!.id, req.user!.id],
  );
  res.json({ approvals: rows.map((r) => ({ ...r, key: `CR-${String(r.seq).padStart(3, '0')}` })) });
});

/* ---------------- issues (UC8) ---------------- */

projectRouter.get('/issues', async (req, res) => {
  res.json({ issues: await listIssues(req.project!.id) });
});
projectRouter.post('/issues', async (req, res) => {
  const input = parse(z.object({ requirementId: id, description: text('Description', 5000) }), req.body);
  res.status(201).json(await flagIssue(req.user!, req.project!, input));
});
projectRouter.get('/issues/:key', async (req, res) => {
  res.json(await getIssue(req.project!, String(req.params.key)));
});
projectRouter.post('/issues/:key/messages', async (req, res) => {
  const { body } = parse(z.object({ body: text('Message', 5000) }), req.body);
  await postIssueMessage(req.user!, req.project!, String(req.params.key), body);
  res.status(201).json({ ok: true });
});
projectRouter.patch('/issues/:key', async (req, res) => {
  const input = parse(
    z.object({ status: z.enum(['open', 'in_discussion', 'resolved']), resolution: optionalText(5000) }),
    req.body,
  );
  await updateIssueStatus(req.user!, req.project!, String(req.params.key), input);
  res.json({ ok: true });
});

/* ---------------- assigned work (UC9) ---------------- */

projectRouter.get('/tasks', async (req, res) => {
  assertCan(req, 'viewTasks');
  const f = parse(
    z.object({
      assigneeId: id.optional().or(z.literal('').transform(() => undefined)),
      status: z.enum(TASK_STATUSES).optional().or(z.literal('').transform(() => undefined)),
      mine: z.enum(['true', 'false']).optional(),
    }),
    req.query,
  );
  res.json({ tasks: await listTasks(req.project!.id, { assigneeId: f.mine === 'true' ? req.user!.id : f.assigneeId, status: f.status }) });
});
const taskSchema = z.object({
  title: text('Title', 200),
  requirementId: id.nullable().default(null),
  deliverableId: id.nullable().default(null),
  assigneeId: id.nullable().default(null),
  dueDate: optionalDate('Due date'),
});
projectRouter.post('/tasks', async (req, res) => {
  res.status(201).json(await createTask(req.user!, req.project!, parse(taskSchema, req.body)));
});
const taskUpdateSchema = z.object({
  rowVersion: z.number().int().positive(),
  title: text('Title', 200).optional(),
  requirementId: id.nullable().optional(),
  deliverableId: id.nullable().optional(),
  assigneeId: id.nullable().optional(),
  dueDate: optionalDate('Due date').optional(),
  status: z.enum(TASK_STATUSES).optional(),
  blocker: optionalText(2000),
  progressNote: optionalText(2000),
});
projectRouter.patch('/tasks/:key', async (req, res) => {
  const raw = parse(taskUpdateSchema, req.body);
  const input = Object.fromEntries(Object.entries(raw).filter(([k]) => k in req.body)) as typeof raw;
  res.json(await updateTask(req.user!, req.project!, String(req.params.key), input));
});

/* ---------------- risks, dashboard, activity, report (UC11, FR12) ---------------- */

projectRouter.get('/risks', async (req, res) => {
  assertCan(req, 'viewRisks');
  res.json({ risks: await listRisks(req.project!.id) });
});
const riskSchema = z.object({
  title: text('Title', 200),
  description: text('Description', 5000),
  severity: z.enum(['low', 'medium', 'high']),
  ownerId: id.nullable().default(null),
  requestId: id.nullable().default(null),
  requirementId: id.nullable().default(null),
});
projectRouter.post('/risks', async (req, res) => {
  res.status(201).json(await createRisk(req.user!, req.project!, parse(riskSchema, req.body)));
});
projectRouter.patch('/risks/:key', async (req, res) => {
  const raw = parse(
    riskSchema.partial().extend({ status: z.enum(['open', 'mitigating', 'resolved']).optional(), resolution: optionalText(5000) }),
    req.body,
  );
  const input = Object.fromEntries(Object.entries(raw).filter(([k]) => k in req.body));
  await updateRisk(req.user!, req.project!, String(req.params.key), input);
  res.json({ ok: true });
});

projectRouter.get('/dashboard', async (req, res) => {
  res.json(await dashboard(req.project!));
});
projectRouter.get('/activity', async (req, res) => {
  res.json({ events: await activity(req.project!, 100) });
});

projectRouter.get('/report', async (req, res) => {
  assertCan(req, 'viewReport');
  const p = parse(
    z.object({
      from: isoDate('Period start'),
      to: isoDate('Period end'),
      asOf: optionalDate('Status as of'),
    }),
    req.query,
  );
  // A cutoff in the future cannot be reconstructed; it would only relabel today's state.
  if (p.asOf && p.asOf > now().toISOString().slice(0, 10))
    throw badRequest('Status as of cannot be in the future.', { asOf: 'Choose today or an earlier date.' });
  res.json(await scopeChangeReport(req.project!, req.user!, p));
});
