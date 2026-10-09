/**
 * Project role permission matrix (PRD §8). Every check here is enforced server-side;
 * the client only uses the same table to decide what to render.
 */
export const ROLES = ['manager', 'specialist', 'client', 'account_manager'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = {
  viewProject: ['manager', 'specialist', 'client', 'account_manager'],
  manageProject: ['manager'],
  manageMembers: ['manager'],
  recordBaseline: ['manager'],
  submitRequest: ['manager', 'client'],
  postRequestMessage: ['manager', 'specialist', 'client'],
  addSpecialistInput: ['manager', 'specialist'],
  saveAssessment: ['manager'],
  recordDecision: ['manager'],
  // Clients may respond only when they are a designated approver (checked separately).
  respondToApproval: ['client'],
  flagIssue: ['manager', 'specialist'],
  postIssueClarification: ['manager', 'specialist', 'client'],
  updateIssueStatus: ['manager', 'specialist'],
  viewTasks: ['manager', 'specialist', 'account_manager'],
  manageTasks: ['manager'],
  // Specialists may update progress only on tasks assigned to them (checked separately).
  updateTaskProgress: ['manager', 'specialist'],
  viewRisks: ['manager', 'specialist', 'account_manager'],
  manageRisks: ['manager'],
  viewInternalNotes: ['manager', 'specialist', 'account_manager'],
  viewReport: ['manager', 'specialist', 'client', 'account_manager'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function permissionsFor(role: Role): Record<Permission, boolean> {
  const out = {} as Record<Permission, boolean>;
  for (const p of Object.keys(PERMISSIONS) as Permission[]) out[p] = can(role, p);
  return out;
}

export const ROLE_LABEL: Record<Role, string> = {
  manager: 'Project Manager',
  specialist: 'Implementation Specialist',
  client: 'Client Stakeholder',
  account_manager: 'Account Manager',
};
