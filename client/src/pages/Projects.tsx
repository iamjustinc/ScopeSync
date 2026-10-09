import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { useBreadcrumbs } from '../layout';
import { Card, Empty, Gate, PageHeader, Pill, ROLE_LABEL, useDocumentTitle } from '../ui';

export function ProjectsPage() {
  useDocumentTitle('Projects');
  useBreadcrumbs([['Projects']]);
  const state = useApi<{ projects: any[]; canCreate: boolean }>('/projects');
  const [q, setQ] = useState('');
  return (
    <Gate state={state}>
      {(d) => {
        const term = q.trim().toLowerCase();
        const rows = d.projects.filter((p) => !term || [p.name, p.clientName, p.managerName ?? ''].some((v: string) => v.toLowerCase().includes(term)));
        return (
          <>
            <PageHeader
              title="Projects"
              subtitle="All client implementation projects you can access."
              actions={
                d.canCreate && (
                  <Link className="btn btn-primary" to="/projects/new">
                    Create Project
                  </Link>
                )
              }
            />
            <Card
              title={`${d.projects.length} project${d.projects.length === 1 ? '' : 's'}`}
              actions={<input type="search" aria-label="Search projects" placeholder="Search by project, client, or manager" value={q} onChange={(e) => setQ(e.target.value)} />}
            >
              {d.projects.length === 0 ? (
                <Empty>You are not a member of any project yet. A project manager can add you to a workspace.</Empty>
              ) : (
                <table className="table">
                  <thead>
                    <tr>
                      <th>Project name</th>
                      <th>Client</th>
                      <th>Status</th>
                      <th>Project manager</th>
                      <th>Your role</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.code}>
                        <td>
                          <Link className="key-link" to={`/p/${p.code}/dashboard`}>
                            {p.name}
                          </Link>
                        </td>
                        <td>{p.clientName}</td>
                        <td>
                          <Pill status={p.status} />
                        </td>
                        <td>{p.managerName}</td>
                        <td>{ROLE_LABEL[p.myRole]}</td>
                        <td className="right">
                          <Link className="btn btn-small" to={`/p/${p.code}/dashboard`}>
                            Open Project
                          </Link>
                        </td>
                      </tr>
                    ))}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="muted">
                          No projects match “{q}”.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </Card>
          </>
        );
      }}
    </Gate>
  );
}
