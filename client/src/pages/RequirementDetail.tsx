import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Field, FormError, fmtDate, Gate, PageHeader, Pill, TextDiff, useDocumentTitle, useToast } from '../ui';

export function RequirementDetailPage() {
  const ctx = useProject();
  const { key = '' } = useParams();
  useDocumentTitle(key);
  const state = useApi<any>(`${ctx.api}/requirements/${key}`);
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Requirements', `${ctx.base}/requirements`], [key]]);
  const [flagging, setFlagging] = useState(false);
  const b = ctx.base;

  return (
    <Gate state={state}>
      {(d) => {
        const cur = d.current;
        const awaiting = d.proposals.filter((p: any) => p.requestStatus === 'awaiting_client_approval');
        const overlay = d.status === 'retired' ? 'retired' : awaiting.length ? 'change_pending' : d.issues.some((i: any) => i.status !== 'resolved') ? 'issue_open' : null;
        return (
          <>
            <PageHeader
              recordKey={d.key}
              title={cur.title}
              subtitle={`Owner: ${cur.ownerName ?? 'Unassigned'} · Current approved version ${cur.version}, ${fmtDate(cur.recordedAt)}`}
              status={overlay && <Pill status={overlay} />}
              actions={
                <>
                  <Link className="btn" to={`${b}/requirements`}>Back to Requirements</Link>
                  {ctx.permissions.flagIssue && <button className="btn btn-primary" onClick={() => setFlagging((f) => !f)} aria-expanded={flagging}>Flag Issue</button>}
                </>
              }
            />
            {flagging && <FlagIssueForm reqKey={d.key} onDone={() => setFlagging(false)} />}
            <div className={d.proposals.length ? 'grid-2' : ''}>
              <div className="stack">
                <Card title={<><span className="state-label st-approved">Approved now</span> {cur.version}</>} className="card-green" actions={<Pill status={d.status === 'retired' ? 'retired' : 'current'} />}>
                  <p className="req-text">{cur.description}</p>
                  {d.status === 'retired' && <p className="banner banner-warn">This requirement was retired through an approved change. Its history is preserved.</p>}
                  <dl className="kv">
                    <dt>Owner</dt><dd>{cur.ownerName ?? '—'}</dd>
                    <dt>Status</dt><dd>{overlay ? <Pill status={overlay} /> : <Pill label="Approved" tone="green" />}</dd>
                    <dt>Approved on</dt><dd>{fmtDate(cur.recordedAt)}</dd>
                    <dt>Source</dt><dd>{cur.requestKey ? <Link to={`${b}/requests/${cur.requestKey}`}>{cur.requestKey}</Link> : 'Baseline'}</dd>
                  </dl>
                </Card>
              </div>
              <div className="stack">
                {d.proposals.map((p: any) => (
                  <Card key={p.requestKey} title={<><span className="state-label st-proposed">Proposed</span> {p.kind === 'retire_requirement' ? 'retirement' : p.proposedVersion}</>} className="card-amber" actions={<Pill status="proposed" />}>
                    {p.kind === 'retire_requirement' ? (
                      <p>{p.changeSummary}</p>
                    ) : (
                      <p className="req-text diff"><TextDiff before={cur.description} after={p.proposedDescription ?? ''} /></p>
                    )}
                    <p className="small">
                      <strong>This is not approved scope.</strong>{' '}
                      {p.requestStatus === 'awaiting_client_approval'
                        ? <>It takes effect only if <Link to={`${b}/requests/${p.requestKey}`}>{p.requestKey}</Link> receives all required client approvals.</>
                        : <>It is part of <Link to={`${b}/requests/${p.requestKey}`}>{p.requestKey}</Link>, which is still under review.</>}
                    </p>
                    {p.stale && <p className="banner banner-warn">Written against {p.baseVersion}; the requirement has since changed. It must be reassessed.</p>}
                  </Card>
                ))}
              </div>
            </div>
                <Card title="Version history" note="Approved versions are immutable">
                  <table className="table">
                    <thead><tr><th>Version</th><th>Date</th><th>What changed</th><th>Source</th><th>State</th></tr></thead>
                    <tbody>
                      {d.proposals.map((p: any) => (
                        <tr key={`p-${p.requestKey}`} className="row-proposed">
                          <td>{p.proposedVersion ?? '—'}</td>
                          <td>Not approved</td>
                          <td>{p.changeSummary}</td>
                          <td><Link to={`${b}/requests/${p.requestKey}`}>{p.requestKey}</Link></td>
                          <td><Pill status="proposed" /></td>
                        </tr>
                      ))}
                      {d.versions.map((v: any) => (
                        <tr key={v.id}>
                          <td>{v.version}</td>
                          <td className="nowrap">{fmtDate(v.recordedAt)}</td>
                          <td>{v.changeSummary}{v.retired && ' (retired)'}</td>
                          <td>{v.requestKey ? <Link to={`${b}/requests/${v.requestKey}`}>{v.requestKey}</Link> : 'Baseline'}</td>
                          <td><Pill status={v.state} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <details className="small">
                    <summary>Show the text of every version</summary>
                    {d.versions.map((v: any) => (
                      <div key={v.id} className="version-text">
                        <strong>{v.version}</strong> · {v.title} · owner {v.ownerName ?? '—'}
                        <p>{v.description}</p>
                      </div>
                    ))}
                  </details>
                </Card>
            <div className="grid-2">
              <div className="stack">
                <Card title="Associated decisions">
                  {d.decisions.length ? (
                    <table className="table">
                      <thead><tr><th>Request</th><th>Requested change</th><th>Decision date</th><th>Status</th></tr></thead>
                      <tbody>
                        {d.decisions.map((x: any) => (
                          <tr key={x.key}>
                            <td><Link to={`${b}/requests/${x.key}`}>{x.key}</Link></td>
                            <td>{x.title}</td>
                            <td className="nowrap">{fmtDate(x.decidedAt)}</td>
                            <td><Pill status={x.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : <p className="muted">No requests reference this requirement.</p>}
                </Card>
              </div>
              <div className="stack">
                <Card title="Open issues" actions={<Link to={`${b}/issues`}>View all issues</Link>}>
                  {d.issues.filter((i: any) => i.status !== 'resolved').length ? (
                    <ul className="list">
                      {d.issues.filter((i: any) => i.status !== 'resolved').map((i: any) => (
                        <li key={i.key}>
                          <div className="spread"><Link to={`${b}/issues?issue=${i.key}`}>{i.key}</Link><Pill status={i.status} /></div>
                          <div>{i.description}</div>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="muted">No open issues on this requirement.</p>}
                </Card>
              </div>
            </div>
          </>
        );
      }}
    </Gate>
  );
}

export function FlagIssueForm({ reqKey, onDone }: { reqKey?: string; onDone: () => void }) {
  const ctx = useProject();
  const toast = useToast();
  const navigate = useNavigate();
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  const m = useMutation();
  const [description, setDescription] = useState('');
  const [reqId, setReqId] = useState<string>('');
  const preset = lookups.data?.requirements.find((r: any) => r.key === reqKey);
  const selected = reqId || (preset ? String(preset.id) : '');
  async function submit(e: FormEvent) {
    e.preventDefault();
    let key = '';
    if (await m.run(async () => (key = (await post(`${ctx.api}/issues`, { requirementId: Number(selected) || 0, description })).key))) {
      toast(`${key} flagged.`);
      await ctx.refresh();
      onDone();
      navigate(`${ctx.base}/issues?issue=${key}`);
    }
  }
  return (
    <Card title="Flag a requirement issue">
      <form onSubmit={submit} noValidate>
        <FormError error={m.error} />
        <Field label="Requirement" required error={m.fieldError('requirementId')}>
          {(p) => (
            <select {...p} value={selected} onChange={(e) => setReqId(e.target.value)}>
              <option value="">Select a requirement</option>
              {(lookups.data?.requirements ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.key} {r.title}</option>)}
            </select>
          )}
        </Field>
        <Field label="What is unclear, missing or conflicting?" required error={m.fieldError('description')}>
          {(p) => <textarea {...p} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <div className="form-actions">
          <button className="btn btn-primary" disabled={m.pending}>{m.pending ? 'Flagging…' : 'Flag Issue'}</button>
          <button type="button" className="btn" onClick={onDone}>Cancel</button>
        </div>
      </form>
    </Card>
  );
}
