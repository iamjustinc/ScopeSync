/**
 * Dashboard (UC11), activity history and the detailed scope change report (FR12).
 * Every figure is derived from the same stored records the workflow writes.
 */
import { getPool, one, query } from '../db/pool.js';
import { badRequest } from '../lib/errors.js';
import { formatKey, versionLabel } from '../lib/keys.js';
import { now } from '../lib/clock.js';
import type { ProjectContext, SessionUser } from '../auth/middleware.js';
import { can, ROLE_LABEL } from './permissions.js';
import { getProjectDetail } from './projects.js';
import { OPEN_STATUSES, STATUS_LABEL, type RequestStatus } from './requests.js';
import { listRisks } from './work.js';

export async function activity(project: ProjectContext, limit = 20) {
  const internal = can(project.role, 'viewInternalNotes');
  const rows = await query(
    getPool(),
    `SELECT e.id, e.entity_type AS "entityType", e.entity_key AS "entityKey", e.action, e.summary,
            e.occurred_at AS "occurredAt", u.name AS "actorName"
       FROM audit_events e LEFT JOIN users u ON u.id = e.actor_id
      WHERE e.project_id = $1 AND ($2 OR e.client_visible)
      ORDER BY e.occurred_at DESC, e.id DESC LIMIT $3`,
    [project.id, internal, limit],
  );
  return rows;
}

export async function dashboard(project: ProjectContext) {
  const db = getPool();
  const detail = await getProjectDetail(project.id);
  const seesInternal = can(project.role, 'viewInternalNotes');

  const reqCounts = (await one(
    db,
    `SELECT COUNT(*) FILTER (WHERE status = 'active')::int AS active, COUNT(*) FILTER (WHERE status = 'retired')::int AS retired
       FROM requirements WHERE project_id = $1`,
    [project.id],
  ))!;
  const tasks = (await one(
    db,
    `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'done')::int AS done,
            COUNT(*) FILTER (WHERE status = 'in_progress')::int AS "inProgress",
            COUNT(*) FILTER (WHERE status = 'blocked')::int AS blocked
       FROM implementation_tasks WHERE project_id = $1`,
    [project.id],
  ))!;
  const baseline = await one(
    db,
    `SELECT approved_on AS "approvedOn", approved_by_name AS "approvedByName" FROM approved_scopes WHERE project_id = $1`,
    [project.id],
  );
  const deliverableCount = (await one<{ n: number }>(
    db,
    `SELECT COUNT(*)::int AS n FROM deliverables WHERE project_id = $1 AND status <> 'retired'`,
    [project.id],
  ))!.n;
  const approvedChanges = (
    await query(
      db,
      `SELECT sc.seq, sc.effective_at AS "effectiveAt", r.seq AS "requestSeq", r.title,
              (SELECT string_agg(
                  'REQ-' || lpad(q.seq::text, 3, '0') || ' ' ||
                  COALESCE('v' || fv.major || '.' || fv.minor || ' → ', '') || 'v' || tv.major || '.' || tv.minor, ', ')
                 FROM scope_change_items i JOIN requirements q ON q.id = i.requirement_id
                 LEFT JOIN requirement_versions fv ON fv.id = i.from_version_id
                 JOIN requirement_versions tv ON tv.id = i.to_version_id
                WHERE i.scope_change_id = sc.id) AS "versionChanges"
         FROM scope_changes sc JOIN client_requests r ON r.id = sc.request_id
        WHERE sc.project_id = $1 ORDER BY sc.effective_at DESC`,
      [project.id],
    )
  ).map((c) => ({ ...c, key: formatKey('scopeChange', c.seq), requestKey: formatKey('request', c.requestSeq) }));

  const managerNames = (
    await query<{ name: string }>(
      db,
      `SELECT u.name FROM project_memberships m JOIN users u ON u.id = m.user_id WHERE m.project_id = $1 AND m.role = 'manager' ORDER BY u.name`,
      [project.id],
    )
  ).map((m) => m.name);
  const pendingRows = await query(
    db,
    `SELECT r.id, r.seq, r.title, r.status, r.submitted_at AS "submittedAt",
            COALESCE(ob.name, s.name) AS "clientName", s.id AS "submitterId",
            EXISTS (SELECT 1 FROM impact_assessments a WHERE a.request_id = r.id) AS assessed,
            (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM change_decisions d
               JOIN client_approvals ca ON ca.decision_id = d.id JOIN users u ON u.id = ca.approver_id
              WHERE d.request_id = r.id AND d.cycle_status = 'awaiting' AND ca.response = 'pending') AS "outstandingApprovers"
       FROM client_requests r JOIN users s ON s.id = r.submitted_by LEFT JOIN users ob ON ob.id = r.on_behalf_of
      WHERE r.project_id = $1 AND r.status = ANY($2::text[])
      ORDER BY r.seq`,
    [project.id, OPEN_STATUSES],
  );
  const pendingRequests = pendingRows.map((r) => ({
    key: formatKey('request', r.seq),
    title: r.title,
    status: r.status,
    submittedAt: r.submittedAt,
    // Responsible party for the next step (account-manager user story).
    responsible:
      r.status === 'awaiting_client_approval'
        ? r.outstandingApprovers
        : r.status === 'clarification_requested'
          ? r.clientName
          : managerNames.join(', '),
    nextStep:
      r.status === 'awaiting_client_approval'
        ? 'Client approval'
        : r.status === 'clarification_requested'
          ? 'Clarification from client'
          : r.assessed
            ? 'Manager decision'
            : 'Impact assessment',
  }));

  const risks = seesInternal ? (await listRisks(project.id)).filter((k) => k.status !== 'resolved') : null;
  const openIssues = (await one<{ n: number }>(
    db,
    `SELECT COUNT(*)::int AS n FROM requirement_issues WHERE project_id = $1 AND status <> 'resolved'`,
    [project.id],
  ))!.n;
  const blockedTasks = seesInternal
    ? (
        await query(
          db,
          `SELECT t.seq, t.title, t.blocker, a.name AS "assigneeName" FROM implementation_tasks t
             LEFT JOIN users a ON a.id = t.assignee_id WHERE t.project_id = $1 AND t.status = 'blocked' ORDER BY t.seq`,
          [project.id],
        )
      ).map((t) => ({ ...t, key: formatKey('task', t.seq) }))
    : null;

  return {
    project: detail,
    work: {
      ...tasks,
      percent: tasks.total ? Math.round((tasks.done / tasks.total) * 100) : null,
    },
    metrics: {
      approvedRequirements: reqCounts.active,
      retiredRequirements: reqCounts.retired,
      pendingRequests: pendingRequests.length,
      approvedChanges: approvedChanges.length,
      unresolvedRisks: risks ? risks.length : null,
      openIssues,
    },
    scopeSummary: baseline
      ? {
          baseline: `Baseline v1.0, approved ${baseline.approvedOn}`,
          approvedOn: baseline.approvedOn,
          approvedByName: baseline.approvedByName,
          requirements: reqCounts.active,
          deliverables: deliverableCount,
          lastChange: approvedChanges[0] ?? null,
        }
      : null,
    approvedChanges,
    pendingRequests,
    risks,
    blockedTasks,
    activity: await activity(project, 8),
  };
}

/* ------------------------------------------------------------------ */
/* FR12 — detailed scope change request report                          */
/* ------------------------------------------------------------------ */

const DAY = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const fmtDay = (d: string | null) => (d ? DAY.format(new Date(`${d}T00:00:00Z`)) : 'not set');

const dayStart = (d: string) => new Date(`${d}T00:00:00.000Z`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999Z`);

export interface ReportParams {
  from: string;
  to: string;
  asOf: string | null;
}

/**
 * Builds the report as the records stood at the end of the as-of date (UTC): statuses come
 * from request_status_history, decisions/approvals/scope changes by their timestamps, and
 * requirement versions by their recorded dates. Internal specialist input and internal
 * assessment notes are never included, so the same report is safe for every role.
 */
export async function scopeChangeReport(project: ProjectContext, user: SessionUser, p: ReportParams) {
  const db = getPool();
  const generatedOn = now();
  const asOfDate = p.asOf ?? generatedOn.toISOString().slice(0, 10);
  if (p.from > p.to) throw badRequest('The reporting period start must be on or before its end.', { from: 'Start is after end.' });
  const cutoff = dayEnd(asOfDate) < generatedOn ? dayEnd(asOfDate) : generatedOn;
  const detail = await getProjectDetail(project.id);

  const requests = await query(
    db,
    `SELECT r.id, r.seq, r.title, r.requested_change AS "requestedChange", r.reason, r.submitted_at AS "submittedAt",
            s.name AS "submitterName", ob.name AS "onBehalfOfName", r.is_new_scope AS "isNewScope",
            (SELECT h.status FROM request_status_history h WHERE h.request_id = r.id AND h.changed_at <= $4
              ORDER BY h.changed_at DESC, h.id DESC LIMIT 1) AS "statusAsOf"
       FROM client_requests r JOIN users s ON s.id = r.submitted_by LEFT JOIN users ob ON ob.id = r.on_behalf_of
      WHERE r.project_id = $1 AND r.submitted_at >= $2 AND r.submitted_at <= $3 AND r.submitted_at <= $4
      ORDER BY r.submitted_at, r.seq`,
    [project.id, dayStart(p.from), dayEnd(p.to), cutoff],
  );
  const ids = requests.map((r) => r.id);
  const managers = (
    await query<{ name: string }>(
      db,
      `SELECT u.name FROM project_memberships m JOIN users u ON u.id = m.user_id WHERE m.project_id = $1 AND m.role = 'manager' ORDER BY u.name`,
      [project.id],
    )
  ).map((m) => `${m.name}, Project Manager`);

  const decisions = await query(
    db,
    `SELECT d.id, d.request_id AS "requestId", d.outcome, d.reason, d.decided_at AS "decidedAt", u.name AS "decidedBy",
            d.assessment_id AS "assessmentId", d.cycle_status AS "cycleStatus", d.cycle_closed_at AS "cycleClosedAt", d.cycle_note AS "cycleNote"
       FROM change_decisions d JOIN users u ON u.id = d.decided_by
      WHERE d.request_id = ANY($1::bigint[]) AND d.decided_at <= $2 ORDER BY d.decided_at, d.id`,
    [ids, cutoff],
  );
  const approvals = await query(
    db,
    `SELECT a.decision_id AS "decisionId", u.name, u.title, o.name AS org, a.response, a.responded_at AS "respondedAt"
       FROM client_approvals a JOIN users u ON u.id = a.approver_id JOIN organizations o ON o.id = u.organization_id
      WHERE a.decision_id = ANY($1::bigint[]) ORDER BY u.name`,
    [decisions.map((d) => d.id)],
  );
  const assessments = await query(
    db,
    `SELECT a.id, a.request_id AS "requestId", a.revision, a.scope_impact AS "scopeImpact", a.timeline_impact AS "timelineImpact",
            a.timeline_basis AS "timelineBasis", a.effort_hours AS "effortHours", a.assessed_at AS "assessedAt", u.name AS "assessedBy"
       FROM impact_assessments a JOIN users u ON u.id = a.assessed_by
      WHERE a.request_id = ANY($1::bigint[]) AND a.assessed_at <= $2 ORDER BY a.revision`,
    [ids, cutoff],
  );
  const items = await query(
    db,
    `SELECT i.assessment_id AS "assessmentId", i.kind, i.requirement_id AS "requirementId", i.proposed_description AS "proposedDescription",
            i.change_summary AS "changeSummary", bv.major AS "baseMajor", bv.minor AS "baseMinor", bv.description AS "baseDescription",
            i.proposed_name AS "proposedName", i.base_due_date AS "baseDueDate", i.proposed_due_date AS "proposedDueDate",
            d.seq AS "deliverableSeq", d.name AS "deliverableName"
       FROM assessment_items i LEFT JOIN requirement_versions bv ON bv.id = i.base_version_id
       LEFT JOIN deliverables d ON d.id = i.deliverable_id
      WHERE i.assessment_id = ANY($1::bigint[]) ORDER BY i.position`,
    [assessments.map((a) => a.id)],
  );
  const links = await query(
    db,
    `SELECT l.request_id AS "requestId", l.requirement_id AS "requirementId" FROM request_requirement_links l WHERE l.request_id = ANY($1::bigint[])`,
    [ids],
  );
  // Requirement versions as they stood at the cutoff.
  const versionsAsOf = await query(
    db,
    `SELECT DISTINCT ON (q.id) q.id, q.seq, v.major, v.minor, v.title
       FROM requirements q JOIN requirement_versions v ON v.requirement_id = q.id
      WHERE q.project_id = $1 AND v.recorded_at <= $2
      ORDER BY q.id, v.recorded_at DESC, v.minor DESC`,
    [project.id, cutoff],
  );
  const reqAsOf = new Map(versionsAsOf.map((v) => [v.id, v]));
  const scopeChanges = await query(
    db,
    `SELECT sc.id, sc.seq, sc.request_id AS "requestId", sc.effective_at AS "effectiveAt",
            (SELECT json_agg(json_build_object('requirementSeq', q.seq, 'from', CASE WHEN fv.id IS NULL THEN NULL ELSE 'v' || fv.major || '.' || fv.minor END,
                                               'to', 'v' || tv.major || '.' || tv.minor, 'kind', i.kind))
               FROM scope_change_items i JOIN requirements q ON q.id = i.requirement_id
               LEFT JOIN requirement_versions fv ON fv.id = i.from_version_id JOIN requirement_versions tv ON tv.id = i.to_version_id
              WHERE i.scope_change_id = sc.id) AS versions
       FROM scope_changes sc WHERE sc.request_id = ANY($1::bigint[]) AND sc.effective_at <= $2`,
    [ids, cutoff],
  );

  const rows = requests.map((r) => {
    const status = r.statusAsOf as RequestStatus;
    const ds = decisions.filter((d) => d.requestId === r.id);
    const latest = ds[ds.length - 1] ?? null;
    const asOfAssessments = assessments.filter((a) => a.requestId === r.id);
    const assessment = asOfAssessments[asOfAssessments.length - 1] ?? null;
    const accept = [...ds].reverse().find((d) => d.outcome === 'accept') ?? null;
    // Cycle state as of the cutoff (a cycle closed after the cutoff was still open then).
    const cycleAsOf = accept ? (accept.cycleClosedAt && accept.cycleClosedAt <= cutoff ? accept.cycleStatus : 'awaiting') : null;
    const cycleApprovals = accept
      ? approvals
          .filter((a) => a.decisionId === accept.id)
          .map((a) => {
            const responded = a.respondedAt && a.respondedAt <= cutoff && (a.response === 'approved' || a.response === 'declined');
            return { name: a.name, title: a.title, org: a.org, response: responded ? a.response : 'pending', respondedAt: responded ? a.respondedAt : null };
          })
      : [];
    const received = cycleApprovals.filter((a) => a.response === 'approved').length;
    const proposalItems = accept ? items.filter((i) => i.assessmentId === accept.assessmentId) : assessment ? items.filter((i) => i.assessmentId === assessment.id) : [];
    const proposalAssessment = accept ? assessments.find((a) => a.id === accept.assessmentId) ?? assessment : assessment;
    const reqIds = new Set<number>([
      ...links.filter((l) => l.requestId === r.id).map((l) => l.requirementId),
      ...proposalItems.filter((i) => i.requirementId).map((i) => i.requirementId),
    ]);
    const relatedRequirements = [...reqIds]
      .map((id) => reqAsOf.get(id))
      .filter(Boolean)
      .map((v) => ({ key: formatKey('requirement', v.seq), title: v.title, versionAsOf: versionLabel(v.major, v.minor) }))
      .sort((a, b) => a.key.localeCompare(b.key));
    const sc = scopeChanges.find((s) => s.requestId === r.id) ?? null;

    let approvalStatus: string;
    if (!accept) approvalStatus = 'Not yet requested';
    else if (!cycleApprovals.length) approvalStatus = 'Not required';
    else if (cycleAsOf === 'applied') approvalStatus = `Complete: ${received} of ${cycleApprovals.length} approved`;
    else if (cycleAsOf === 'declined') approvalStatus = `Declined (${received} of ${cycleApprovals.length} approved)`;
    else if (cycleAsOf === 'awaiting') approvalStatus = `Outstanding: ${received} of ${cycleApprovals.length} received`;
    else approvalStatus = `Superseded (${cycleAsOf}); new approvals required`;
    if (status === 'rejected' && latest?.outcome === 'reject') approvalStatus = 'Not required';

    let outstanding: { action: string; owner: string };
    switch (status) {
      case 'pending':
        outstanding = assessment
          ? { action: 'Record a decision on the assessed request.', owner: managers.join('; ') }
          : { action: 'Assess the scope and timeline impact.', owner: managers.join('; ') };
        break;
      case 'clarification_requested':
        outstanding = {
          action: `Answer the clarification question${latest?.outcome === 'clarify' ? `: ${latest.reason}` : '.'}`,
          owner: `${r.onBehalfOfName ?? r.submitterName}, ${detail.clientName}`,
        };
        break;
      case 'awaiting_client_approval':
        outstanding = {
          action: `Obtain the required client approvals from ${cycleApprovals.filter((a) => a.response === 'pending').map((a) => a.name).join(' and ')}.`,
          owner: managers.join('; '),
        };
        break;
      case 'approved':
        outstanding = { action: 'None. Scope change complete.', owner: 'None' };
        break;
      default:
        outstanding = { action: 'None. Request closed.', owner: 'None' };
    }

    return {
      key: formatKey('request', r.seq),
      title: r.title,
      requestedChange: r.requestedChange,
      reason: r.reason,
      submittedAt: r.submittedAt,
      submittedBy: r.onBehalfOfName ? `${r.onBehalfOfName} (entered by ${r.submitterName})` : r.submitterName,
      isNewScope: r.isNewScope,
      status,
      statusLabel: STATUS_LABEL[status],
      relatedRequirements,
      decision: latest
        ? {
            outcome: latest.outcome,
            label:
              latest.outcome === 'accept'
                ? cycleAsOf === 'invalidated' || cycleAsOf === 'stale'
                  ? 'Accept Proposed Change (superseded; returned to review)'
                  : 'Accept Proposed Change'
                : latest.outcome === 'reject'
                  ? 'Reject'
                  : 'Request Clarification',
            reason: latest.reason,
            decidedAt: latest.decidedAt,
            decidedBy: latest.decidedBy,
          }
        : null,
      approvalStatus,
      approvals: cycleApprovals,
      assessment: proposalAssessment
        ? {
            revision: proposalAssessment.revision,
            scopeImpact: proposalAssessment.scopeImpact,
            timelineImpact: proposalAssessment.timelineImpact,
            timelineBasis: proposalAssessment.timelineBasis,
            effortHours: proposalAssessment.effortHours,
            assessedAt: proposalAssessment.assessedAt,
            assessedBy: proposalAssessment.assessedBy,
          }
        : null,
      proposal: proposalItems
        .filter((i) => i.kind !== 'reference_requirement')
        .map((i) => {
          const reqKey = i.requirementId && reqAsOf.get(i.requirementId) ? formatKey('requirement', reqAsOf.get(i.requirementId).seq) : null;
          const ver = i.baseMajor != null ? versionLabel(i.baseMajor, i.baseMinor) : null;
          const dKey = i.deliverableSeq ? `${formatKey('deliverable', i.deliverableSeq)} ${i.deliverableName}` : null;
          // Human-readable before/after for every kind of proposed item.
          const [before, proposed] =
            i.kind === 'modify_requirement'
              ? [`${reqKey} ${ver}: ${i.baseDescription}`, `${reqKey}: ${i.proposedDescription}`]
              : i.kind === 'retire_requirement'
                ? [`${reqKey} ${ver}: ${i.baseDescription}`, `${reqKey}: retired`]
                : i.kind === 'add_requirement'
                  ? ['No existing requirement', `New requirement: ${i.proposedDescription}`]
                  : i.kind === 'change_deliverable_date'
                    ? [`${dKey} due ${fmtDay(i.baseDueDate)}`, `${dKey} due ${fmtDay(i.proposedDueDate)}`]
                    : ['No existing deliverable', `New deliverable: ${i.proposedName}, due ${fmtDay(i.proposedDueDate)}`];
          return { kind: i.kind, requirementKey: reqKey, before, proposed, changeSummary: i.changeSummary };
        }),
      scopeChange: sc
        ? { key: formatKey('scopeChange', sc.seq), effectiveAt: sc.effectiveAt, versions: (sc.versions ?? []).map((v: any) => ({ ...v, requirementKey: formatKey('requirement', v.requirementSeq) })) }
        : null,
      outstanding,
    };
  });

  const order: RequestStatus[] = ['pending', 'clarification_requested', 'awaiting_client_approval', 'approved', 'rejected'];
  const groups = order.map((s) => ({ status: s, label: STATUS_LABEL[s], requests: rows.filter((r) => r.status === s) }));
  return {
    header: {
      project: detail.name,
      projectCode: detail.code,
      clientOrganization: detail.clientName,
      preparedBy: `${user.name}, ${ROLE_LABEL[project.role]}`,
      period: { from: p.from, to: p.to },
      statusAsOf: asOfDate,
      cutoff,
      generatedOn,
      includedRecords: rows.length,
      historical: dayEnd(asOfDate) < generatedOn,
    },
    groups,
    totals: groups.map((g) => ({ status: g.status, label: g.label, count: g.requests.length })),
    accepted: rows.filter((r) => r.status === 'approved' || r.status === 'awaiting_client_approval'),
    notAccepted: rows.filter((r) => r.status === 'pending' || r.status === 'clarification_requested' || r.status === 'rejected'),
  };
}
