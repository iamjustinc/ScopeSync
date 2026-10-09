import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { patch, post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, Field, FormError, fmtDate, Gate, PageHeader, Pill, useDocumentTitle, useToast } from '../ui';

export function DashboardPage() {
  const ctx = useProject();
  useDocumentTitle(`${ctx.project.name} dashboard`);
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Dashboard']]);
  const state = useApi<any>(`${ctx.api}/dashboard`);
  const [editing, setEditing] = useState(false);
  const reload = async () => {
    await Promise.all([state.reload(), ctx.refresh()]);
  };

  return (
    <Gate state={state}>
      {(d) => {
        const p = d.project;
        const b = ctx.base;
        return (
          <>
            <PageHeader
              title={p.name}
              subtitle={p.description}
              status={<Pill status={p.status} />}
              actions={
                ctx.permissions.manageProject && (
                  <button className="btn btn-small" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
                    {editing ? 'Close' : 'Edit details'}
                  </button>
                )
              }
            />
            {editing && <ProjectEditor p={p} onSaved={async () => { setEditing(false); await reload(); }} />}
            <Card title="Project overview">
              <dl className="overview">
                <div><dt>Client</dt><dd>{p.clientName}</dd></div>
                <div><dt>Manager</dt><dd>{p.managerName}</dd></div>
                <div><dt>Started</dt><dd>{fmtDate(p.startDate)}</dd></div>
                <div><dt>Go-live</dt><dd>{fmtDate(p.goLiveDate)}</dd></div>
                <div><dt>Phase</dt><dd>{p.phase ?? '—'}</dd></div>
                <div><dt>Next milestone</dt><dd>{p.nextMilestone ? `${p.nextMilestone}, ${fmtDate(p.nextMilestoneDate)}` : '—'}</dd></div>
                <div className="work">
                  <dt>Work completed</dt>
                  {d.work.percent === null ? (
                    <dd className="muted">No work recorded</dd>
                  ) : (
                    <dd>
                      <strong>{d.work.percent}%</strong>
                      <div className="progress" role="progressbar" aria-valuenow={d.work.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Work completed">
                        <span style={{ width: `${d.work.percent}%` }} />
                      </div>
                      <small className="muted">
                        {d.work.done} of {d.work.total} tasks done · {d.work.inProgress} in progress · {d.work.blocked} blocked
                      </small>
                    </dd>
                  )}
                </div>
              </dl>
            </Card>

            <div className="metrics">
              <Metric n={d.metrics.approvedRequirements} label="Approved requirements" to={`${b}/requirements`} link="View requirements" />
              <Metric
                n={d.metrics.pendingRequests}
                label="Pending requests"
                to={`${b}/requests`}
                link="Review requests"
                title="Requests that are Pending, Clarification Requested, or Awaiting Client Approval. None of these are part of approved scope."
              />
              <Metric n={d.metrics.approvedChanges} label="Approved changes" to={`${b}/scope`} link="View approved scope" title="Changes applied to approved scope after every required client approval." />
              {d.metrics.unresolvedRisks !== null ? (
                <Metric n={d.metrics.unresolvedRisks} label="Unresolved risks" to="#risks" link="See risks below" />
              ) : (
                <Metric n={d.metrics.openIssues} label="Open requirement issues" to={`${b}/issues`} link="View issues" />
              )}
            </div>

            <div className="grid-3">
              <div className="stack">
                <Card title="Approved scope summary" actions={<Link to={`${b}/scope`}>View approved scope</Link>}>
                  {d.scopeSummary ? (
                    <dl className="kv">
                      <dt>Initial scope</dt>
                      <dd>
                        Baseline v1.0, approved {fmtDate(d.scopeSummary.approvedOn)}
                      </dd>
                      <dt>Requirements</dt>
                      <dd>{d.scopeSummary.requirements} approved</dd>
                      <dt>Deliverables</dt>
                      <dd>{d.scopeSummary.deliverables} approved</dd>
                      <dt>Last change</dt>
                      <dd>
                        {d.scopeSummary.lastChange ? (
                          <>
                            <Link to={`${b}/requests/${d.scopeSummary.lastChange.requestKey}`}>{d.scopeSummary.lastChange.requestKey}</Link>, {fmtDate(d.scopeSummary.lastChange.effectiveAt)}
                          </>
                        ) : (
                          'None since baseline'
                        )}
                      </dd>
                    </dl>
                  ) : (
                    <Empty>The approved baseline has not been recorded yet.</Empty>
                  )}
                </Card>
                <Card title="Approved changes">
                  {d.approvedChanges.length ? (
                    <ul className="list">
                      {d.approvedChanges.map((c: any) => (
                        <li key={c.key}>
                          <Link to={`${b}/requests/${c.requestKey}`}>{c.requestKey}</Link> {c.title}
                          <div className="small muted">
                            {c.key} · {fmtDate(c.effectiveAt)} · {c.versionChanges ?? 'Deliverables only'}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <Empty>No changes since the baseline.</Empty>
                  )}
                </Card>
              </div>
              <Card title="Pending requests" actions={<Link to={`${b}/requests`}>View all</Link>}>
                {d.pendingRequests.length ? (
                  <ul className="list">
                    {d.pendingRequests.map((r: any) => (
                      <li key={r.key}>
                        <div className="spread">
                          <Link to={`${b}/requests/${r.key}`}>{r.key}</Link>
                          <Pill status={r.status} />
                        </div>
                        <div>{r.title}</div>
                        <div className="small muted">Not part of approved scope</div>
                        <div className="small">
                          Next: {r.nextStep} · <span className="muted">Responsible:</span> {r.responsible}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty>No open requests.</Empty>
                )}
              </Card>
              <Card title="Recent activity" actions={<Link to={`${b}/activity`}>View all</Link>}>
                <ActivityList events={d.activity} base={b} />
              </Card>
            </div>

            {d.risks && <RisksSection risks={d.risks} canManage={ctx.permissions.manageRisks} onChange={reload} />}
            {d.blockedTasks && d.blockedTasks.length > 0 && (
              <Card title="Blocked work" actions={<Link to={`${b}/issues?tab=work`}>Assigned work</Link>}>
                <ul className="list">
                  {d.blockedTasks.map((t: any) => (
                    <li key={t.key}>
                      <strong>{t.key}</strong> {t.title} <span className="muted">({t.assigneeName})</span>
                      <div className="small">Blocker: {t.blocker}</div>
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </>
        );
      }}
    </Gate>
  );
}

function Metric({ n, label, to, link, title }: { n: number; label: string; to: string; link: string; title?: string }) {
  return (
    <div className="metric" title={title}>
      <div className="metric-n">{n}</div>
      <div className="metric-label">
        {label}
        {title && <span className="info" aria-label={title} tabIndex={0}> ⓘ</span>}
      </div>
      {to.startsWith('#') ? <a href={to}>{link}</a> : <Link to={to}>{link}</Link>}
    </div>
  );
}

export function ActivityList({ events, base }: { events: any[]; base: string }) {
  if (!events.length) return <Empty>No activity yet.</Empty>;
  const href = (e: any) => {
    if (!e.entityKey) return null;
    if (e.entityType === 'request') return `${base}/requests/${e.entityKey}`;
    if (e.entityType === 'issue') return `${base}/issues?issue=${e.entityKey}`;
    if (e.entityType === 'task') return `${base}/issues?tab=work`;
    if (e.entityType === 'scope_change') return `${base}/scope`;
    if (e.entityType === 'risk') return `${base}/dashboard#risks`;
    return null;
  };
  return (
    <ul className="list activity">
      {events.map((e) => {
        const to = href(e);
        return (
          <li key={e.id}>
            <div className="small muted">{fmtDate(e.occurredAt)}</div>
            <div>{e.summary}</div>
            {to && (
              <Link className="small" to={to}>
                View details
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ProjectEditor({ p, onSaved }: { p: any; onSaved: () => void }) {
  const ctx = useProject();
  const toast = useToast();
  const m = useMutation();
  const [f, setF] = useState({
    status: p.status,
    phase: p.phase ?? '',
    startDate: p.startDate ?? '',
    goLiveDate: p.goLiveDate ?? '',
    nextMilestone: p.nextMilestone ?? '',
    nextMilestoneDate: p.nextMilestoneDate ?? '',
    description: p.description ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function save(e: FormEvent) {
    e.preventDefault();
    if (await m.run(() => patch(ctx.api, f))) {
      toast('Project details saved.');
      onSaved();
    }
  }
  return (
    <Card title="Edit project details">
      <form onSubmit={save} noValidate>
        <FormError error={m.error} />
        <div className="row">
          <Field label="Status">
            {(pp) => (
              <select {...pp} value={f.status} onChange={set('status')}>
                <option value="planning">Planning</option>
                <option value="active">Active</option>
                <option value="on_hold">On Hold</option>
                <option value="completed">Completed</option>
              </select>
            )}
          </Field>
          <Field label="Phase">{(pp) => <input {...pp} value={f.phase} onChange={set('phase')} />}</Field>
          <Field label="Start date" error={m.fieldError('startDate')}>{(pp) => <input {...pp} type="date" value={f.startDate} onChange={set('startDate')} />}</Field>
          <Field label="Go-live date" error={m.fieldError('goLiveDate')}>{(pp) => <input {...pp} type="date" value={f.goLiveDate} onChange={set('goLiveDate')} />}</Field>
        </div>
        <div className="row">
          <Field label="Next milestone">{(pp) => <input {...pp} value={f.nextMilestone} onChange={set('nextMilestone')} />}</Field>
          <Field label="Milestone date" error={m.fieldError('nextMilestoneDate')}>{(pp) => <input {...pp} type="date" value={f.nextMilestoneDate} onChange={set('nextMilestoneDate')} />}</Field>
        </div>
        <Field label="Description">{(pp) => <textarea {...pp} rows={2} value={f.description} onChange={set('description')} />}</Field>
        <button className="btn btn-primary" disabled={m.pending}>
          {m.pending ? 'Saving…' : 'Save details'}
        </button>
      </form>
    </Card>
  );
}

function RisksSection({ risks, canManage, onChange }: { risks: any[]; canManage: boolean; onChange: () => Promise<void> }) {
  const ctx = useProject();
  const [mode, setMode] = useState<null | 'new' | string>(null);
  return (
    <div id="risks">
      <Card
        title={`Unresolved risks (${risks.length})`}
        actions={
          canManage && (
            <button className="btn btn-small" onClick={() => setMode(mode === 'new' ? null : 'new')}>
              {mode === 'new' ? 'Cancel' : 'Add risk'}
            </button>
          )
        }
      >
        {mode === 'new' && <RiskForm onDone={async () => { setMode(null); await onChange(); }} />}
        {risks.length ? (
          <table className="table">
            <thead>
              <tr>
                <th>Risk</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Owner (responsible)</th>
                <th>Linked</th>
                {canManage && <th />}
              </tr>
            </thead>
            <tbody>
              {risks.map((k) => (
                <tr key={k.key}>
                  <td>
                    <strong>{k.key}</strong> {k.title}
                    <div className="small muted">{k.description}</div>
                    {mode === k.key && <RiskForm risk={k} onDone={async () => { setMode(null); await onChange(); }} />}
                  </td>
                  <td><Pill status={k.severity} /></td>
                  <td><Pill status={k.status} /></td>
                  <td>{k.ownerName ?? 'Unassigned'}</td>
                  <td className="small">
                    {k.requestKey && <Link to={`${ctx.base}/requests/${k.requestKey}`}>{k.requestKey}</Link>} {k.requirementKey && <Link to={`${ctx.base}/requirements/${k.requirementKey}`}>{k.requirementKey}</Link>}
                  </td>
                  {canManage && (
                    <td>
                      <button className="btn btn-small" onClick={() => setMode(mode === k.key ? null : k.key)}>
                        {mode === k.key ? 'Close' : 'Edit'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Empty>No unresolved risks.</Empty>
        )}
      </Card>
    </div>
  );
}

function RiskForm({ risk, onDone }: { risk?: any; onDone: () => void }) {
  const ctx = useProject();
  const toast = useToast();
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  const requests = useApi<any>(`${ctx.api}/requests`);
  const m = useMutation();
  const [f, setF] = useState({
    title: risk?.title ?? '',
    description: risk?.description ?? '',
    severity: risk?.severity ?? 'medium',
    ownerId: risk?.ownerId ? String(risk.ownerId) : '',
    requestId: risk?.requestId ? String(risk.requestId) : '',
    requirementId: risk?.requirementId ? String(risk.requirementId) : '',
    status: risk?.status ?? 'open',
    resolution: risk?.resolution ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (v: string) => (v ? Number(v) : null);
  async function save(e: FormEvent) {
    e.preventDefault();
    const body: any = { title: f.title, description: f.description, severity: f.severity, ownerId: num(f.ownerId), requestId: num(f.requestId), requirementId: num(f.requirementId) };
    if (risk) {
      body.status = f.status;
      body.resolution = f.resolution;
    }
    const ok = await m.run(() => (risk ? patch(`${ctx.api}/risks/${risk.key}`, body) : post(`${ctx.api}/risks`, body)));
    if (ok) {
      toast(risk ? `${risk.key} saved.` : 'Risk recorded.');
      onDone();
    }
  }
  const staff = (lookups.data?.members ?? []).filter((x: any) => x.role !== 'client');
  return (
    <form className="inline-form" onSubmit={save} noValidate>
      <FormError error={m.error} />
      <div className="row">
        <Field label="Title" required error={m.fieldError('title')}>{(p) => <input {...p} value={f.title} onChange={set('title')} />}</Field>
        <Field label="Severity">
          {(p) => (
            <select {...p} value={f.severity} onChange={set('severity')}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          )}
        </Field>
        <Field label="Owner" error={m.fieldError('ownerId')}>
          {(p) => (
            <select {...p} value={f.ownerId} onChange={set('ownerId')}>
              <option value="">Unassigned</option>
              {staff.map((x: any) => <option key={x.userId} value={x.userId}>{x.name}</option>)}
            </select>
          )}
        </Field>
      </div>
      <Field label="Description" required error={m.fieldError('description')}>{(p) => <textarea {...p} rows={2} value={f.description} onChange={set('description')} />}</Field>
      <div className="row">
        <Field label="Linked request">
          {(p) => (
            <select {...p} value={f.requestId} onChange={set('requestId')}>
              <option value="">None</option>
              {(requests.data?.requests ?? []).map((r: any) => <option key={r.key} value={r.id ?? ''} disabled={!r.id}>{r.key} {r.title}</option>)}
            </select>
          )}
        </Field>
        <Field label="Linked requirement">
          {(p) => (
            <select {...p} value={f.requirementId} onChange={set('requirementId')}>
              <option value="">None</option>
              {(lookups.data?.requirements ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.key} {r.title}</option>)}
            </select>
          )}
        </Field>
        {risk && (
          <Field label="Status">
            {(p) => (
              <select {...p} value={f.status} onChange={set('status')}>
                <option value="open">Open</option>
                <option value="mitigating">Mitigating</option>
                <option value="resolved">Resolved</option>
              </select>
            )}
          </Field>
        )}
      </div>
      {risk && f.status === 'resolved' && (
        <Field label="Resolution" required error={m.fieldError('resolution')}>{(p) => <textarea {...p} rows={2} value={f.resolution} onChange={set('resolution')} />}</Field>
      )}
      <button className="btn btn-primary btn-small" disabled={m.pending}>{m.pending ? 'Saving…' : risk ? 'Save risk' : 'Add risk'}</button>
    </form>
  );
}
