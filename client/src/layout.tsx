import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from './auth';
import { useApi } from './hooks';
import { Gate, initials } from './ui';

export interface ProjectInfo {
  project: {
    id: number;
    code: string;
    name: string;
    description: string;
    status: string;
    phase: string | null;
    startDate: string | null;
    goLiveDate: string | null;
    nextMilestone: string | null;
    nextMilestoneDate: string | null;
    clientOrgId: number;
    clientName: string;
    providerName: string;
    managerName: string | null;
  };
  role: 'manager' | 'specialist' | 'client' | 'account_manager';
  roleLabel: string;
  permissions: Record<string, boolean>;
  counts: { openRequests: number; awaitingMyApproval: number; openIssues: number; baselineRecorded: boolean };
}

interface ProjectCtxValue extends ProjectInfo {
  base: string;
  api: string;
  refresh: () => Promise<void>;
}

const ProjectCtx = createContext<ProjectCtxValue | null>(null);
export function useProject() {
  const v = useContext(ProjectCtx);
  if (!v) throw new Error('useProject outside a project route');
  return v;
}
export function useMaybeProject() {
  return useContext(ProjectCtx);
}

const Crumbs = createContext<(c: Array<[string, string?]>) => void>(() => {});
/** Pages declare their breadcrumb trail; the header renders it. */
export function useBreadcrumbs(c: Array<[string, string?]>) {
  const set = useContext(Crumbs);
  const key = JSON.stringify(c);
  useEffect(() => set(c), [key]); // eslint-disable-line react-hooks/exhaustive-deps
}

const ACCESS_SUMMARY: Record<string, Array<[boolean, string]>> = {
  manager: [
    [true, 'Create projects and record approved scope'],
    [true, 'Assess impact and record decisions'],
    [true, 'Manage issues, risks and assigned work'],
    [false, 'Respond to client approvals'],
  ],
  specialist: [
    [true, 'View current approved requirements'],
    [true, 'Add internal technical input'],
    [true, 'Flag and resolve requirement issues'],
    [true, 'Update your assigned work'],
    [false, 'Record decisions or approvals'],
  ],
  client: [
    [true, 'Submit and track change requests'],
    [true, 'Answer clarification questions'],
    [true, 'Approve or decline proposals when designated'],
    [false, 'See internal team notes'],
  ],
  account_manager: [
    [true, 'Monitor changes, requests and risks'],
    [true, 'Read internal notes and reports'],
    [false, 'Submit requests or record decisions'],
  ],
};

export function Shell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { projectCode } = useParams();
  const [crumbs, setCrumbs] = useState<Array<[string, string?]>>([]);
  const projectState = useApi<ProjectInfo>(projectCode ? `/projects/${projectCode}` : null);
  const [menuOpen, setMenuOpen] = useState(false);

  const ctx: ProjectCtxValue | null =
    projectCode && projectState.data && projectState.data.project.code === projectCode
      ? { ...projectState.data, base: `/p/${projectCode}`, api: `/projects/${projectCode}`, refresh: projectState.reload }
      : null;

  return (
    <Crumbs.Provider value={setCrumbs}>
      <ProjectCtx.Provider value={ctx}>
        <div className={`shell ${menuOpen ? 'menu-open' : ''}`}>
          <aside className="sidebar" aria-label="Main navigation">
            <Link to="/projects" className="brand">
              <span className="brand-mark" aria-hidden="true" />
              ScopeSync
            </Link>
            <nav onClick={() => setMenuOpen(false)}>
              <div className="nav-label">Workspace</div>
              <NavLink to="/projects" end>
                Projects
              </NavLink>
              {ctx && <ProjectNav ctx={ctx} />}
            </nav>
            {ctx && (
              <div className="access-box">
                <strong>Your access: {ctx.roleLabel}</strong>
                <ul>
                  {ACCESS_SUMMARY[ctx.role].map(([ok, text]) => (
                    <li key={text} className={ok ? 'yes' : 'no'}>
                      <span aria-hidden="true">{ok ? '✓' : '✕'}</span>
                      <span className="sr-only">{ok ? 'Allowed:' : 'Not allowed:'}</span> {text}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
          <div className="main">
            <header className="topbar">
              <button className="btn btn-small menu-toggle" aria-label="Toggle navigation" onClick={() => setMenuOpen((o) => !o)}>
                ☰
              </button>
              <nav className="breadcrumbs" aria-label="Breadcrumb">
                {crumbs.map(([label, to], i) => (
                  <span key={i}>
                    {i > 0 && <span className="sep">/</span>}
                    {to && i < crumbs.length - 1 ? <Link to={to}>{label}</Link> : <span aria-current={i === crumbs.length - 1 ? 'page' : undefined}>{label}</span>}
                  </span>
                ))}
              </nav>
              <div className="user-box">
                {ctx && <span className="role-chip">{ctx.roleLabel}</span>}
                <span className="avatar" aria-hidden="true">
                  {initials(user!.name)}
                </span>
                <span className="user-name">
                  <strong>{user!.name}</strong>
                  <small>{user!.organizationName}</small>
                </span>
                <button
                  className="btn btn-small"
                  onClick={async () => {
                    await logout();
                    navigate('/login');
                  }}
                >
                  Sign out
                </button>
              </div>
            </header>
            <main className="content" id="main">
              {projectCode ? <Gate state={projectState}>{() => (ctx ? <Outlet /> : null)}</Gate> : <Outlet />}
            </main>
          </div>
        </div>
      </ProjectCtx.Provider>
    </Crumbs.Provider>
  );
}

function ProjectNav({ ctx }: { ctx: ProjectCtxValue }) {
  const b = ctx.base;
  const p = ctx.permissions;
  const items: Array<[string, string, ReactNode?]> = [
    ['Dashboard', `${b}/dashboard`],
    ['Approved Scope', `${b}/scope`],
    ['Requirements', `${b}/requirements`],
    ['Requests', `${b}/requests`, ctx.counts.openRequests ? <span className="badge" title="Open requests">{ctx.counts.openRequests}</span> : null],
  ];
  if (p.submitRequest) items.push(['Submit Request', `${b}/requests/new`]);
  items.push([
    'Client Approvals',
    `${b}/approvals`,
    ctx.counts.awaitingMyApproval ? (
      <span className="badge badge-purple" title="Awaiting your approval">
        {ctx.counts.awaitingMyApproval}
      </span>
    ) : null,
  ]);
  items.push(['Issues & Work', `${b}/issues`]);
  items.push(['Report', `${b}/report`]);
  items.push(['Activity', `${b}/activity`]);
  items.push(['Team', `${b}/team`]);
  return (
    <>
      <div className="nav-label">Current project</div>
      <div className="nav-project">{ctx.project.name}</div>
      {items.map(([label, to, badge]) => (
        <NavLink key={to} to={to} end={to.endsWith('/requests')}>
          <span>{label}</span>
          {badge}
        </NavLink>
      ))}
    </>
  );
}
