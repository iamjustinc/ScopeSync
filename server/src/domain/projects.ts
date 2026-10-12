import type { PoolClient } from 'pg';
import { getPool, one, query, tx, type Db } from '../db/pool.js';
import { audit } from '../lib/audit.js';
import { now } from '../lib/clock.js';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { SessionUser } from '../auth/middleware.js';
import { ROLE_LABEL, type Role } from './permissions.js';

export const PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed'] as const;

export async function listProjectsForUser(userId: number) {
  return query(
    getPool(),
    `SELECT p.code, p.name, p.status, co.name AS "clientName", m.role AS "myRole",
            (SELECT string_agg(u.name, ', ' ORDER BY u.name)
               FROM project_memberships pm JOIN users u ON u.id = pm.user_id
              WHERE pm.project_id = p.id AND pm.role = 'manager') AS "managerName"
       FROM projects p
       JOIN project_memberships m ON m.project_id = p.id AND m.user_id = $1
       JOIN organizations co ON co.id = p.client_org_id
      ORDER BY p.created_at, p.id`,
    [userId],
  );
}

export async function listClientOrganizations() {
  return query(getPool(), `SELECT id, name FROM organizations WHERE kind = 'client' ORDER BY name`);
}

/** People who may be added to a project: provider colleagues plus the client organization's people. */
export async function directory(providerOrgId: number, clientOrgId: number | null) {
  return query(
    getPool(),
    `SELECT u.id, u.name, u.email, u.title, o.name AS "organizationName", o.kind AS "organizationKind"
       FROM users u JOIN organizations o ON o.id = u.organization_id
      WHERE u.organization_id = $1 OR ($2::bigint IS NOT NULL AND u.organization_id = $2)
      ORDER BY o.kind DESC, u.name`,
    [providerOrgId, clientOrgId],
  );
}

interface MemberInput {
  userId: number;
  role: Role;
}

/** Validates that a member/role combination respects organization boundaries. */
async function validateMember(
  db: Db,
  m: MemberInput,
  providerOrgId: number,
  clientOrgId: number,
): Promise<{ id: number; name: string }> {
  const u = await one<{ id: number; name: string; organization_id: number }>(
    db,
    'SELECT id, name, organization_id FROM users WHERE id = $1',
    [m.userId],
  );
  if (!u) throw badRequest('Unknown team member.', { members: 'One of the selected people no longer exists.' });
  if (m.role === 'client') {
    if (u.organization_id !== clientOrgId)
      throw badRequest('Only people from the client organization can be client stakeholders.', {
        members: `${u.name} is not part of the client organization.`,
      });
  } else if (u.organization_id !== providerOrgId) {
    throw badRequest('Client organization people can only hold the Client Stakeholder role.', {
      members: `${u.name} cannot be assigned the ${ROLE_LABEL[m.role]} role.`,
    });
  }
  return u;
}

export interface CreateProjectInput {
  name: string;
  description: string | null;
  clientOrgId: number;
  status: (typeof PROJECT_STATUSES)[number];
  startDate: string | null;
  goLiveDate: string | null;
  members: MemberInput[];
}

function assertDateOrder(start: string | null | undefined, goLive: string | null | undefined) {
  if (start && goLive && goLive < start)
    throw badRequest('Go-live cannot be before the start date.', { goLiveDate: 'Go-live cannot be before the start date.' });
}

export async function createProject(actor: SessionUser, input: CreateProjectInput) {
  if (actor.orgRole !== 'provider_manager') throw forbidden('Only project managers can create project workspaces.');
  assertDateOrder(input.startDate, input.goLiveDate);
  return tx(async (db) => {
    const clientOrg = await one(db, `SELECT id, name FROM organizations WHERE id = $1 AND kind = 'client'`, [
      input.clientOrgId,
    ]);
    if (!clientOrg) throw badRequest('Select a client organization.', { clientOrgId: 'Select a client organization.' });

    await db.query('LOCK TABLE projects IN SHARE ROW EXCLUSIVE MODE');
    const { next } = (await one<{ next: number }>(db, `SELECT COUNT(*)::int + 1 AS next FROM projects`))!;
    const code = `PRJ-${String(next).padStart(3, '0')}`;

    const project = (await one<{ id: number }>(
      db,
      `INSERT INTO projects (code, name, description, provider_org_id, client_org_id, status, start_date, go_live_date, created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING id`,
      [code, input.name, input.description ?? '', actor.organizationId, input.clientOrgId, input.status, input.startDate, input.goLiveDate, actor.id, now()],
    ))!;

    // The creator always manages the workspace they create.
    const members = new Map<number, Role>([[actor.id, 'manager']]);
    for (const m of input.members) if (m.userId !== actor.id) members.set(m.userId, m.role);
    for (const [userId, role] of members) {
      await validateMember(db, { userId, role }, actor.organizationId, input.clientOrgId);
      await db.query('INSERT INTO project_memberships (project_id, user_id, role, joined_at) VALUES ($1,$2,$3,$4)', [
        project.id,
        userId,
        role,
        now(),
      ]);
    }
    await audit(db, {
      projectId: project.id,
      entityType: 'project',
      entityId: project.id,
      entityKey: code,
      action: 'project.created',
      summary: `${actor.name} created the project workspace ${input.name}.`,
      actorId: actor.id,
      data: { members: members.size },
    });
    return { code };
  });
}

export async function getProjectDetail(projectId: number) {
  const p = await one(
    getPool(),
    `SELECT p.id, p.code, p.name, p.description, p.status, p.phase, p.start_date AS "startDate",
            p.go_live_date AS "goLiveDate", p.next_milestone AS "nextMilestone",
            p.next_milestone_date AS "nextMilestoneDate", co.id AS "clientOrgId", co.name AS "clientName",
            po.name AS "providerName",
            (SELECT string_agg(u.name, ', ' ORDER BY u.name) FROM project_memberships pm JOIN users u ON u.id = pm.user_id
              WHERE pm.project_id = p.id AND pm.role = 'manager') AS "managerName"
       FROM projects p
       JOIN organizations co ON co.id = p.client_org_id
       JOIN organizations po ON po.id = p.provider_org_id
      WHERE p.id = $1`,
    [projectId],
  );
  if (!p) throw notFound('Project not found.');
  return p;
}

export interface UpdateProjectInput {
  name?: string;
  description?: string | null;
  status?: (typeof PROJECT_STATUSES)[number];
  phase?: string | null;
  startDate?: string | null;
  goLiveDate?: string | null;
  nextMilestone?: string | null;
  nextMilestoneDate?: string | null;
}

const PROJECT_COLUMNS: Record<keyof UpdateProjectInput, string> = {
  name: 'name',
  description: 'description',
  status: 'status',
  phase: 'phase',
  startDate: 'start_date',
  goLiveDate: 'go_live_date',
  nextMilestone: 'next_milestone',
  nextMilestoneDate: 'next_milestone_date',
};

export async function updateProject(actor: SessionUser, projectId: number, input: UpdateProjectInput) {
  const sets: string[] = [];
  const params: unknown[] = [projectId];
  for (const [k, col] of Object.entries(PROJECT_COLUMNS) as [keyof UpdateProjectInput, string][]) {
    if (input[k] === undefined) continue;
    params.push(k === 'description' ? (input[k] ?? '') : input[k]);
    sets.push(`${col} = $${params.length}`);
  }
  if (!sets.length) return;
  await tx(async (db) => {
    const cur = (await one<{ start_date: string | null; go_live_date: string | null }>(
      db,
      'SELECT start_date, go_live_date FROM projects WHERE id = $1 FOR UPDATE',
      [projectId],
    ))!;
    assertDateOrder(input.startDate !== undefined ? input.startDate : cur.start_date, input.goLiveDate !== undefined ? input.goLiveDate : cur.go_live_date);
    await db.query(`UPDATE projects SET ${sets.join(', ')}, updated_at = $${params.length + 1} WHERE id = $1`, [...params, now()]);
    await audit(db, {
      projectId,
      entityType: 'project',
      entityId: projectId,
      action: 'project.updated',
      summary: `${actor.name} updated project details (${Object.keys(input).join(', ')}).`,
      actorId: actor.id,
    });
  });
}

export async function listMembers(projectId: number) {
  return query(
    getPool(),
    `SELECT u.id AS "userId", u.name, u.email, u.title, o.name AS "organizationName", o.kind AS "organizationKind",
            m.role, m.joined_at AS "joinedAt"
       FROM project_memberships m JOIN users u ON u.id = m.user_id JOIN organizations o ON o.id = u.organization_id
      WHERE m.project_id = $1
      ORDER BY CASE m.role WHEN 'manager' THEN 0 WHEN 'specialist' THEN 1 WHEN 'account_manager' THEN 2 ELSE 3 END, u.name`,
    [projectId],
  );
}

async function projectOrgs(db: Db, projectId: number) {
  return (await one<{ provider_org_id: number; client_org_id: number }>(
    db,
    'SELECT provider_org_id, client_org_id FROM projects WHERE id = $1',
    [projectId],
  ))!;
}

async function assertNotOpenApprover(db: PoolClient, projectId: number, userId: number) {
  const open = await one<{ seq: number }>(
    db,
    `SELECT r.seq FROM client_approvals a
       JOIN change_decisions d ON d.id = a.decision_id
       JOIN client_requests r ON r.id = d.request_id
      WHERE r.project_id = $1 AND a.approver_id = $2 AND d.cycle_status = 'awaiting' AND a.response = 'pending'
      LIMIT 1`,
    [projectId, userId],
  );
  if (open)
    throw conflict(
      `This person is a required approver on CR-${String(open.seq).padStart(3, '0')}, which is awaiting their response.`,
    );
}

export async function addMember(actor: SessionUser, projectId: number, m: MemberInput) {
  await tx(async (db) => {
    const orgs = await projectOrgs(db, projectId);
    const u = await validateMember(db, m, orgs.provider_org_id, orgs.client_org_id);
    const existing = await one(db, 'SELECT 1 FROM project_memberships WHERE project_id = $1 AND user_id = $2', [
      projectId,
      m.userId,
    ]);
    if (existing) throw conflict(`${u.name} is already a member of this project.`);
    await db.query('INSERT INTO project_memberships (project_id, user_id, role, joined_at) VALUES ($1,$2,$3,$4)', [
      projectId,
      m.userId,
      m.role,
      now(),
    ]);
    await audit(db, {
      projectId,
      entityType: 'membership',
      entityId: m.userId,
      action: 'member.added',
      summary: `${actor.name} added ${u.name} as ${ROLE_LABEL[m.role]}.`,
      actorId: actor.id,
    });
  });
}

async function managerCount(db: Db, projectId: number) {
  return (await one<{ n: number }>(
    db,
    `SELECT COUNT(*)::int AS n FROM project_memberships WHERE project_id = $1 AND role = 'manager'`,
    [projectId],
  ))!.n;
}

export async function changeMemberRole(actor: SessionUser, projectId: number, m: MemberInput) {
  await tx(async (db) => {
    const current = await one<{ role: Role }>(
      db,
      'SELECT role FROM project_memberships WHERE project_id = $1 AND user_id = $2 FOR UPDATE',
      [projectId, m.userId],
    );
    if (!current) throw notFound('Member not found.');
    if (current.role === m.role) return;
    const orgs = await projectOrgs(db, projectId);
    const u = await validateMember(db, m, orgs.provider_org_id, orgs.client_org_id);
    if (current.role === 'manager' && (await managerCount(db, projectId)) <= 1)
      throw conflict('A project must keep at least one project manager.');
    if (current.role === 'client') await assertNotOpenApprover(db, projectId, m.userId);
    await db.query('UPDATE project_memberships SET role = $3 WHERE project_id = $1 AND user_id = $2', [
      projectId,
      m.userId,
      m.role,
    ]);
    await audit(db, {
      projectId,
      entityType: 'membership',
      entityId: m.userId,
      action: 'member.role_changed',
      summary: `${actor.name} changed ${u.name}'s role from ${ROLE_LABEL[current.role]} to ${ROLE_LABEL[m.role]}.`,
      actorId: actor.id,
    });
  });
}

export async function removeMember(actor: SessionUser, projectId: number, userId: number) {
  await tx(async (db) => {
    const current = await one<{ role: Role; name: string }>(
      db,
      `SELECT m.role, u.name FROM project_memberships m JOIN users u ON u.id = m.user_id
        WHERE m.project_id = $1 AND m.user_id = $2 FOR UPDATE OF m`,
      [projectId, userId],
    );
    if (!current) throw notFound('Member not found.');
    if (current.role === 'manager' && (await managerCount(db, projectId)) <= 1)
      throw conflict('A project must keep at least one project manager.');
    await assertNotOpenApprover(db, projectId, userId);
    await db.query('DELETE FROM project_memberships WHERE project_id = $1 AND user_id = $2', [projectId, userId]);
    await audit(db, {
      projectId,
      entityType: 'membership',
      entityId: userId,
      action: 'member.removed',
      summary: `${actor.name} removed ${current.name} from the project.`,
      actorId: actor.id,
    });
  });
}

/** True when the user is a member of the project (any role). */
export async function isMember(db: Db, projectId: number, userId: number, roles?: Role[]) {
  const row = await one<{ role: Role }>(db, 'SELECT role FROM project_memberships WHERE project_id = $1 AND user_id = $2', [
    projectId,
    userId,
  ]);
  return !!row && (!roles || roles.includes(row.role));
}
