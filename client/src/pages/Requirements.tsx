import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, fmtDate, Gate, PageHeader, Pill, useDocumentTitle } from '../ui';

export function RequirementsPage() {
  const ctx = useProject();
  useDocumentTitle('Requirements');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Requirements']]);
  const state = useApi<{ requirements: any[] }>(`${ctx.api}/requirements`);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [owner, setOwner] = useState('');
  const owners = useMemo(() => [...new Set((state.data?.requirements ?? []).map((r) => r.ownerName).filter(Boolean))].sort(), [state.data]);

  return (
    <>
      <PageHeader title="Requirements" subtitle="The current approved version of every requirement. Pending changes are shown but are not part of approved scope." />
      <Gate state={state}>
        {(d) => {
          if (!d.requirements.length) return <Empty>No approved requirements yet. The project manager records them on the Approved Scope page.</Empty>;
          const t = q.trim().toLowerCase();
          const rows = d.requirements.filter(
            (r) => (!t || r.key.toLowerCase().includes(t) || r.title.toLowerCase().includes(t)) && (!status || r.displayStatus === status) && (!owner || r.ownerName === owner),
          );
          return (
            <Card
              title={`${rows.length} of ${d.requirements.length} requirements`}
              actions={
                <div className="filters">
                  <input type="search" aria-label="Search by ID or title" placeholder="Search by ID or title" value={q} onChange={(e) => setQ(e.target.value)} />
                  <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">All statuses</option>
                    <option value="approved">Approved</option>
                    <option value="change_pending">Change Pending</option>
                    <option value="issue_open">Issue Open</option>
                    <option value="retired">Retired</option>
                  </select>
                  <select aria-label="Filter by owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
                    <option value="">All owners</option>
                    {owners.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </div>
              }
            >
              <table className="table">
                <thead>
                  <tr><th>Requirement ID</th><th>Title</th><th>Owner</th><th>Status</th><th>Current version</th><th>Pending change</th><th /></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key}>
                      <td><Link className="key-link" to={`${ctx.base}/requirements/${r.key}`}>{r.key}</Link></td>
                      <td>{r.title}</td>
                      <td className="nowrap">{r.ownerName}</td>
                      <td><Pill status={r.displayStatus === 'approved' ? 'approved' : r.displayStatus} label={r.displayStatus === 'approved' ? 'Approved' : undefined} tone={r.displayStatus === 'approved' ? 'green' : undefined} /></td>
                      <td className="nowrap">{r.version} <span className="muted">· {fmtDate(r.versionDate)}</span></td>
                      <td>
                        {r.pendingChanges.length
                          ? r.pendingChanges.map((c: any) => (
                              <div key={c.requestKey}>
                                <Link to={`${ctx.base}/requests/${c.requestKey}`}>{c.requestKey}</Link>{' '}
                                {c.kind === 'retire_requirement' ? 'proposes retirement' : `proposes ${c.proposedVersion}`}
                                {c.requestStatus !== 'awaiting_client_approval' && <span className="muted small"> (under review)</span>}
                              </div>
                            ))
                          : <span className="muted">None</span>}
                      </td>
                      <td className="right"><Link className="btn btn-small" to={`${ctx.base}/requirements/${r.key}`}>View Details</Link></td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={7} className="muted">No requirements match these filters.</td></tr>}
                </tbody>
              </table>
            </Card>
          );
        }}
      </Gate>
    </>
  );
}
