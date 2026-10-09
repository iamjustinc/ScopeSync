import type { NextFunction, Request, Response } from 'express';
import { getPool, one } from '../db/pool.js';
import { HttpError, notFound, unauthorized, forbidden } from '../lib/errors.js';
import { can, type Permission, type Role } from '../domain/permissions.js';

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  title: string | null;
  orgRole: 'provider_manager' | 'provider_staff' | 'client';
  organizationId: number;
  organizationName: string;
  organizationKind: 'provider' | 'client';
}

export interface ProjectContext {
  id: number;
  code: string;
  name: string;
  clientOrgId: number;
  providerOrgId: number;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
      project?: ProjectContext;
    }
  }
}

export async function loadUser(userId: number): Promise<SessionUser | undefined> {
  return one<SessionUser>(
    getPool(),
    `SELECT u.id, u.email, u.name, u.title, u.org_role AS "orgRole", u.organization_id AS "organizationId",
            o.name AS "organizationName", o.kind AS "organizationKind"
       FROM users u JOIN organizations o ON o.id = u.organization_id
      WHERE u.id = $1`,
    [userId],
  );
}

/** Rejects cross-site form posts: mutations must carry a header a plain HTML form cannot set. */
export function requireAppHeader(req: Request, _res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  if (req.get('X-Requested-With') !== 'ScopeSync') {
    return next(new HttpError(403, 'Missing request header.', 'csrf'));
  }
  next();
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const userId = req.session.userId;
  if (!userId) return next(unauthorized());
  const user = await loadUser(userId);
  if (!user) {
    req.session.destroy(() => {});
    return next(unauthorized());
  }
  req.user = user;
  next();
}

/**
 * Resolves :projectCode and the caller's membership. Non-members receive 404 so
 * arbitrary project codes do not reveal which projects exist.
 */
export async function projectContext(req: Request, _res: Response, next: NextFunction) {
  const code = String(req.params.projectCode ?? '');
  const row = await one<ProjectContext>(
    getPool(),
    `SELECT p.id, p.code, p.name, p.client_org_id AS "clientOrgId", p.provider_org_id AS "providerOrgId", m.role
       FROM projects p
       JOIN project_memberships m ON m.project_id = p.id AND m.user_id = $2
      WHERE p.code = $1`,
    [code, req.user!.id],
  );
  if (!row) return next(notFound('Project not found.'));
  req.project = row;
  next();
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!can(req.project?.role, permission)) return next(forbidden());
    next();
  };
}

export function assertCan(req: Request, permission: Permission): void {
  if (!can(req.project?.role, permission)) throw forbidden();
}
