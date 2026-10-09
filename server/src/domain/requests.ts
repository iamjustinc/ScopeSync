import type { PoolClient } from 'pg';
import { getPool, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../lib/audit.js';
import { now } from '../lib/clock.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { formatKey, parseKey, versionLabel } from '../lib/keys.js';
import { nextSeq } from '../lib/seq.js';
import type { ProjectContext, SessionUser } from '../auth/middleware.js';
import { can } from './permissions.js';

export const REQUEST_STATUSES = [
  'pending',
  'clarification_requested',
  'awaiting_client_approval',
  'approved',
  'rejected',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];
export const OPEN_STATUSES: RequestStatus[] = ['pending', 'clarification_requested', 'awaiting_client_approval'];
export const STATUS_LABEL: Record<RequestStatus, string> = {
  pending: 'Pending',
  clarification_requested: 'Clarification Requested',
  awaiting_client_approval: 'Awaiting Client Approval',
  approved: 'Approved',
  rejected: 'Rejected',
};

export interface RequestRow {
  id: number;
  project_id: number;
  seq: number;
  title: string;
  requested_change: string;
  reason: string;
  is_new_scope: boolean;
  submitted_by: number;
  on_behalf_of: number | null;
  submitted_at: Date;
  status: RequestStatus;
  status_reason: string | null;
  follows_request_id: number | null;
}

export async function loadRequest(db: Db, projectId: number, key: string, forUpdate = false): Promise<RequestRow> {
  const seq = parseKey('request', key);
  if (seq === null) throw notFound('Request not found.');
  const row = await one<RequestRow>(
    db,
    `SELECT * FROM client_requests WHERE project_id = $1 AND seq = $2 ${forUpdate ? 'FOR UPDATE' : ''}`,
    [projectId, seq],
  );
  if (!row) throw notFound('Request not found.');
  return row;
}

export async function setStatus(
  db: PoolClient,
  req: RequestRow,
  status: RequestStatus,
  actorId: number | null,
  reason: string | null,
) {
  const at = now();
  await db.query('UPDATE client_requests SET status = $2, status_reason = $3, updated_at = $4 WHERE id = $1', [
    req.id,
    status,
    reason,
    at,
  ]);
  await db.query(
    'INSERT INTO request_status_history (request_id, status, reason, actor_id, changed_at) VALUES ($1,$2,$3,$4,$5)',
    [req.id, status, reason, actorId, at],
  );
  req.status = status;
  req.status_reason = reason;
}

const isTerminal = (s: RequestStatus) => s === 'approved' || s === 'rejected';
const requestKey = (r: { seq: number }) => formatKey('request', r.seq);

/** Short summary derived from the requested change when the submitter leaves it blank. */
export function deriveTitle(change: string): string {
  const first = change.split(/(?<=[.!?])\s|\n/)[0].trim();
  return first.length <= 90 ? first.replace(/[.]$/, '') : first.slice(0, 87).trimEnd() + '…';
}

/* ------------------------------------------------------------------ */
/* UC3 — submit                                                        */
/* ------------------------------------------------------------------ */

export interface SubmitInput {
  title: string | null;
  requestedChange: string;
  reason: string;
  onBehalfOf: number | null;
  requirementIds: number[];
  isNewScope: boolean;
  followsRequestId?: number | null;
}

export async function submitRequest(actor: SessionUser, project: ProjectContext, input: SubmitInput) {
  if (!can(project.role, 'submitRequest')) throw forbidden('Your role cannot submit change requests.');
  return tx(async (db) => {
    let onBehalfOf: number | null = null;
    if (input.onBehalfOf) {
      if (project.role !== 'manager') throw forbidden('Only a project manager can submit on behalf of a client.');
      const member = await one(
        db,
        `SELECT 1 FROM project_memberships WHERE project_id = $1 AND user_id = $2 AND role = 'client'`,
        [project.id, input.onBehalfOf],
      );
      if (!member) throw badRequest('Choose a client stakeholder on this project.', { onBehalfOf: 'Not a client on this project.' });
      onBehalfOf = input.onBehalfOf;
    }
    const reqIds = [...new Set(input.requirementIds)];
    if (reqIds.length) {
      const found = await query<{ id: number }>(
        db,
        `SELECT id FROM requirements WHERE project_id = $1 AND id = ANY($2::bigint[])`,
        [project.id, reqIds],
      );
      if (found.length !== reqIds.length)
        throw badRequest('One of the related requirements does not belong to this project.', {
          requirementIds: 'Unknown requirement.',
        });
    }
    if (input.followsRequestId) {
      const prior = await one<{ status: RequestStatus }>(
        db,
        'SELECT status FROM client_requests WHERE id = $1 AND project_id = $2',
        [input.followsRequestId, project.id],
      );
      if (!prior || (prior.status !== 'approved' && prior.status !== 'rejected'))
        throw badRequest('A follow-up must reference a closed (approved or rejected) request in this project.', {
          followsRequestId: 'Choose a closed request in this project.',
        });
    }
    const seq = await nextSeq(db, 'client_requests', project.id);
    const at = now();
    const title = input.title || deriveTitle(input.requestedChange);
    const row = (await one<RequestRow>(
      db,
      `INSERT INTO client_requests (project_id, seq, title, requested_change, reason, is_new_scope, submitted_by, on_behalf_of, submitted_at, updated_at, follows_request_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9,$10) RETURNING *`,
      [project.id, seq, title, input.requestedChange, input.reason, input.isNewScope, actor.id, onBehalfOf, at, input.followsRequestId ?? null],
    ))!;
    for (const rid of reqIds)
      await db.query('INSERT INTO request_requirement_links (request_id, requirement_id) VALUES ($1,$2)', [row.id, rid]);
    await db.query(
      'INSERT INTO request_status_history (request_id, status, reason, actor_id, changed_at) VALUES ($1,$2,$3,$4,$5)',
      [row.id, 'pending', 'Submitted', actor.id, at],
    );
    const key = requestKey(row);
    await audit(db, {
      projectId: project.id,
      entityType: 'request',
      entityId: row.id,
      entityKey: key,
      action: 'request.submitted',
      summary: `${actor.name} submitted ${key}: ${title}.`,
      actorId: actor.id,
    });
    return { key, status: row.status, submittedAt: row.submitted_at };
  });
}

/* ------------------------------------------------------------------ */
/* UC10 — list and track                                               */
/* ------------------------------------------------------------------ */

export interface ListFilters {
  q?: string;
  status?: RequestStatus;
  submitterId?: number;
  mine?: boolean;
}

export async function listRequests(project: ProjectContext, userId: number, f: ListFilters) {
  const params: unknown[] = [project.id];
  const where = ['r.project_id = $1'];
  if (f.status) {
    params.push(f.status);
    where.push(`r.status = $${params.length}`);
  }
  if (f.submitterId) {
    params.push(f.submitterId);
    where.push(`(r.submitted_by = $${params.length} OR r.on_behalf_of = $${params.length})`);
  }
  if (f.mine) {
    params.push(userId);
    where.push(`(r.submitted_by = $${params.length} OR r.on_behalf_of = $${params.length})`);
  }
  if (f.q) {
    const seq = parseKey('request', f.q);
    params.push(`%${f.q.replace(/[\\%_]/g, (c) => '\\' + c)}%`);
    const textCond = `(r.title ILIKE $${params.length} OR r.requested_change ILIKE $${params.length})`;
    if (seq !== null) {
      params.push(seq);
      where.push(`(${textCond} OR r.seq = $${params.length})`);
    } else where.push(textCond);
  }
  const rows = await query(
    getPool(),
    `SELECT r.id, r.seq, r.title, r.status, r.submitted_at AS "submittedAt", r.is_new_scope AS "isNewScope",
            s.id AS "submitterId", s.name AS "submitterName", ob.id AS "onBehalfOfId", ob.name AS "onBehalfOfName",
            (SELECT string_agg('REQ-' || lpad(q.seq::text, 3, '0'), ', ' ORDER BY q.seq)
               FROM request_requirement_links l JOIN requirements q ON q.id = l.requirement_id
              WHERE l.request_id = r.id) AS "requirementKeys"
       FROM client_requests r
       JOIN users s ON s.id = r.submitted_by
       LEFT JOIN users ob ON ob.id = r.on_behalf_of
      WHERE ${where.join(' AND ')}
      ORDER BY r.submitted_at DESC, r.seq DESC`,
    params,
  );
  const total = (await one<{ n: number }>(getPool(), 'SELECT COUNT(*)::int AS n FROM client_requests WHERE project_id = $1', [
    project.id,
  ]))!.n;
  const submitters = await query(
    getPool(),
    `SELECT DISTINCT u.id, u.name FROM client_requests r
       JOIN users u ON u.id = r.submitted_by OR u.id = r.on_behalf_of
      WHERE r.project_id = $1 ORDER BY u.name`,
    [project.id],
  );
  return { total, submitters, requests: rows.map((r) => ({ ...r, key: requestKey(r) })) };
}

/* ------------------------------------------------------------------ */
/* Assessment read helpers                                             */
/* ------------------------------------------------------------------ */

export async function assessmentWithItems(db: Db, assessmentId: number, includeInternal: boolean) {
  const a = await one(
    db,
    `SELECT a.id, a.revision, a.scope_impact AS "scopeImpact", a.timeline_impact AS "timelineImpact",
            a.timeline_basis AS "timelineBasis", a.effort_hours AS "effortHours", a.estimate_basis AS "estimateBasis",
            a.dependencies, a.open_risks AS "openRisks", a.internal_notes AS "internalNotes",
            a.assessed_at AS "assessedAt", u.id AS "assessedById", u.name AS "assessedBy"
       FROM impact_assessments a JOIN users u ON u.id = a.assessed_by WHERE a.id = $1`,
    [assessmentId],
  );
  if (!a) return null;
  if (!includeInternal) delete a.internalNotes;
  const items = await query(
    db,
    `SELECT i.id, i.position, i.kind, i.requirement_id AS "requirementId", rq.seq AS "requirementSeq",
            i.base_version_id AS "baseVersionId", bv.major AS "baseMajor", bv.minor AS "baseMinor",
            bv.title AS "baseTitle", bv.description AS "baseDescription",
            i.proposed_title AS "proposedTitle", i.proposed_description AS "proposedDescription",
            i.proposed_owner_id AS "proposedOwnerId", pu.name AS "proposedOwnerName",
            i.deliverable_id AS "deliverableId", dl.seq AS "deliverableSeq", dl.name AS "deliverableName",
            i.proposed_name AS "proposedName", i.base_due_date AS "baseDueDate", i.proposed_due_date AS "proposedDueDate",
            i.change_summary AS "changeSummary",
            rq.current_version_id AS "currentVersionId", cv.major AS "currentMajor", cv.minor AS "currentMinor",
            cv.title AS "currentTitle"
       FROM assessment_items i
       LEFT JOIN requirements rq ON rq.id = i.requirement_id
       LEFT JOIN requirement_versions bv ON bv.id = i.base_version_id
       LEFT JOIN requirement_versions cv ON cv.id = rq.current_version_id
       LEFT JOIN users pu ON pu.id = i.proposed_owner_id
       LEFT JOIN deliverables dl ON dl.id = i.deliverable_id
      WHERE i.assessment_id = $1 ORDER BY i.position`,
    [assessmentId],
  );
  const affected = await query(
    db,
    `SELECT x.entity_type AS "type", x.entity_id AS "id",
            CASE x.entity_type
              WHEN 'task' THEN (SELECT 'T-' || lpad(t.seq::text, 3, '0') || ' ' || t.title FROM implementation_tasks t WHERE t.id = x.entity_id)
              WHEN 'deliverable' THEN (SELECT 'D-' || lpad(d.seq::text, 2, '0') || ' ' || d.name FROM deliverables d WHERE d.id = x.entity_id)
              ELSE (SELECT u.name FROM users u WHERE u.id = x.entity_id) END AS label
       FROM assessment_affected x WHERE x.assessment_id = $1 ORDER BY x.entity_type, x.entity_id`,
    [assessmentId],
  );
  return {
    ...a,
    items: items.map((i) => ({
      ...i,
      requirementKey: i.requirementSeq ? formatKey('requirement', i.requirementSeq) : null,
      deliverableKey: i.deliverableSeq ? formatKey('deliverable', i.deliverableSeq) : null,
      baseVersion: i.baseMajor != null ? versionLabel(i.baseMajor, i.baseMinor) : null,
      currentVersion: i.currentMajor != null ? versionLabel(i.currentMajor, i.currentMinor) : null,
      proposedVersion:
        i.kind === 'modify_requirement' || i.kind === 'retire_requirement'
          ? versionLabel(i.baseMajor, i.baseMinor + 1)
          : i.kind === 'add_requirement'
            ? 'v1.0'
            : i.kind === 'reference_requirement'
              ? versionLabel(i.baseMajor, i.baseMinor)
              : null,
      // True when approved scope moved on after this proposal was written.
      stale: i.baseVersionId != null && i.baseVersionId !== i.currentVersionId,
    })),
    // Assigned work is internal; clients see affected deliverables and stakeholders only.
    affected: includeInternal ? affected : affected.filter((x) => x.type !== 'task'),
  };
}

async function currentAssessmentId(db: Db, requestId: number): Promise<{ id: number; revision: number } | undefined> {
  return one(db, 'SELECT id, revision FROM impact_assessments WHERE request_id = $1 ORDER BY revision DESC LIMIT 1', [
    requestId,
  ]);
}

/* ------------------------------------------------------------------ */
/* Request detail                                                      */
/* ------------------------------------------------------------------ */

export async function getRequestDetail(project: ProjectContext, user: SessionUser, key: string) {
  const db = getPool();
  const r = await loadRequest(db, project.id, key);
  const internal = can(project.role, 'viewInternalNotes');

  const people = await query(
    db,
    `SELECT u.id, u.name, u.title, o.name AS org FROM users u JOIN organizations o ON o.id = u.organization_id
      WHERE u.id = ANY($1::bigint[])`,
    [[r.submitted_by, r.on_behalf_of].filter(Boolean)],
  );
  const person = (id: number | null) => people.find((p) => p.id === id) ?? null;

  const links = await query(
    db,
    `SELECT q.id, q.seq, v.title, v.major, v.minor
       FROM request_requirement_links l JOIN requirements q ON q.id = l.requirement_id
       JOIN requirement_versions v ON v.id = q.current_version_id
      WHERE l.request_id = $1 ORDER BY q.seq`,
    [r.id],
  );

  const messages = await query(
    db,
    `SELECT m.id, m.kind, m.body, m.created_at AS "createdAt", u.name AS "authorName", u.id AS "authorId",
            pm.role AS "authorRole"
       FROM request_messages m JOIN users u ON u.id = m.author_id
       LEFT JOIN project_memberships pm ON pm.project_id = $2 AND pm.user_id = u.id
      WHERE m.request_id = $1 ORDER BY m.created_at, m.id`,
    [r.id, project.id],
  );

  // INTERNAL — omitted entirely for client stakeholders.
  const specialistInputs = internal
    ? await query(
        db,
        `SELECT s.id, s.body, s.created_at AS "createdAt", u.name AS "authorName"
           FROM specialist_inputs s JOIN users u ON u.id = s.author_id
          WHERE s.request_id = $1 ORDER BY s.created_at, s.id`,
        [r.id],
      )
    : undefined;

  const cur = await currentAssessmentId(db, r.id);
  const assessment = cur ? await assessmentWithItems(db, cur.id, internal) : null;
  const assessmentHistory = await query(
    db,
    `SELECT a.revision, a.assessed_at AS "assessedAt", u.name AS "assessedBy"
       FROM impact_assessments a JOIN users u ON u.id = a.assessed_by WHERE a.request_id = $1 ORDER BY a.revision DESC`,
    [r.id],
  );

  const decisionRows = await query(
    db,
    `SELECT d.id, d.outcome, d.reason, d.decided_at AS "decidedAt", u.name AS "decidedBy",
            d.cycle_status AS "cycleStatus", d.cycle_closed_at AS "cycleClosedAt", d.cycle_note AS "cycleNote",
            d.assessment_id AS "assessmentId", a.revision AS "assessmentRevision"
       FROM change_decisions d JOIN users u ON u.id = d.decided_by
       LEFT JOIN impact_assessments a ON a.id = d.assessment_id
      WHERE d.request_id = $1 ORDER BY d.decided_at, d.id`,
    [r.id],
  );
  const approvals = await query(
    db,
    `SELECT a.id, a.decision_id AS "decisionId", a.approver_id AS "approverId", u.name AS "approverName",
            u.title AS "approverTitle", o.name AS "approverOrg", a.response, a.comment, a.responded_at AS "respondedAt"
       FROM client_approvals a JOIN users u ON u.id = a.approver_id JOIN organizations o ON o.id = u.organization_id
      WHERE a.decision_id = ANY($1::bigint[]) ORDER BY u.name`,
    [decisionRows.map((d) => d.id)],
  );
  const decisions = decisionRows.map((d) => ({ ...d, approvals: approvals.filter((a) => a.decisionId === d.id) }));

  const openCycle = decisions.find((d) => d.cycleStatus === 'awaiting') ?? null;
  const proposal = openCycle ? await assessmentWithItems(db, openCycle.assessmentId, internal) : null;
  const scopeChange = await one(
    db,
    `SELECT sc.seq, sc.effective_at AS "effectiveAt", sc.description FROM scope_changes sc WHERE sc.request_id = $1`,
    [r.id],
  );
  const scopeChangeItems = scopeChange
    ? await query(
        db,
        `SELECT i.kind, q.seq AS "requirementSeq", fv.major AS "fromMajor", fv.minor AS "fromMinor",
                tv.major AS "toMajor", tv.minor AS "toMinor", d.seq AS "deliverableSeq", i.before_value AS "before", i.after_value AS "after"
           FROM scope_change_items i
           JOIN scope_changes sc ON sc.id = i.scope_change_id
           LEFT JOIN requirements q ON q.id = i.requirement_id
           LEFT JOIN requirement_versions fv ON fv.id = i.from_version_id
           LEFT JOIN requirement_versions tv ON tv.id = i.to_version_id
           LEFT JOIN deliverables d ON d.id = i.deliverable_id
          WHERE sc.request_id = $1 ORDER BY i.id`,
        [r.id],
      )
    : [];

  const follows = r.follows_request_id
    ? await one(db, 'SELECT seq, title, status FROM client_requests WHERE id = $1', [r.follows_request_id])
    : null;
  const followUps = await query(db, 'SELECT seq, title, status FROM client_requests WHERE follows_request_id = $1 ORDER BY seq', [r.id]);

  const myApproval = openCycle?.approvals.find((a: any) => a.approverId === user.id) ?? null;
  const managers = await query<{ name: string }>(
    db,
    `SELECT u.name FROM project_memberships m JOIN users u ON u.id = m.user_id
      WHERE m.project_id = $1 AND m.role = 'manager' ORDER BY u.name`,
    [project.id],
  );

  return {
    key: requestKey(r),
    title: r.title,
    requestedChange: r.requested_change,
    reason: r.reason,
    isNewScope: r.is_new_scope,
    followsRequest: follows ? { key: requestKey(follows), title: follows.title, status: follows.status } : null,
    followUps: followUps.map((f) => ({ key: requestKey(f), title: f.title, status: f.status })),
    status: r.status,
    statusReason: r.status_reason,
    submittedAt: r.submitted_at,
    submittedBy: person(r.submitted_by),
    onBehalfOf: person(r.on_behalf_of),
    linkedRequirements: links.map((l) => ({
      id: l.id,
      key: formatKey('requirement', l.seq),
      title: l.title,
      currentVersion: versionLabel(l.major, l.minor),
    })),
    messages,
    specialistInputs,
    assessment,
    assessmentHistory,
    decisions,
    openCycle,
    proposal,
    scopeChange: scopeChange
      ? {
          key: formatKey('scopeChange', scopeChange.seq),
          effectiveAt: scopeChange.effectiveAt,
          description: scopeChange.description,
          items: scopeChangeItems.map((i) => ({
            ...i,
            requirementKey: i.requirementSeq ? formatKey('requirement', i.requirementSeq) : null,
            deliverableKey: i.deliverableSeq ? formatKey('deliverable', i.deliverableSeq) : null,
            fromVersion: i.fromMajor != null ? versionLabel(i.fromMajor, i.fromMinor) : null,
            toVersion: i.toMajor != null ? versionLabel(i.toMajor, i.toMinor) : null,
          })),
        }
      : null,
    nextAction: nextAction(r, !!assessment, openCycle, managers.map((m) => m.name), person),
    viewer: {
      canMessage: can(project.role, 'postRequestMessage') && !isTerminal(r.status),
      canAddSpecialistInput: can(project.role, 'addSpecialistInput') && !isTerminal(r.status),
      canAssess: can(project.role, 'saveAssessment') && !isTerminal(r.status),
      canDecide: can(project.role, 'recordDecision') && (r.status === 'pending' || r.status === 'clarification_requested'),
      canRespond: project.role === 'client' && !!myApproval && myApproval.response === 'pending',
      myApproval,
      seesInternal: internal,
    },
  };
}

function nextAction(
  r: RequestRow,
  assessed: boolean,
  openCycle: any,
  managers: string[],
  person: (id: number | null) => { name: string } | null,
): { text: string; owner: string } | null {
  const mgr = managers.join(', ') || 'Project manager';
  switch (r.status) {
    case 'pending':
      return assessed
        ? { text: 'Review the assessment and record a decision.', owner: mgr }
        : { text: 'Assess the scope and timeline impact.', owner: mgr };
    case 'clarification_requested':
      return {
        text: 'Answer the clarification question.',
        owner: (person(r.on_behalf_of) ?? person(r.submitted_by))?.name ?? 'Client',
      };
    case 'awaiting_client_approval': {
      const outstanding = (openCycle?.approvals ?? []).filter((a: any) => a.response === 'pending').map((a: any) => a.approverName);
      return { text: `Obtain the required client approvals (${outstanding.length} outstanding).`, owner: outstanding.join(', ') };
    }
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Clarification messages and specialist input                         */
/* ------------------------------------------------------------------ */

export async function postMessage(actor: SessionUser, project: ProjectContext, key: string, body: string) {
  if (!can(project.role, 'postRequestMessage')) throw forbidden('Your role has read-only access to clarifications.');
  return tx(async (db) => {
    const r = await loadRequest(db, project.id, key, true);
    if (isTerminal(r.status)) throw conflict('This request is closed.');
    const isClientAnswer = project.role === 'client' && r.status === 'clarification_requested';
    const kind = isClientAnswer ? 'response' : project.role === 'client' ? 'comment' : 'comment';
    await db.query('INSERT INTO request_messages (request_id, author_id, kind, body, created_at) VALUES ($1,$2,$3,$4,$5)', [
      r.id,
      actor.id,
      kind,
      body,
      now(),
    ]);
    if (isClientAnswer) await setStatus(db, r, 'pending', actor.id, 'Clarification provided by the client');
    await audit(db, {
      projectId: project.id,
      entityType: 'request',
      entityId: r.id,
      entityKey: requestKey(r),
      action: isClientAnswer ? 'request.clarified' : 'request.message',
      summary: isClientAnswer
        ? `${actor.name} answered the clarification question on ${requestKey(r)}.`
        : `${actor.name} added to the clarification discussion on ${requestKey(r)}.`,
      actorId: actor.id,
    });
    return { status: r.status };
  });
}

export async function addSpecialistInput(actor: SessionUser, project: ProjectContext, key: string, body: string) {
  if (!can(project.role, 'addSpecialistInput')) throw forbidden();
  await tx(async (db) => {
    const r = await loadRequest(db, project.id, key, true);
    if (isTerminal(r.status)) throw conflict('This request is closed.');
    await db.query('INSERT INTO specialist_inputs (request_id, author_id, body, created_at) VALUES ($1,$2,$3,$4)', [
      r.id,
      actor.id,
      body,
      now(),
    ]);
    await audit(db, {
      projectId: project.id,
      entityType: 'request',
      entityId: r.id,
      entityKey: requestKey(r),
      action: 'request.specialist_input',
      summary: `${actor.name} added internal specialist input on ${requestKey(r)}.`,
      actorId: actor.id,
      clientVisible: false,
    });
  });
}

/* ------------------------------------------------------------------ */
/* UC4 — save impact assessment (never touches approved scope)          */
/* ------------------------------------------------------------------ */

export interface AssessmentItemInput {
  kind:
    | 'modify_requirement'
    | 'add_requirement'
    | 'retire_requirement'
    | 'reference_requirement'
    | 'add_deliverable'
    | 'change_deliverable_date';
  requirementId?: number | null;
  proposedTitle?: string | null;
  proposedDescription?: string | null;
  proposedOwnerId?: number | null;
  deliverableId?: number | null;
  proposedName?: string | null;
  proposedDueDate?: string | null;
  changeSummary: string;
}

export interface AssessmentInput {
  expectedRevision: number;
  scopeImpact: string;
  timelineImpact: string;
  timelineBasis: 'estimate' | 'confirmed' | 'none';
  effortHours: number | null;
  estimateBasis: string | null;
  dependencies: string | null;
  openRisks: string | null;
  internalNotes: string | null;
  items: AssessmentItemInput[];
  affected: { taskIds: number[]; deliverableIds: number[]; stakeholderIds: number[] };
}

export async function saveAssessment(actor: SessionUser, project: ProjectContext, key: string, input: AssessmentInput) {
  if (!can(project.role, 'saveAssessment')) throw forbidden('Only the project manager can save the binding impact assessment.');
  return tx(async (db) => {
    const r = await loadRequest(db, project.id, key, true);
    if (isTerminal(r.status)) throw conflict('This request is closed; submit a new request for further changes.');
    const cur = await currentAssessmentId(db, r.id);
    const currentRevision = cur?.revision ?? 0;
    if (input.expectedRevision !== currentRevision)
      throw conflict(
        `Someone saved a newer assessment (revision ${currentRevision}) while you were editing. Reload to see it before saving.`,
        'stale_edit',
      );

    const staff = new Set(
      (
        await query<{ user_id: number }>(
          db,
          `SELECT user_id FROM project_memberships WHERE project_id = $1 AND role <> 'client'`,
          [project.id],
        )
      ).map((x) => x.user_id),
    );
    const members = new Set(
      (await query<{ user_id: number }>(db, 'SELECT user_id FROM project_memberships WHERE project_id = $1', [project.id])).map(
        (x) => x.user_id,
      ),
    );

    // Resolve and validate each proposed item against current approved scope.
    const resolved: Array<AssessmentItemInput & { baseVersionId: number | null; baseDueDate: string | null }> = [];
    const fields: Record<string, string> = {};
    const seenReq = new Set<number>();
    for (const [i, item] of input.items.entries()) {
      const f = (k: string, msg: string) => (fields[`items.${i}.${k}`] = msg);
      let baseVersionId: number | null = null;
      let baseDueDate: string | null = null;
      if (['modify_requirement', 'retire_requirement', 'reference_requirement'].includes(item.kind)) {
        const req = item.requirementId
          ? await one<{ id: number; status: string; current_version_id: number }>(
              db,
              'SELECT id, status, current_version_id FROM requirements WHERE id = $1 AND project_id = $2',
              [item.requirementId, project.id],
            )
          : undefined;
        if (!req) f('requirementId', 'Select a requirement in this project.');
        else {
          if (req.status === 'retired' && item.kind !== 'reference_requirement') f('requirementId', 'This requirement is retired.');
          if (seenReq.has(req.id)) f('requirementId', 'Each requirement can appear only once in a proposal.');
          seenReq.add(req.id);
          baseVersionId = req.current_version_id;
        }
      }
      if (item.kind === 'modify_requirement' || item.kind === 'add_requirement') {
        if (!item.proposedTitle) f('proposedTitle', 'Proposed title is required.');
        if (!item.proposedDescription) f('proposedDescription', 'Proposed description is required.');
      }
      if (item.kind === 'add_requirement' && !item.proposedOwnerId) f('proposedOwnerId', 'Owner is required.');
      if (item.proposedOwnerId && !staff.has(item.proposedOwnerId)) f('proposedOwnerId', 'Owner must be a project team member.');
      if (item.kind === 'add_deliverable') {
        if (!item.proposedName) f('proposedName', 'Deliverable name is required.');
        if (!item.proposedOwnerId) f('proposedOwnerId', 'Owner is required.');
        if (!item.proposedDueDate) f('proposedDueDate', 'Due date is required.');
      }
      if (item.kind === 'change_deliverable_date') {
        const d = item.deliverableId
          ? await one<{ due_date: string }>(db, 'SELECT due_date FROM deliverables WHERE id = $1 AND project_id = $2', [
              item.deliverableId,
              project.id,
            ])
          : undefined;
        if (!d) f('deliverableId', 'Select a deliverable in this project.');
        else baseDueDate = d.due_date;
        if (!item.proposedDueDate) f('proposedDueDate', 'New due date is required.');
      }
      resolved.push({ ...item, baseVersionId, baseDueDate });
    }
    const { taskIds, deliverableIds, stakeholderIds } = input.affected;
    if (taskIds.length) {
      const n = (await one<{ n: number }>(db, 'SELECT COUNT(*)::int AS n FROM implementation_tasks WHERE project_id = $1 AND id = ANY($2::bigint[])', [project.id, taskIds]))!.n;
      if (n !== new Set(taskIds).size) fields['affected.taskIds'] = 'Unknown task.';
    }
    if (deliverableIds.length) {
      const n = (await one<{ n: number }>(db, 'SELECT COUNT(*)::int AS n FROM deliverables WHERE project_id = $1 AND id = ANY($2::bigint[])', [project.id, deliverableIds]))!.n;
      if (n !== new Set(deliverableIds).size) fields['affected.deliverableIds'] = 'Unknown deliverable.';
    }
    if (stakeholderIds.some((sid) => !members.has(sid))) fields['affected.stakeholderIds'] = 'Stakeholders must be project members.';
    if (Object.keys(fields).length) throw badRequest('Please correct the highlighted fields.', fields);

    const at = now();
    const a = (await one<{ id: number; revision: number }>(
      db,
      `INSERT INTO impact_assessments
         (request_id, revision, scope_impact, timeline_impact, timeline_basis, effort_hours, estimate_basis, dependencies,
          open_risks, internal_notes, assessed_by, assessed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, revision`,
      [
        r.id,
        currentRevision + 1,
        input.scopeImpact,
        input.timelineImpact,
        input.timelineBasis,
        input.effortHours,
        input.estimateBasis,
        input.dependencies,
        input.openRisks,
        input.internalNotes,
        actor.id,
        at,
      ],
    ))!;
    for (const [pos, it] of resolved.entries()) {
      await db.query(
        `INSERT INTO assessment_items
           (assessment_id, position, kind, requirement_id, base_version_id, proposed_title, proposed_description,
            proposed_owner_id, deliverable_id, proposed_name, base_due_date, proposed_due_date, change_summary)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          a.id,
          pos,
          it.kind,
          it.requirementId ?? null,
          it.baseVersionId,
          it.proposedTitle ?? null,
          it.proposedDescription ?? null,
          it.proposedOwnerId ?? null,
          it.kind === 'change_deliverable_date' ? it.deliverableId : null,
          it.proposedName ?? null,
          it.baseDueDate,
          it.proposedDueDate ?? null,
          it.changeSummary,
        ],
      );
    }
    for (const [type, ids] of [
      ['task', taskIds],
      ['deliverable', deliverableIds],
      ['stakeholder', stakeholderIds],
    ] as const) {
      for (const eid of new Set(ids))
        await db.query('INSERT INTO assessment_affected (assessment_id, entity_type, entity_id) VALUES ($1,$2,$3)', [a.id, type, eid]);
    }

    const k = requestKey(r);
    // A material revision after acceptance invalidates the frozen proposal and its approvals.
    let invalidated = false;
    if (r.status === 'awaiting_client_approval') {
      const cycle = await one<{ id: number }>(
        db,
        `SELECT id FROM change_decisions WHERE request_id = $1 AND cycle_status = 'awaiting' FOR UPDATE`,
        [r.id],
      );
      if (cycle) {
        await db.query(
          `UPDATE change_decisions SET cycle_status = 'invalidated', cycle_closed_at = $2,
                  cycle_note = 'Assessment revised to revision ' || $3 || ' after acceptance' WHERE id = $1`,
          [cycle.id, at, a.revision],
        );
        await db.query(`UPDATE client_approvals SET response = 'void' WHERE decision_id = $1 AND response = 'pending'`, [cycle.id]);
        invalidated = true;
      }
      await setStatus(
        db,
        r,
        'pending',
        actor.id,
        'Assessment revised after acceptance; a new decision and new client approvals are required.',
      );
    }
    await audit(db, {
      projectId: project.id,
      entityType: 'request',
      entityId: r.id,
      entityKey: k,
      action: 'assessment.saved',
      summary: `${actor.name} saved the impact assessment for ${k} (revision ${a.revision}).${invalidated ? ' The earlier approval cycle was invalidated.' : ''}`,
      actorId: actor.id,
      data: { revision: a.revision, invalidatedCycle: invalidated },
    });
    return { revision: a.revision, assessedAt: at, status: r.status, invalidatedCycle: invalidated };
  });
}
