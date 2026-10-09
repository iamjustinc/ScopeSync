import { z } from 'zod';
import { getPool, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../lib/audit.js';
import { now } from '../lib/clock.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { formatKey, parseKey, versionLabel } from '../lib/keys.js';
import type { SessionUser } from '../auth/middleware.js';
import type { Role } from './permissions.js';

/* ------------------------------------------------------------------ */
/* Baseline draft and recording (UC2)                                  */
/* ------------------------------------------------------------------ */

export const draftSchema = z.object({
  requirements: z
    .array(
      z.object({
        title: z.string().trim().max(200).default(''),
        description: z.string().trim().max(5000).default(''),
        ownerId: z.coerce.number().int().positive().nullable().optional(),
      }),
    )
    .max(200),
  deliverables: z
    .array(
      z.object({
        name: z.string().trim().max(200).default(''),
        ownerId: z.coerce.number().int().positive().nullable().optional(),
        dueDate: z.string().trim().nullable().optional(),
      }),
    )
    .max(200),
  approvedByName: z.string().trim().max(200).optional().nullable(),
  approvedOn: z.string().trim().optional().nullable(),
});
export type ScopeDraft = z.infer<typeof draftSchema>;

async function baselineRecorded(db: Db, projectId: number) {
  return !!(await one(db, 'SELECT 1 FROM approved_scopes WHERE project_id = $1', [projectId]));
}

const BASELINE_LOCKED =
  'The approved baseline has already been recorded. Changes to approved scope must go through a client change request, decision and required approvals.';

export async function saveDraft(actor: SessionUser, projectId: number, draft: ScopeDraft) {
  await tx(async (db) => {
    await db.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    if (await baselineRecorded(db, projectId)) throw conflict(BASELINE_LOCKED, 'baseline_locked');
    await db.query('UPDATE projects SET scope_draft = $2, updated_at = $3 WHERE id = $1', [
      projectId,
      JSON.stringify(draft),
      now(),
    ]);
  });
}

const validDate = (v: string | null | undefined) =>
  !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().startsWith(v);

/**
 * Deterministic completeness checks (PRD FR02). They flag missing data; they do not
 * attempt to detect semantic inconsistency.
 */
export async function completenessErrors(db: Db, projectId: number, draft: ScopeDraft) {
  const fields: Record<string, string> = {};
  const staff = new Set(
    (
      await query<{ user_id: number }>(
        db,
        `SELECT user_id FROM project_memberships WHERE project_id = $1 AND role <> 'client'`,
        [projectId],
      )
    ).map((r) => r.user_id),
  );
  if (!draft.requirements.length) fields['requirements'] = 'Add at least one requirement.';
  draft.requirements.forEach((r, i) => {
    if (!r.title) fields[`requirements.${i}.title`] = 'Title is required.';
    if (!r.description) fields[`requirements.${i}.description`] = 'Description is required.';
    if (!r.ownerId) fields[`requirements.${i}.ownerId`] = 'Owner is required.';
    else if (!staff.has(r.ownerId)) fields[`requirements.${i}.ownerId`] = 'Owner must be a project team member.';
  });
  draft.deliverables.forEach((d, i) => {
    if (!d.name) fields[`deliverables.${i}.name`] = 'Name is required.';
    if (!d.ownerId) fields[`deliverables.${i}.ownerId`] = 'Owner is required.';
    else if (!staff.has(d.ownerId)) fields[`deliverables.${i}.ownerId`] = 'Owner must be a project team member.';
    if (!validDate(d.dueDate)) fields[`deliverables.${i}.dueDate`] = 'A valid due date is required.';
  });
  if (!draft.approvedByName) fields['approvedByName'] = 'Record who approved the baseline.';
  if (!validDate(draft.approvedOn)) fields['approvedOn'] = 'Record the approval date.';
  return fields;
}

export async function recordBaseline(actor: SessionUser, projectId: number, draft: ScopeDraft) {
  return tx(async (db) => {
    await db.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [projectId]);
    if (await baselineRecorded(db, projectId)) throw conflict(BASELINE_LOCKED, 'baseline_locked');
    const fields = await completenessErrors(db, projectId, draft);
    if (Object.keys(fields).length) throw badRequest('The baseline is incomplete.', fields);

    await db.query(
      `INSERT INTO approved_scopes (project_id, approved_on, approved_by_name, recorded_by, recorded_at) VALUES ($1,$2,$3,$4,$5)`,
      [projectId, draft.approvedOn, draft.approvedByName, actor.id, now()],
    );
    let seq = 0;
    for (const r of draft.requirements) {
      seq += 1;
      const req = (await one<{ id: number }>(
        db,
        'INSERT INTO requirements (project_id, seq, created_at) VALUES ($1,$2,$3) RETURNING id',
        [projectId, seq, now()],
      ))!;
      const v = (await one<{ id: number }>(
        db,
        `INSERT INTO requirement_versions (requirement_id, major, minor, title, description, owner_id, change_summary, source, recorded_at)
         VALUES ($1, 1, 0, $2, $3, $4, 'Initial approved scope', 'baseline', $5) RETURNING id`,
        [req.id, r.title, r.description, r.ownerId, now()],
      ))!;
      await db.query('UPDATE requirements SET current_version_id = $2 WHERE id = $1', [req.id, v.id]);
    }
    let dseq = 0;
    for (const d of draft.deliverables) {
      dseq += 1;
      await db.query(
        `INSERT INTO deliverables (project_id, seq, name, owner_id, due_date, source, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,'baseline',$6,$6)`,
        [projectId, dseq, d.name, d.ownerId, d.dueDate, now()],
      );
    }
    await db.query(
      `UPDATE projects SET scope_draft = '{"requirements": [], "deliverables": []}', updated_at = $2 WHERE id = $1`,
      [projectId, now()],
    );
    await audit(db, {
      projectId,
      entityType: 'approved_scope',
      entityId: projectId,
      action: 'baseline.recorded',
      summary: `${actor.name} recorded the approved baseline v1.0 (${draft.requirements.length} requirements, ${draft.deliverables.length} deliverables), approved by ${draft.approvedByName} on ${draft.approvedOn}.`,
      actorId: actor.id,
    });
    return { requirements: draft.requirements.length, deliverables: draft.deliverables.length };
  });
}

/* ------------------------------------------------------------------ */
/* Read models                                                         */
/* ------------------------------------------------------------------ */

export interface RequirementRow {
  id: number;
  seq: number;
  key: string;
  status: 'active' | 'retired';
  versionId: number;
  version: string;
  versionDate: string;
  title: string;
  description: string;
  ownerId: number | null;
  ownerName: string | null;
}

/** Current approved requirements, derived solely from current_version_id. */
export async function currentRequirements(db: Db, projectId: number): Promise<RequirementRow[]> {
  const rows = await query(
    db,
    `SELECT r.id, r.seq, r.status, v.id AS "versionId", v.major, v.minor, v.recorded_at AS "versionDate",
            v.title, v.description, v.owner_id AS "ownerId", u.name AS "ownerName"
       FROM requirements r
       JOIN requirement_versions v ON v.id = r.current_version_id
       LEFT JOIN users u ON u.id = v.owner_id
      WHERE r.project_id = $1
      ORDER BY r.seq`,
    [projectId],
  );
  return rows.map((r) => ({
    ...r,
    key: formatKey('requirement', r.seq),
    version: versionLabel(r.major, r.minor),
  }));
}

/** Proposals not yet applied: items from the frozen (awaiting) or current (under review) assessment of open requests. */
export async function openProposals(db: Db, projectId: number) {
  const rows = await query(
    db,
    `WITH open_req AS (
       SELECT r.* FROM client_requests r
        WHERE r.project_id = $1 AND r.status IN ('pending', 'clarification_requested', 'awaiting_client_approval')
     ), chosen AS (
       SELECT o.id AS request_id, o.seq AS request_seq, o.title AS request_title, o.status,
              COALESCE(
                (SELECT d.assessment_id FROM change_decisions d WHERE d.request_id = o.id AND d.cycle_status = 'awaiting'),
                (SELECT a.id FROM impact_assessments a WHERE a.request_id = o.id ORDER BY a.revision DESC LIMIT 1)
              ) AS assessment_id
         FROM open_req o
     )
     SELECT c.request_id AS "requestId", c.request_seq AS "requestSeq", c.request_title AS "requestTitle", c.status,
            i.kind, i.requirement_id AS "requirementId", i.base_version_id AS "baseVersionId",
            bv.major AS "baseMajor", bv.minor AS "baseMinor",
            i.proposed_title AS "proposedTitle", i.proposed_description AS "proposedDescription",
            i.change_summary AS "changeSummary", i.deliverable_id AS "deliverableId",
            i.proposed_due_date AS "proposedDueDate", i.proposed_name AS "proposedName"
       FROM chosen c
       JOIN assessment_items i ON i.assessment_id = c.assessment_id
       LEFT JOIN requirement_versions bv ON bv.id = i.base_version_id
      ORDER BY c.request_seq, i.position`,
    [projectId],
  );
  return rows.map((r) => ({
    ...r,
    requestKey: formatKey('request', r.requestSeq),
    proposedVersion:
      r.kind === 'modify_requirement' || r.kind === 'retire_requirement'
        ? versionLabel(r.baseMajor, r.baseMinor + 1)
        : r.kind === 'add_requirement'
          ? 'v1.0'
          : null,
  }));
}

export async function getScopeOverview(projectId: number, role: Role) {
  const db = getPool();
  const baseline = await one(
    db,
    `SELECT s.approved_on AS "approvedOn", s.approved_by_name AS "approvedByName", s.recorded_at AS "recordedAt",
            u.name AS "recordedBy"
       FROM approved_scopes s JOIN users u ON u.id = s.recorded_by WHERE s.project_id = $1`,
    [projectId],
  );
  const draftRow = await one<{ scope_draft: ScopeDraft }>(db, 'SELECT scope_draft FROM projects WHERE id = $1', [projectId]);
  const requirements = baseline ? await currentRequirements(db, projectId) : [];
  const deliverables = await query(
    db,
    `SELECT d.id, d.seq, d.name, d.owner_id AS "ownerId", u.name AS "ownerName", d.due_date AS "dueDate", d.status, d.source
       FROM deliverables d LEFT JOIN users u ON u.id = d.owner_id WHERE d.project_id = $1 ORDER BY d.seq`,
    [projectId],
  );
  const approvedChanges = await query(
    db,
    `SELECT sc.seq, sc.description, sc.effective_at AS "effectiveAt", r.seq AS "requestSeq", r.title AS "requestTitle",
            (SELECT string_agg(DISTINCT 'REQ-' || lpad(rq.seq::text, 3, '0'), ', ')
               FROM scope_change_items i JOIN requirements rq ON rq.id = i.requirement_id
              WHERE i.scope_change_id = sc.id) AS "requirementKeys"
       FROM scope_changes sc JOIN client_requests r ON r.id = sc.request_id
      WHERE sc.project_id = $1 ORDER BY sc.effective_at DESC`,
    [projectId],
  );
  const pending = await query(
    db,
    `SELECT seq, title, status FROM client_requests
      WHERE project_id = $1 AND status IN ('pending', 'clarification_requested', 'awaiting_client_approval')
      ORDER BY seq`,
    [projectId],
  );
  return {
    baselineRecorded: !!baseline,
    baseline: baseline ?? null,
    // Only managers work on the draft; others just see that no baseline exists yet.
    draft: !baseline && role === 'manager' ? draftRow?.scope_draft : null,
    requirements,
    deliverables: deliverables.map((d) => ({ ...d, key: formatKey('deliverable', d.seq) })),
    approvedChanges: approvedChanges.map((c) => ({
      ...c,
      key: formatKey('scopeChange', c.seq),
      requestKey: formatKey('request', c.requestSeq),
    })),
    pendingProposals: pending.map((p) => ({ ...p, key: formatKey('request', p.seq) })),
  };
}

export async function listRequirements(projectId: number) {
  const db = getPool();
  const reqs = await currentRequirements(db, projectId);
  const proposals = await openProposals(db, projectId);
  const issues = await query<{ requirement_id: number; n: number }>(
    db,
    `SELECT requirement_id, COUNT(*)::int AS n FROM requirement_issues
      WHERE project_id = $1 AND status <> 'resolved' GROUP BY requirement_id`,
    [projectId],
  );
  const openIssues = new Map(issues.map((i) => [i.requirement_id, i.n]));
  return reqs.map((r) => {
    const pendingChanges = proposals
      .filter((p) => p.requirementId === r.id && p.kind !== 'reference_requirement')
      .map((p) => ({
        requestKey: p.requestKey,
        requestStatus: p.status,
        proposedVersion: p.proposedVersion,
        kind: p.kind,
      }));
    const openIssueCount = openIssues.get(r.id) ?? 0;
    const displayStatus =
      r.status === 'retired'
        ? 'retired'
        : pendingChanges.some((c) => c.requestStatus === 'awaiting_client_approval')
          ? 'change_pending'
          : openIssueCount
            ? 'issue_open'
            : 'approved';
    return { ...r, pendingChanges, openIssueCount, displayStatus };
  });
}

export async function getRequirementDetail(projectId: number, key: string) {
  const db = getPool();
  const seq = parseKey('requirement', key);
  if (seq === null) throw notFound('Requirement not found.');
  const reqRow = await one(db, 'SELECT id, seq, status, current_version_id FROM requirements WHERE project_id = $1 AND seq = $2', [
    projectId,
    seq,
  ]);
  if (!reqRow) throw notFound('Requirement not found.');

  const versions = (
    await query(
      db,
      `SELECT v.id, v.major, v.minor, v.title, v.description, v.owner_id AS "ownerId", u.name AS "ownerName",
              v.retired, v.change_summary AS "changeSummary", v.source, v.recorded_at AS "recordedAt",
              sc.seq AS "scopeChangeSeq", cr.seq AS "requestSeq"
         FROM requirement_versions v
         LEFT JOIN users u ON u.id = v.owner_id
         LEFT JOIN scope_changes sc ON sc.id = v.scope_change_id
         LEFT JOIN client_requests cr ON cr.id = sc.request_id
        WHERE v.requirement_id = $1
        ORDER BY v.major DESC, v.minor DESC`,
      [reqRow.id],
    )
  ).map((v) => ({
    ...v,
    version: versionLabel(v.major, v.minor),
    state: v.id === reqRow.current_version_id ? 'current' : 'superseded',
    scopeChangeKey: v.scopeChangeSeq ? formatKey('scopeChange', v.scopeChangeSeq) : null,
    requestKey: v.requestSeq ? formatKey('request', v.requestSeq) : null,
  }));
  const current = versions.find((v) => v.state === 'current')!;

  const proposals = (await openProposals(db, projectId))
    .filter((p) => p.requirementId === reqRow.id && p.kind !== 'reference_requirement')
    .map((p) => ({
      requestKey: p.requestKey,
      requestTitle: p.requestTitle,
      requestStatus: p.status,
      kind: p.kind,
      proposedVersion: p.proposedVersion,
      proposedTitle: p.proposedTitle,
      proposedDescription: p.proposedDescription,
      changeSummary: p.changeSummary,
      baseVersion: p.baseMajor != null ? versionLabel(p.baseMajor, p.baseMinor) : null,
      stale: p.baseVersionId !== null && p.baseVersionId !== reqRow.current_version_id,
    }));

  // Requests associated by explicit link or by any assessment item.
  const decisions = (
    await query(
      db,
      `SELECT DISTINCT ON (r.id) r.seq, r.title, r.status,
              (SELECT d.decided_at FROM change_decisions d WHERE d.request_id = r.id ORDER BY d.decided_at DESC LIMIT 1) AS "decidedAt",
              (SELECT d.outcome FROM change_decisions d WHERE d.request_id = r.id ORDER BY d.decided_at DESC LIMIT 1) AS "outcome"
         FROM client_requests r
        WHERE r.project_id = $1 AND (
              EXISTS (SELECT 1 FROM request_requirement_links l WHERE l.request_id = r.id AND l.requirement_id = $2)
           OR EXISTS (SELECT 1 FROM impact_assessments a JOIN assessment_items i ON i.assessment_id = a.id
                       WHERE a.request_id = r.id AND i.requirement_id = $2))
        ORDER BY r.id`,
      [projectId, reqRow.id],
    )
  ).map((d) => ({ ...d, key: formatKey('request', d.seq) }));

  const issues = (
    await query(
      db,
      `SELECT i.seq, i.description, i.status, i.flagged_at AS "flaggedAt", u.name AS "flaggedBy"
         FROM requirement_issues i JOIN users u ON u.id = i.flagged_by
        WHERE i.requirement_id = $1 ORDER BY i.seq DESC`,
      [reqRow.id],
    )
  ).map((i) => ({ ...i, key: formatKey('issue', i.seq) }));

  return {
    key: formatKey('requirement', reqRow.seq),
    status: reqRow.status,
    current,
    proposals,
    versions,
    decisions,
    issues,
  };
}
