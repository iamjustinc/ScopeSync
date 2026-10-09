/**
 * Change-control workflow: manager decisions (UC5), client approvals (UC6) and the
 * single place where approved scope is ever modified after the baseline: applyChange().
 *
 * Invariants
 *  - Approved scope changes only inside applyChange(), which runs in the same
 *    transaction as the event that completed the last required approval (or a
 *    manager acceptance that requires no approvals).
 *  - The request row is locked FOR UPDATE for every state transition, so
 *    concurrent approvals serialize; scope_changes.decision_id/request_id are
 *    UNIQUE, so a change can never be applied twice.
 *  - Before applying, every proposed item's base version must still be the
 *    current approved version; otherwise the cycle is marked stale and nothing
 *    is written to approved scope.
 */
import type { PoolClient } from 'pg';
import { one, query, tx } from '../db/pool.js';
import { audit } from '../lib/audit.js';
import { now } from '../lib/clock.js';
import { badRequest, conflict, forbidden } from '../lib/errors.js';
import { formatKey, versionLabel } from '../lib/keys.js';
import { nextSeq } from '../lib/seq.js';
import type { ProjectContext, SessionUser } from '../auth/middleware.js';
import { can } from './permissions.js';
import { loadRequest, setStatus, type RequestRow } from './requests.js';

const SCOPE_CHANGING_KINDS = new Set([
  'modify_requirement',
  'add_requirement',
  'retire_requirement',
  'add_deliverable',
  'change_deliverable_date',
]);

export interface DecisionInput {
  outcome: 'accept' | 'reject' | 'clarify';
  reason: string;
  approverIds: number[];
  /** The assessment revision the manager reviewed; acceptance freezes exactly this revision. */
  assessmentRevision: number | null;
}

export async function recordDecision(actor: SessionUser, project: ProjectContext, key: string, input: DecisionInput) {
  if (!can(project.role, 'recordDecision')) throw forbidden('Only the project manager can record a binding decision.');
  return tx(async (db) => {
    const r = await loadRequest(db, project.id, key, true);
    const k = formatKey('request', r.seq);
    if (r.status === 'awaiting_client_approval')
      throw conflict(`${k} has already been accepted and is awaiting client approval.`, 'invalid_state');
    if (r.status === 'approved' || r.status === 'rejected') throw conflict(`${k} is closed.`, 'invalid_state');

    const assessment = await one<{ id: number; revision: number }>(
      db,
      'SELECT id, revision FROM impact_assessments WHERE request_id = $1 ORDER BY revision DESC LIMIT 1',
      [r.id],
    );
    const at = now();

    if (input.outcome === 'clarify') {
      await db.query(
        `INSERT INTO change_decisions (request_id, outcome, reason, decided_by, decided_at) VALUES ($1,'clarify',$2,$3,$4)`,
        [r.id, input.reason, actor.id, at],
      );
      await db.query(
        `INSERT INTO request_messages (request_id, author_id, kind, body, created_at) VALUES ($1,$2,'question',$3,$4)`,
        [r.id, actor.id, input.reason, at],
      );
      await setStatus(db, r, 'clarification_requested', actor.id, input.reason);
      await audit(db, {
        projectId: project.id,
        entityType: 'request',
        entityId: r.id,
        entityKey: k,
        action: 'decision.clarify',
        summary: `${actor.name} requested clarification on ${k}.`,
        actorId: actor.id,
      });
      return { status: r.status };
    }

    if (!assessment)
      throw conflict('Save a completed impact assessment before accepting or rejecting this request.', 'assessment_required');
    if (input.assessmentRevision !== assessment.revision)
      throw conflict(
        `The assessment changed (now revision ${assessment.revision}) since you opened this decision. Review it again before deciding.`,
        'stale_edit',
      );

    if (input.outcome === 'reject') {
      await db.query(
        `INSERT INTO change_decisions (request_id, outcome, reason, assessment_id, decided_by, decided_at)
         VALUES ($1,'reject',$2,$3,$4,$5)`,
        [r.id, input.reason, assessment.id, actor.id, at],
      );
      await setStatus(db, r, 'rejected', actor.id, input.reason);
      await audit(db, {
        projectId: project.id,
        entityType: 'request',
        entityId: r.id,
        entityKey: k,
        action: 'decision.reject',
        summary: `${actor.name} rejected ${k}. Approved scope is unchanged.`,
        actorId: actor.id,
      });
      return { status: r.status };
    }

    // ---- accept ----
    const items = await query(
      db,
      `SELECT i.kind, i.base_version_id, q.current_version_id, q.seq
         FROM assessment_items i LEFT JOIN requirements q ON q.id = i.requirement_id
        WHERE i.assessment_id = $1`,
      [assessment.id],
    );
    if (!items.some((i) => SCOPE_CHANGING_KINDS.has(i.kind)))
      throw badRequest('The assessment does not propose any scope change to apply. Add the proposed changes to the assessment first.', {
        outcome: 'Nothing to apply.',
      });
    const stale = items.filter((i) => i.base_version_id && i.base_version_id !== i.current_version_id);
    if (stale.length)
      throw conflict(
        `Approved scope changed after this assessment (${stale
          .map((s) => formatKey('requirement', s.seq))
          .join(', ')}). Reassess against the current approved version first.`,
        'stale_proposal',
      );

    const approverIds = [...new Set(input.approverIds)];
    if (approverIds.length) {
      const valid = await query<{ user_id: number }>(
        db,
        `SELECT user_id FROM project_memberships WHERE project_id = $1 AND role = 'client' AND user_id = ANY($2::bigint[])`,
        [project.id, approverIds],
      );
      if (valid.length !== approverIds.length)
        throw badRequest('Required approvers must be client stakeholders on this project.', {
          approverIds: 'Choose client stakeholders on this project.',
        });
    }

    const decision = (await one<{ id: number }>(
      db,
      `INSERT INTO change_decisions (request_id, outcome, reason, assessment_id, decided_by, decided_at, cycle_status)
       VALUES ($1,'accept',$2,$3,$4,$5,'awaiting') RETURNING id`,
      [r.id, input.reason, assessment.id, actor.id, at],
    ))!;
    for (const aid of approverIds)
      await db.query('INSERT INTO client_approvals (decision_id, approver_id) VALUES ($1,$2)', [decision.id, aid]);

    if (approverIds.length) {
      await setStatus(db, r, 'awaiting_client_approval', actor.id, `Accepted by ${actor.name}; awaiting client approval`);
      const names = await query<{ name: string }>(db, 'SELECT name FROM users WHERE id = ANY($1::bigint[]) ORDER BY name', [
        approverIds,
      ]);
      await audit(db, {
        projectId: project.id,
        entityType: 'request',
        entityId: r.id,
        entityKey: k,
        action: 'decision.accept',
        summary: `${actor.name} accepted ${k}, subject to approval by ${names.map((n) => n.name).join(' and ')}. Approved scope is not yet changed.`,
        actorId: actor.id,
        data: { decisionId: decision.id, assessmentRevision: assessment.revision },
      });
      return { status: r.status };
    }

    await audit(db, {
      projectId: project.id,
      entityType: 'request',
      entityId: r.id,
      entityKey: k,
      action: 'decision.accept',
      summary: `${actor.name} accepted ${k}; no client approval is required.`,
      actorId: actor.id,
      data: { decisionId: decision.id, assessmentRevision: assessment.revision },
    });
    const result = await applyChange(db, project, r, decision.id, actor);
    return { status: r.status, applied: result.applied, stale: !result.applied };
  });
}

export interface ApprovalInput {
  decisionId: number;
  response: 'approved' | 'declined';
  comment: string | null;
}

export async function respondToApproval(actor: SessionUser, project: ProjectContext, key: string, input: ApprovalInput) {
  if (!can(project.role, 'respondToApproval')) throw forbidden('Only designated client approvers can respond.');
  return tx(async (db) => {
    const r = await loadRequest(db, project.id, key, true);
    const k = formatKey('request', r.seq);
    const approval = await one<{ id: number; response: string; cycle_status: string }>(
      db,
      `SELECT a.id, a.response, d.cycle_status FROM client_approvals a JOIN change_decisions d ON d.id = a.decision_id
        WHERE a.decision_id = $1 AND d.request_id = $2 AND a.approver_id = $3 FOR UPDATE OF a`,
      [input.decisionId, r.id, actor.id],
    );
    if (!approval) throw forbidden('You are not a required approver for this proposal.');
    // Idempotent retry / double click: same answer already recorded.
    if (approval.response === input.response) return { status: r.status, alreadyRecorded: true, applied: r.status === 'approved' };
    if (approval.cycle_status !== 'awaiting' || approval.response !== 'pending')
      throw conflict(
        approval.cycle_status === 'awaiting'
          ? 'You have already responded to this proposal.'
          : 'This proposal is no longer awaiting approval. Reload to see its current state.',
        'invalid_state',
      );
    if (input.response === 'declined' && !input.comment)
      throw badRequest('Explain why you are declining.', { comment: 'A comment is required when declining.' });

    const at = now();
    await db.query('UPDATE client_approvals SET response = $2, comment = $3, responded_at = $4 WHERE id = $1', [
      approval.id,
      input.response,
      input.comment,
      at,
    ]);

    if (input.response === 'declined') {
      await db.query(
        `UPDATE change_decisions SET cycle_status = 'declined', cycle_closed_at = $2, cycle_note = $3 WHERE id = $1`,
        [input.decisionId, at, `Declined by ${actor.name}`],
      );
      await db.query(`UPDATE client_approvals SET response = 'void' WHERE decision_id = $1 AND response = 'pending'`, [
        input.decisionId,
      ]);
      await setStatus(db, r, 'rejected', actor.id, `Declined by client approver ${actor.name}: ${input.comment}`);
      await audit(db, {
        projectId: project.id,
        entityType: 'request',
        entityId: r.id,
        entityKey: k,
        action: 'approval.declined',
        summary: `${actor.name} declined the proposed change in ${k}. Approved scope is unchanged.`,
        actorId: actor.id,
      });
      return { status: r.status, applied: false };
    }

    const counts = (await one<{ total: number; approved: number }>(
      db,
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE response = 'approved')::int AS approved
         FROM client_approvals WHERE decision_id = $1`,
      [input.decisionId],
    ))!;
    await audit(db, {
      projectId: project.id,
      entityType: 'request',
      entityId: r.id,
      entityKey: k,
      action: 'approval.approved',
      summary: `${actor.name} approved the proposed change in ${k} (${counts.approved} of ${counts.total} received).`,
      actorId: actor.id,
    });
    if (counts.approved < counts.total) return { status: r.status, applied: false, received: counts.approved, required: counts.total };

    const result = await applyChange(db, project, r, input.decisionId, actor);
    return { status: r.status, applied: result.applied, stale: !result.applied };
  });
}

/**
 * Applies the frozen proposal of an accepted decision to approved scope. Must run inside
 * the caller's transaction with the request row locked.
 */
async function applyChange(
  db: PoolClient,
  project: ProjectContext,
  r: RequestRow,
  decisionId: number,
  actor: SessionUser,
): Promise<{ applied: boolean }> {
  const k = formatKey('request', r.seq);
  const decision = (await one<{ id: number; assessment_id: number; cycle_status: string }>(
    db,
    'SELECT id, assessment_id, cycle_status FROM change_decisions WHERE id = $1 FOR UPDATE',
    [decisionId],
  ))!;
  if (decision.cycle_status !== 'awaiting') return { applied: decision.cycle_status === 'applied' };
  const already = await one(db, 'SELECT 1 FROM scope_changes WHERE request_id = $1', [r.id]);
  if (already) throw conflict(`${k} has already been applied to approved scope.`, 'already_applied');

  const items = await query(db, 'SELECT * FROM assessment_items WHERE assessment_id = $1 ORDER BY position', [
    decision.assessment_id,
  ]);
  const assessment = (await one(db, 'SELECT scope_impact FROM impact_assessments WHERE id = $1', [decision.assessment_id]))!;

  // Lock affected requirements and verify nothing superseded the proposal's base versions.
  const reqIds = items.filter((i) => i.requirement_id).map((i) => i.requirement_id);
  const reqs = reqIds.length
    ? await query(db, 'SELECT id, seq, current_version_id FROM requirements WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [
        reqIds,
      ])
    : [];
  const byId = new Map(reqs.map((q) => [q.id, q]));
  const stale = items.filter(
    (i) => i.base_version_id && i.kind !== 'reference_requirement' && byId.get(i.requirement_id)?.current_version_id !== i.base_version_id,
  );
  // Deliverable date changes are stale if the due date moved since the proposal was written.
  const delivIds = items.filter((i) => i.kind === 'change_deliverable_date').map((i) => i.deliverable_id);
  const delivs = delivIds.length
    ? await query<{ id: number; seq: number; due_date: string }>(
        db,
        'SELECT id, seq, due_date FROM deliverables WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE',
        [delivIds],
      )
    : [];
  const delivById = new Map(delivs.map((d) => [d.id, d]));
  const staleDeliverables = items.filter(
    (i) => i.kind === 'change_deliverable_date' && delivById.get(i.deliverable_id)?.due_date !== i.base_due_date,
  );
  const at = now();
  if (stale.length || staleDeliverables.length) {
    const keys = [
      ...stale.map((s) => formatKey('requirement', byId.get(s.requirement_id)!.seq)),
      ...staleDeliverables.map((s) => formatKey('deliverable', delivById.get(s.deliverable_id)!.seq)),
    ].join(', ');
    await markStale(db, project.id, r, decision.id, `Approved scope changed after this proposal (${keys}).`, actor.id, at);
    return { applied: false };
  }

  const scSeq = await nextSeq(db, 'scope_changes', project.id);
  const sc = (await one<{ id: number }>(
    db,
    `INSERT INTO scope_changes (project_id, seq, request_id, decision_id, description, effective_at)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [project.id, scSeq, r.id, decision.id, `${k}: ${r.title}`, at],
  ))!;
  const scKey = formatKey('scopeChange', scSeq);
  const supersededVersionIds: number[] = [];
  const summary: string[] = [];

  for (const it of items) {
    switch (it.kind) {
      case 'modify_requirement':
      case 'retire_requirement': {
        const base = (await one(db, 'SELECT * FROM requirement_versions WHERE id = $1', [it.base_version_id]))!;
        const maxMinor = (await one<{ m: number }>(
          db,
          'SELECT MAX(minor) AS m FROM requirement_versions WHERE requirement_id = $1 AND major = $2',
          [it.requirement_id, base.major],
        ))!.m;
        const retiring = it.kind === 'retire_requirement';
        const nv = (await one<{ id: number }>(
          db,
          `INSERT INTO requirement_versions
             (requirement_id, major, minor, title, description, owner_id, retired, change_summary, source, scope_change_id, recorded_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'change',$9,$10) RETURNING id`,
          [
            it.requirement_id,
            base.major,
            maxMinor + 1,
            retiring ? base.title : it.proposed_title,
            retiring ? base.description : it.proposed_description,
            it.proposed_owner_id ?? base.owner_id,
            retiring,
            it.change_summary,
            sc.id,
            at,
          ],
        ))!;
        await db.query(`UPDATE requirements SET current_version_id = $2, status = $3 WHERE id = $1`, [
          it.requirement_id,
          nv.id,
          retiring ? 'retired' : 'active',
        ]);
        await db.query(
          `INSERT INTO scope_change_items (scope_change_id, kind, requirement_id, from_version_id, to_version_id)
           VALUES ($1,$2,$3,$4,$5)`,
          [sc.id, it.kind, it.requirement_id, base.id, nv.id],
        );
        supersededVersionIds.push(base.id);
        const rk = formatKey('requirement', byId.get(it.requirement_id)!.seq);
        summary.push(
          `${rk} ${versionLabel(base.major, base.minor)} → ${versionLabel(base.major, maxMinor + 1)}${retiring ? ' (retired)' : ''}`,
        );
        break;
      }
      case 'add_requirement': {
        const seq = await nextSeq(db, 'requirements', project.id);
        const q = (await one<{ id: number }>(
          db,
          'INSERT INTO requirements (project_id, seq, created_at) VALUES ($1,$2,$3) RETURNING id',
          [project.id, seq, at],
        ))!;
        const nv = (await one<{ id: number }>(
          db,
          `INSERT INTO requirement_versions
             (requirement_id, major, minor, title, description, owner_id, change_summary, source, scope_change_id, recorded_at)
           VALUES ($1,1,0,$2,$3,$4,$5,'change',$6,$7) RETURNING id`,
          [q.id, it.proposed_title, it.proposed_description, it.proposed_owner_id, it.change_summary, sc.id, at],
        ))!;
        await db.query('UPDATE requirements SET current_version_id = $2 WHERE id = $1', [q.id, nv.id]);
        await db.query(
          `INSERT INTO scope_change_items (scope_change_id, kind, requirement_id, to_version_id) VALUES ($1,'add_requirement',$2,$3)`,
          [sc.id, q.id, nv.id],
        );
        summary.push(`${formatKey('requirement', seq)} added (v1.0)`);
        break;
      }
      case 'add_deliverable': {
        const seq = await nextSeq(db, 'deliverables', project.id);
        const d = (await one<{ id: number }>(
          db,
          `INSERT INTO deliverables (project_id, seq, name, owner_id, due_date, source, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'change',$6,$6) RETURNING id`,
          [project.id, seq, it.proposed_name, it.proposed_owner_id, it.proposed_due_date, at],
        ))!;
        await db.query(
          `INSERT INTO scope_change_items (scope_change_id, kind, deliverable_id, after_value) VALUES ($1,'add_deliverable',$2,$3)`,
          [sc.id, d.id, JSON.stringify({ name: it.proposed_name, dueDate: it.proposed_due_date })],
        );
        summary.push(`${formatKey('deliverable', seq)} added`);
        break;
      }
      case 'change_deliverable_date': {
        const d = delivById.get(it.deliverable_id)!;
        await db.query('UPDATE deliverables SET due_date = $2, updated_at = $3 WHERE id = $1', [
          it.deliverable_id,
          it.proposed_due_date,
          at,
        ]);
        await db.query(
          `INSERT INTO scope_change_items (scope_change_id, kind, deliverable_id, before_value, after_value)
           VALUES ($1,'change_deliverable_date',$2,$3,$4)`,
          [sc.id, it.deliverable_id, JSON.stringify({ dueDate: d.due_date }), JSON.stringify({ dueDate: it.proposed_due_date })],
        );
        summary.push(`${formatKey('deliverable', d.seq)} due ${d.due_date} → ${it.proposed_due_date}`);
        break;
      }
      default:
        break; // reference_requirement: no scope effect
    }
  }

  await db.query(`UPDATE change_decisions SET cycle_status = 'applied', cycle_closed_at = $2 WHERE id = $1`, [decision.id, at]);
  await setStatus(db, r, 'approved', actor.id, `Applied to approved scope as ${scKey}`);
  await audit(db, {
    projectId: project.id,
    entityType: 'scope_change',
    entityId: sc.id,
    entityKey: scKey,
    action: 'scope.changed',
    summary: `${scKey} applied ${k} to approved scope: ${summary.join('; ')}.`,
    actorId: actor.id,
    data: { request: k, scopeImpact: assessment.scope_impact },
  });

  // Any other open proposal built on a version this change superseded can no longer be applied.
  if (supersededVersionIds.length) {
    const others = await query<{ request_id: number; decision_id: number | null }>(
      db,
      `SELECT DISTINCT r2.id AS request_id, d.id AS decision_id
         FROM client_requests r2
         JOIN change_decisions d ON d.request_id = r2.id AND d.cycle_status = 'awaiting'
         JOIN assessment_items i ON i.assessment_id = d.assessment_id
        WHERE r2.project_id = $1 AND r2.id <> $2 AND i.kind <> 'reference_requirement'
          AND i.base_version_id = ANY($3::bigint[])`,
      [project.id, r.id, supersededVersionIds],
    );
    for (const o of others) {
      const other = (await one<RequestRow>(db, 'SELECT * FROM client_requests WHERE id = $1 FOR UPDATE', [o.request_id]))!;
      await markStale(db, project.id, other, o.decision_id!, `Superseded by ${scKey} (${k}).`, actor.id, at);
    }
  }
  return { applied: true };
}

async function markStale(
  db: PoolClient,
  projectId: number,
  r: RequestRow,
  decisionId: number,
  why: string,
  actorId: number,
  at: Date,
) {
  const k = formatKey('request', r.seq);
  await db.query(`UPDATE change_decisions SET cycle_status = 'stale', cycle_closed_at = $2, cycle_note = $3 WHERE id = $1`, [
    decisionId,
    at,
    why,
  ]);
  await db.query(`UPDATE client_approvals SET response = 'void' WHERE decision_id = $1 AND response = 'pending'`, [decisionId]);
  await setStatus(db, r, 'pending', actorId, `${why} Reassessment and new client approvals are required.`);
  await audit(db, {
    projectId,
    entityType: 'request',
    entityId: r.id,
    entityKey: k,
    action: 'proposal.stale',
    summary: `The accepted proposal for ${k} was not applied: ${why} It returns to review.`,
    actorId,
    at,
  });
}
