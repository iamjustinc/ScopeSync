import { Link, useSearchParams } from 'react-router-dom';
import { useApi } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, fmtDate, Gate, PageHeader, Pill, REQUEST_STATUS_OPTIONS, statusLabel, useDocumentTitle } from '../ui';

export function RequestsPage() {
  const ctx = useProject();
  useDocumentTitle('Requests');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Requests']]);
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') ?? '';
  const status = sp.get('status') ?? '';
  const submitterId = sp.get('submitterId') ?? '';
  const mine = sp.get('mine') === 'true';
  const qs = new URLSearchParams({ q, status, submitterId, ...(mine ? { mine: 'true' } : {}) }).toString();
  const state = useApi<{ total: number; requests: any[]; submitters: any[] }>(`${ctx.api}/requests?${qs}`);
  // Build on the address bar, which is always current, so two filters changed in quick
  // succession cannot overwrite each other with a not-yet-rendered value.
  const update = (k: string, v: string) => {
    const n = new URLSearchParams(window.location.search);
    if (v) n.set(k, v);
    else n.delete(k);
    setSp(n, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="Requests"
        subtitle={`Client change requests for ${ctx.project.name}. Open a request to see its assessment, decisions and approvals.`}
        actions={ctx.permissions.submitRequest && <Link className="btn btn-primary" to={`${ctx.base}/requests/new`}>Submit Request</Link>}
      />
      <Gate state={state}>
        {(d) => (
          <Card
            title={`${d.requests.length} of ${d.total} requests`}
            actions={
              <div className="filters">
                <input type="search" aria-label="Search by ID or change" placeholder="Search by ID or change" defaultValue={q} onChange={(e) => update('q', e.target.value)} />
                <select aria-label="Filter by status" value={status} onChange={(e) => update('status', e.target.value)}>
                  <option value="">All statuses</option>
                  {REQUEST_STATUS_OPTIONS.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
                </select>
                <select aria-label="Filter by submitter" value={submitterId} onChange={(e) => update('submitterId', e.target.value)}>
                  <option value="">All submitters</option>
                  {d.submitters.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <label className="check">
                  <input type="checkbox" checked={mine} onChange={(e) => update('mine', e.target.checked ? 'true' : '')} /> My requests
                </label>
              </div>
            }
          >
            <table className="table">
              <thead><tr><th>Request ID</th><th>Requested change</th><th>Submitted by</th><th>Submitted on</th><th>Status</th><th /></tr></thead>
              <tbody>
                {d.requests.map((r) => (
                  <tr key={r.key}>
                    <td><Link className="key-link" to={`${ctx.base}/requests/${r.key}`}>{r.key}</Link></td>
                    <td>{r.title}{r.isNewScope && <span className="tag">New scope</span>}</td>
                    <td>{r.submitterName}{r.onBehalfOfName && <div className="small muted">for {r.onBehalfOfName}</div>}</td>
                    <td className="nowrap">{fmtDate(r.submittedAt)}</td>
                    <td><Pill status={r.status} /></td>
                    <td className="right"><Link className="btn btn-small" to={`${ctx.base}/requests/${r.key}`}>View Details</Link></td>
                  </tr>
                ))}
                {!d.requests.length && <tr><td colSpan={6} className="muted">{d.total ? 'No requests match these filters.' : 'No requests have been submitted yet.'}</td></tr>}
              </tbody>
            </table>
          </Card>
        )}
      </Gate>
    </>
  );
}
