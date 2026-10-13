import { getPool, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../lib/audit.js';
import { now } from '../lib/clock.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { formatKey, parseKey } from '../lib/keys.js';
import { nextSeq } from '../lib/seq.js';
import type { ProjectContext, SessionUser } from '../auth/middleware.js';
import { can } from './permissions.js';

async function requirementInProject(db: Db, projectId: number, requirementId: number) {
  const r = await one<{ id: number; seq: number }>(db, 'SELECT id, seq FROM requirements WHERE id = $1 AND project_id = $2', [
    requirementId,
    projectId,
  ]);
  if (!r) throw badRequest('Select a requirement in this project.', { requirementId: 'Select a requirement in this project.' });
  return r;
}

async function staffMember(db: Db, projectId: number, userId: number, field: string) {
  const ok = await one(db, `SELECT 1 FROM project_memberships WHERE project_id = $1 AND user_id = $2 AND role <> 'client'`, [
    projectId,
    userId,
  ]);
  if (!ok) throw badRequest('Choose a member of the project team.', { [field]: 'Choose a member of the project team.' });
}

/* ------------------------------------------------------------------ */
/* UC8 — requirement issues                                            */
/* ------------------------------------------------------------------ */

export async function listIssues(projectId: number) {
  const rows = await query(
    getPool(),
    `SELECT i.seq, i.description, i.status, i.flagged_at AS "flaggedAt", fu.name AS "flaggedBy",
            q.seq AS "requirementSeq", v.title AS "requirementTitle", i.resolved_at AS "resolvedAt",
            (SELECT COUNT(*)::int FROM issue_clarifications c WHERE c.issue_id = i.id) AS "messageCount"
       FROM requirement_issues i
       JOIN users fu ON fu.id = i.flagged_by
       JOIN requirements q ON q.id = i.requirement_id
       JOIN requirement_versions v ON v.id = q.current_version_id
      WHERE i.project_id = $1
      ORDER BY CASE i.status WHEN 'resolved' THEN 1 ELSE 0 END, i.seq DESC`,
    [projectId],
  );
  return rows.map((r) => ({ ...r, key: formatKey('issue', r.seq), requirementKey: formatKey('requirement', r.requirementSeq) }));
}

async function loadIssue(db: Db, projectId: number, key: string, forUpdate = false) {
  const seq = parseKey('issue', key);
  if (seq === null) throw notFound('Issue not found.');
  const row = await one(db, `SELECT * FROM requirement_issues WHERE project_id = $1 AND seq = $2 ${forUpdate ? 'FOR UPDATE' : ''}`, [
    projectId,
    seq,
  ]);
  if (!row) throw notFound('Issue not found.');
  return row;
}

export async function getIssue(project: ProjectContext, key: string) {
  const db = getPool();
  const i = await loadIssue(db, project.id, key);
  const meta = (await one(
    db,
    `SELECT fu.name AS "flaggedBy", ru.name AS "resolvedBy", q.seq AS "requirementSeq", v.title AS "requirementTitle"
       FROM requirement_issues i JOIN users fu ON fu.id = i.flagged_by LEFT JOIN users ru ON ru.id = i.resolved_by
       JOIN requirements q ON q.id = i.requirement_id JOIN requirement_versions v ON v.id = q.current_version_id
      WHERE i.id = $1`,
    [i.id],
  ))!;
  const messages = await query(
    db,
    `SELECT c.id, c.body, c.created_at AS "createdAt", u.name AS "authorName", pm.role AS "authorRole"
       FROM issue_clarifications c JOIN users u ON u.id = c.author_id
       LEFT JOIN project_memberships pm ON pm.project_id = $2 AND pm.user_id = u.id
      WHERE c.issue_id = $1 ORDER BY c.created_at, c.id`,
    [i.id, project.id],
  );
  return {
    key: formatKey('issue', i.seq),
    description: i.description,
    status: i.status,
    flaggedAt: i.flagged_at,
    flaggedBy: meta.flaggedBy,
    requirementKey: formatKey('requirement', meta.requirementSeq),
    requirementTitle: meta.requirementTitle,
    resolution: i.resolution,
    resolvedBy: meta.resolvedBy,
    resolvedAt: i.resolved_at,
    messages,
    viewer: {
      canPost: can(project.role, 'postIssueClarification'),
      canUpdateStatus: can(project.role, 'updateIssueStatus'),
    },
  };
}

export async function flagIssue(actor: SessionUser, project: ProjectContext, input: { requirementId: number; description: string }) {
  if (!can(project.role, 'flagIssue')) throw forbidden('Only the project team can flag requirement issues.');
  return tx(async (db) => {
    const req = await requirementInProject(db, project.id, input.requirementId);
    const seq = await nextSeq(db, 'requirement_issues', project.id);
    const row = (await one<{ id: number }>(
      db,
      `INSERT INTO requirement_issues (project_id, seq, requirement_id, description, flagged_by, flagged_at)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [project.id, seq, req.id, input.description, actor.id, now()],
    ))!;
    const key = formatKey('issue', seq);
    await audit(db, {
      projectId: project.id,
      entityType: 'issue',
      entityId: row.id,
      entityKey: key,
      action: 'issue.flagged',
      summary: `${actor.name} flagged ${key} on ${formatKey('requirement', req.seq)}.`,
      actorId: actor.id,
    });
    return { key };
  });
}

export async function postIssueMessage(actor: SessionUser, project: ProjectContext, key: string, body: string) {
  if (!can(project.role, 'postIssueClarification')) throw forbidden('Your role has read-only access to issue discussions.');
  await tx(async (db) => {
    const i = await loadIssue(db, project.id, key, true);
    if (i.status === 'resolved') throw conflict('This issue is resolved. Reopen it before adding to the discussion.');
    await db.query('INSERT INTO issue_clarifications (issue_id, author_id, body, created_at) VALUES ($1,$2,$3,$4)', [
      i.id,
      actor.id,
      body,
      now(),
    ]);
    // The first reply moves an open issue into discussion.
    if (i.status === 'open') await db.query(`UPDATE requirement_issues SET status = 'in_discussion' WHERE id = $1`, [i.id]);
    await audit(db, {
      projectId: project.id,
      entityType: 'issue',
      entityId: i.id,
      entityKey: formatKey('issue', i.seq),
      action: 'issue.message',
      summary: `${actor.name} added to the discussion on ${formatKey('issue', i.seq)}.`,
      actorId: actor.id,
    });
  });
}

export async function updateIssueStatus(
  actor: SessionUser,
  project: ProjectContext,
  key: string,
  input: { status: 'open' | 'in_discussion' | 'resolved'; resolution: string | null },
) {
  if (!can(project.role, 'updateIssueStatus')) throw forbidden('Only the project team can change issue status.');
  await tx(async (db) => {
    const i = await loadIssue(db, project.id, key, true);
    const k = formatKey('issue', i.seq);
    if (input.status === 'resolved') {
      if (!input.resolution)
        throw badRequest('Record what was decided and who confirmed it.', { resolution: 'Resolution is required to resolve an issue.' });
      await db.query(
        `UPDATE requirement_issues SET status = 'resolved', resolution = $2, resolved_by = $3, resolved_at = $4 WHERE id = $1`,
        [i.id, input.resolution, actor.id, now()],
      );
    } else {
      // Reopening keeps the previous resolution in the audit trail only.
      await db.query(
        `UPDATE requirement_issues SET status = $2, resolution = NULL, resolved_by = NULL, resolved_at = NULL WHERE id = $1`,
        [i.id, input.status],
      );
    }
    await audit(db, {
      projectId: project.id,
      entityType: 'issue',
      entityId: i.id,
      entityKey: k,
      action: input.status === 'resolved' ? 'issue.resolved' : 'issue.status',
      summary:
        input.status === 'resolved'
          ? `${actor.name} resolved ${k}: ${input.resolution}`
          : `${actor.name} set ${k} to ${input.status === 'open' ? 'Open' : 'In Discussion'}.`,
      actorId: actor.id,
      data: i.resolution ? { previousResolution: i.resolution } : undefined,
    });
  });
}

/* ------------------------------------------------------------------ */
/* UC9 — assigned work                                                 */
/* ------------------------------------------------------------------ */

export const TASK_STATUSES = ['not_started', 'in_progress', 'blocked', 'done'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export async function listTasks(projectId: number, filters: { assigneeId?: number; status?: TaskStatus }) {
  const params: unknown[] = [projectId];
  const where = ['t.project_id = $1'];
  if (filters.assigneeId) {
    params.push(filters.assigneeId);
    where.push(`t.assignee_id = $${params.length}`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`t.status = $${params.length}`);
  }
  const rows = await query(
    getPool(),
    `SELECT t.id, t.seq, t.title, t.status, t.blocker, t.progress_note AS "progressNote", t.due_date AS "dueDate",
            t.updated_at AS "updatedAt", t.row_version AS "rowVersion",
            t.assignee_id AS "assigneeId", a.name AS "assigneeName", ub.name AS "updatedBy",
            q.id AS "requirementId", q.seq AS "requirementSeq", d.id AS "deliverableId", d.seq AS "deliverableSeq",
            qv.major AS "reqMajor", qv.minor AS "reqMinor", qv.recorded_at AS "requirementVersionDate", q.status AS "requirementStatus",
            -- Changes whose assessment named this task as affected work: applied ones and ones still awaiting approval.
            (SELECT COALESCE(json_agg(json_build_object(
                      'requestSeq', r.seq, 'scopeChangeSeq', sc.seq, 'effectiveAt', sc.effective_at, 'state', dc.cycle_status)
                      ORDER BY dc.decided_at), '[]'::json)
               FROM assessment_affected af
               JOIN change_decisions dc ON dc.assessment_id = af.assessment_id AND dc.cycle_status IN ('applied', 'awaiting')
               JOIN client_requests r ON r.id = dc.request_id
               LEFT JOIN scope_changes sc ON sc.decision_id = dc.id
              WHERE af.entity_type = 'task' AND af.entity_id = t.id) AS "affectedBy"
       FROM implementation_tasks t
       LEFT JOIN users a ON a.id = t.assignee_id
       LEFT JOIN users ub ON ub.id = t.updated_by
       LEFT JOIN requirements q ON q.id = t.requirement_id
       LEFT JOIN requirement_versions qv ON qv.id = q.current_version_id
       LEFT JOIN deliverables d ON d.id = t.deliverable_id
      WHERE ${where.join(' AND ')}
      ORDER BY t.seq`,
    params,
  );
  return rows.map((t) => ({
    ...t,
    key: formatKey('task', t.seq),
    requirementKey: t.requirementSeq ? formatKey('requirement', t.requirementSeq) : null,
    requirementVersion: t.reqMajor != null ? `v${t.reqMajor}.${t.reqMinor}` : null,
    // The requirement changed after this task was last updated: the assignee should re-read it.
    requirementChangedSinceUpdate: !!t.requirementVersionDate && new Date(t.requirementVersionDate) > new Date(t.updatedAt),
    affectedBy: (t.affectedBy as any[]).map((a) => ({
      requestKey: formatKey('request', a.requestSeq),
      scopeChangeKey: a.scopeChangeSeq ? formatKey('scopeChange', a.scopeChangeSeq) : null,
      effectiveAt: a.effectiveAt,
      state: a.state as 'applied' | 'awaiting',
    })),
    deliverableKey: t.deliverableSeq ? formatKey('deliverable', t.deliverableSeq) : null,
  }));
}

export interface TaskInput {
  title: string;
  requirementId: number | null;
  deliverableId: number | null;
  assigneeId: number | null;
  dueDate: string | null;
}

async function validateTaskRefs(db: Db, projectId: number, input: Partial<TaskInput>) {
  if (input.requirementId) await requirementInProject(db, projectId, input.requirementId);
  if (input.deliverableId) {
    const d = await one(db, 'SELECT 1 FROM deliverables WHERE id = $1 AND project_id = $2', [input.deliverableId, projectId]);
    if (!d) throw badRequest('Select a deliverable in this project.', { deliverableId: 'Select a deliverable in this project.' });
  }
  if (input.assigneeId) await staffMember(db, projectId, input.assigneeId, 'assigneeId');
}

export async function createTask(actor: SessionUser, project: ProjectContext, input: TaskInput) {
  if (!can(project.role, 'manageTasks')) throw forbidden('Only the project manager can create and assign work.');
  return tx(async (db) => {
    await validateTaskRefs(db, project.id, input);
    const seq = await nextSeq(db, 'implementation_tasks', project.id);
    const at = now();
    const row = (await one<{ id: number }>(
      db,
      `INSERT INTO implementation_tasks (project_id, seq, title, requirement_id, deliverable_id, assignee_id, due_date, updated_by, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [project.id, seq, input.title, input.requirementId, input.deliverableId, input.assigneeId, input.dueDate, actor.id, at],
    ))!;
    const key = formatKey('task', seq);
    await audit(db, {
      projectId: project.id,
      entityType: 'task',
      entityId: row.id,
      entityKey: key,
      action: 'task.created',
      summary: `${actor.name} created ${key}: ${input.title}.`,
      actorId: actor.id,
      clientVisible: false,
    });
    return { key };
  });
}

export interface TaskUpdate extends Partial<TaskInput> {
  rowVersion: number;
  status?: TaskStatus;
  blocker?: string | null;
  progressNote?: string | null;
}

const ASSIGNMENT_FIELDS = ['title', 'requirementId', 'deliverableId', 'assigneeId', 'dueDate'] as const;

export async function updateTask(actor: SessionUser, project: ProjectContext, key: string, input: TaskUpdate) {
  if (!can(project.role, 'updateTaskProgress')) throw forbidden('Your role cannot update assigned work.');
  return tx(async (db) => {
    const seq = parseKey('task', key);
    const t = seq === null ? undefined : await one(db, 'SELECT * FROM implementation_tasks WHERE project_id = $1 AND seq = $2 FOR UPDATE', [project.id, seq]);
    if (!t) throw notFound('Task not found.');
    const isManager = project.role === 'manager';
    if (!isManager) {
      if (t.assignee_id !== actor.id) throw forbidden('You can only update tasks assigned to you.');
      if (ASSIGNMENT_FIELDS.some((f) => input[f] !== undefined))
        throw forbidden('Only the project manager can change task assignment, title, links or due date.');
    }
    if (input.rowVersion !== t.row_version)
      throw conflict('This task was updated by someone else while you were editing. Reload to see the latest version.', 'stale_edit');
    await validateTaskRefs(db, project.id, input);

    const status: TaskStatus = input.status ?? t.status;
    const blocker = input.blocker !== undefined ? input.blocker : t.blocker;
    if (status === 'blocked' && !blocker) throw badRequest('Describe the blocker.', { blocker: 'A blocker description is required when a task is blocked.' });

    const next = {
      title: input.title ?? t.title,
      requirement_id: input.requirementId !== undefined ? input.requirementId : t.requirement_id,
      deliverable_id: input.deliverableId !== undefined ? input.deliverableId : t.deliverable_id,
      assignee_id: input.assigneeId !== undefined ? input.assigneeId : t.assignee_id,
      due_date: input.dueDate !== undefined ? input.dueDate : t.due_date,
      status,
      // Clear the blocker once work is no longer blocked unless a new one was supplied.
      blocker: status === 'blocked' ? blocker : input.blocker ?? null,
      progress_note: input.progressNote !== undefined ? input.progressNote : t.progress_note,
    };
    await db.query(
      `UPDATE implementation_tasks SET title=$2, requirement_id=$3, deliverable_id=$4, assignee_id=$5, due_date=$6, status=$7,
              blocker=$8, progress_note=$9, updated_by=$10, updated_at=$11, row_version = row_version + 1
        WHERE id = $1`,
      [t.id, next.title, next.requirement_id, next.deliverable_id, next.assignee_id, next.due_date, next.status, next.blocker, next.progress_note, actor.id, now()],
    );
    const k = formatKey('task', t.seq);
    const label: Record<TaskStatus, string> = { not_started: 'Not Started', in_progress: 'In Progress', blocked: 'Blocked', done: 'Done' };
    await audit(db, {
      projectId: project.id,
      entityType: 'task',
      entityId: t.id,
      entityKey: k,
      action: 'task.updated',
      summary:
        status !== t.status
          ? `${actor.name} moved ${k} to ${label[status]}${status === 'blocked' ? `: ${next.blocker}` : ''}.`
          : `${actor.name} updated ${k}.`,
      actorId: actor.id,
      clientVisible: false,
    });
    return { key: k, rowVersion: t.row_version + 1 };
  });
}

/* ------------------------------------------------------------------ */
/* Project risks (UC11)                                                */
/* ------------------------------------------------------------------ */

export async function listRisks(projectId: number) {
  const rows = await query(
    getPool(),
    `SELECT k.id, k.seq, k.title, k.description, k.severity, k.status, k.resolution, k.updated_at AS "updatedAt",
            k.owner_id AS "ownerId", o.name AS "ownerName", r.seq AS "requestSeq", q.seq AS "requirementSeq",
            k.request_id AS "requestId", k.requirement_id AS "requirementId"
       FROM project_risks k LEFT JOIN users o ON o.id = k.owner_id
       LEFT JOIN client_requests r ON r.id = k.request_id LEFT JOIN requirements q ON q.id = k.requirement_id
      WHERE k.project_id = $1
      ORDER BY CASE k.status WHEN 'resolved' THEN 1 ELSE 0 END,
               CASE k.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, k.seq`,
    [projectId],
  );
  return rows.map((k) => ({
    ...k,
    key: formatKey('risk', k.seq),
    requestKey: k.requestSeq ? formatKey('request', k.requestSeq) : null,
    requirementKey: k.requirementSeq ? formatKey('requirement', k.requirementSeq) : null,
  }));
}

export interface RiskInput {
  title: string;
  description: string;
  severity: 'low' | 'medium' | 'high';
  ownerId: number | null;
  requestId: number | null;
  requirementId: number | null;
}

async function validateRiskRefs(db: Db, projectId: number, input: Partial<RiskInput>) {
  if (input.ownerId) await staffMember(db, projectId, input.ownerId, 'ownerId');
  if (input.requirementId) await requirementInProject(db, projectId, input.requirementId);
  if (input.requestId) {
    const r = await one(db, 'SELECT 1 FROM client_requests WHERE id = $1 AND project_id = $2', [input.requestId, projectId]);
    if (!r) throw badRequest('Select a request in this project.', { requestId: 'Select a request in this project.' });
  }
}

export async function createRisk(actor: SessionUser, project: ProjectContext, input: RiskInput) {
  if (!can(project.role, 'manageRisks')) throw forbidden('Only the project manager can manage risks.');
  return tx(async (db) => {
    await validateRiskRefs(db, project.id, input);
    const seq = await nextSeq(db, 'project_risks', project.id);
    const at = now();
    const row = (await one<{ id: number }>(
      db,
      `INSERT INTO project_risks (project_id, seq, title, description, severity, owner_id, request_id, requirement_id, created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING id`,
      [project.id, seq, input.title, input.description, input.severity, input.ownerId, input.requestId, input.requirementId, actor.id, at],
    ))!;
    const key = formatKey('risk', seq);
    await audit(db, {
      projectId: project.id,
      entityType: 'risk',
      entityId: row.id,
      entityKey: key,
      action: 'risk.created',
      summary: `${actor.name} recorded ${key} (${input.severity}): ${input.title}.`,
      actorId: actor.id,
      clientVisible: false,
    });
    return { key };
  });
}

export async function updateRisk(
  actor: SessionUser,
  project: ProjectContext,
  key: string,
  input: Partial<RiskInput> & { status?: 'open' | 'mitigating' | 'resolved'; resolution?: string | null },
) {
  if (!can(project.role, 'manageRisks')) throw forbidden('Only the project manager can manage risks.');
  await tx(async (db) => {
    const seq = parseKey('risk', key);
    const k = seq === null ? undefined : await one(db, 'SELECT * FROM project_risks WHERE project_id = $1 AND seq = $2 FOR UPDATE', [project.id, seq]);
    if (!k) throw notFound('Risk not found.');
    await validateRiskRefs(db, project.id, input);
    const status = input.status ?? k.status;
    const resolution = input.resolution !== undefined ? input.resolution : k.resolution;
    if (status === 'resolved' && !resolution) throw badRequest('Describe how the risk was resolved.', { resolution: 'Resolution is required.' });
    await db.query(
      `UPDATE project_risks SET title=$2, description=$3, severity=$4, owner_id=$5, request_id=$6, requirement_id=$7,
              status=$8, resolution=$9, updated_at=$10 WHERE id = $1`,
      [
        k.id,
        input.title ?? k.title,
        input.description ?? k.description,
        input.severity ?? k.severity,
        input.ownerId !== undefined ? input.ownerId : k.owner_id,
        input.requestId !== undefined ? input.requestId : k.request_id,
        input.requirementId !== undefined ? input.requirementId : k.requirement_id,
        status,
        status === 'resolved' ? resolution : null,
        now(),
      ],
    );
    const rk = formatKey('risk', k.seq);
    await audit(db, {
      projectId: project.id,
      entityType: 'risk',
      entityId: k.id,
      entityKey: rk,
      action: status === 'resolved' && k.status !== 'resolved' ? 'risk.resolved' : 'risk.updated',
      summary: status === 'resolved' && k.status !== 'resolved' ? `${actor.name} resolved ${rk}.` : `${actor.name} updated ${rk}.`,
      actorId: actor.id,
      clientVisible: false,
    });
  });
}
