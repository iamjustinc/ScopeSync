import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { patch, post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Field, FormError, fmtDate, Gate, PageHeader, Pill, Section, useDocumentTitle, useToast } from '../ui';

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
        const m = d.metrics;
        const w = d.work;
        const todo = w.total - w.done - w.inProgress - w.blocked;
        const pct = (n: number) => `${(n / Math.max(w.total, 1)) * 100}%`;
        return (
          <>
            <PageHeader
              eyebrow={`${p.code ?? ctx.project.code} · ${p.clientName}`}
              title={p.name}
              subtitle={p.description}
              status={<Pill status={p.status} />}
              actions={
                <>
                  {ctx.permissions.manageProject && (
                    <button className="btn" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
                      {editing ? 'Close' : 'Edit details'}
                    </button>
                  )}
                  <Link className="btn btn-primary" to={`${b}/requests`}>
                    Review requests
                  </Link>
                </>
              }
            />
            {editing && <ProjectEditor p={p} onSaved={async () => { setEditing(false); await reload(); }} />}

            <dl className="facts" aria-label="Project facts">
              <div><dt>Project manager</dt><dd>{p.managerName ?? 'Unassigned'}</dd></div>
              <div><dt>Phase</dt><dd>{p.phase ?? 'Not set'}</dd></div>
              <div><dt>Started</dt><dd>{fmtDate(p.startDate)}</dd></div>
              <div><dt>Go-live</dt><dd>{fmtDate(p.goLiveDate)}</dd></div>
              <div>
                <dt>Next milestone</dt>
                <dd>{p.nextMilestone ? <>{p.nextMilestone} <small>{fmtDate(p.nextMilestoneDate)}</small></> : 'Not set'}</dd>
              </div>
              <div>
                <dt>Approved baseline</dt>
                <dd>{d.scopeSummary ? <>v1.0 <small>recorded {fmtDate(d.scopeSummary.approvedOn)}</small></> : <Link to={`${b}/scope`}>Not recorded</Link>}</dd>
              </div>
            </dl>

            <div className="grid-main-side">
              <div className="stack">
                <Section title="Requests needing action" count={d.pendingRequests.length} note="Not part of approved scope yet" actions={<Link to={`${b}/requests`}>All requests</Link>}>
                  {d.pendingRequests.length ? (
                    <ul className="list attention">
                      {d.pendingRequests.map((r: any) => (
                        <li key={r.key}>
                          <Link className="key-link" to={`${b}/requests/${r.key}`}>{r.key}</Link>
                          <span className="what">{r.title}</span>
                          <Pill status={r.status} />
                          <span className="next">
                            <span>Next: <b>{r.nextStep}</b></span>
                            <span>Owner: <b>{r.responsible}</b></span>
                            <span>Submitted {fmtDate(r.submittedAt)}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">No open requests. New client requests appear here until they are approved or rejected.</p>
                  )}
                </Section>

                {d.blockedTasks && d.blockedTasks.length > 0 && (
                  <Section title="Blocked work" count={d.blockedTasks.length} actions={<Link to={`${b}/issues?tab=work`}>Assigned work</Link>}>
                    <ul className="list attention">
                      {d.blockedTasks.map((t: any) => (
                        <li key={t.key}>
                          <span className="key-link">{t.key}</span>
                          <span className="what">{t.title}</span>
                          <Pill status="blocked" />
                          <span className="next">
                            <span>Blocker: <b>{t.blocker}</b></span>
                            <span>Owner: <b>{t.assigneeName}</b></span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                {d.risks && <RisksSection risks={d.risks} canManage={ctx.permissions.manageRisks} onChange={reload} />}
              </div>

              <div className="stack">
                <Section title="Scope position" actions={<Link to={`${b}/scope`}>Approved scope</Link>}>
                  <dl className="ledger">
                    <div>
                      <dt><Link to={`${b}/requirements`}>Approved requirements</Link></dt>
                      <dd>{m.approvedRequirements}</dd>
                    </div>
                    <div>
                      <dt title="Changes applied to approved scope after every required client approval">Approved changes since baseline</dt>
                      <dd>{m.approvedChanges}</dd>
                    </div>
                    <div>
                      <dt title="Pending, clarification requested, or awaiting client approval">
                        <Link to={`${b}/requests`}>Open requests</Link>
                      </dt>
                      <dd>{m.pendingRequests}</dd>
                    </div>
                    <div>
                      <dt><Link to={`${b}/issues`}>Open requirement issues</Link></dt>
                      <dd>{m.openIssues}</dd>
                    </div>
                    {m.unresolvedRisks !== null && (
                      <div>
                        <dt><a href="#risks">Unresolved risks</a></dt>
                        <dd>{m.unresolvedRisks}</dd>
                      </div>
                    )}
                  </dl>
                </Section>

                <Section title="Work progress" actions={<Link to={`${b}/issues?tab=work`}>Assigned work</Link>}>
                  {w.percent === null ? (
                    <p className="muted">No work recorded.</p>
                  ) : (
                    <>
                      <div className="spread">
                        <span className="num">
                          {w.done} of {w.total} tasks done
                        </span>
                        <span className="muted num">{w.percent}%</span>
                      </div>
                      <div className="workbar" role="img" aria-label={`${w.done} done, ${w.inProgress} in progress, ${w.blocked} blocked, ${todo} not started, of ${w.total} tasks`}>
                        <span className="seg-done" style={{ width: pct(w.done) }} />
                        <span className="seg-progress" style={{ width: pct(w.inProgress) }} />
                        <span className="seg-blocked" style={{ width: pct(w.blocked) }} />
                      </div>
                      <ul className="workbar-legend">
                        <li><i className="seg-done" />{w.done} done</li>
                        <li><i className="seg-progress" />{w.inProgress} in progress</li>
                        <li><i className="seg-blocked" />{w.blocked} blocked</li>
                        <li><i className="seg-todo" />{todo} not started</li>
                      </ul>
                    </>
                  )}
                </Section>

                <Section title="Approved changes" count={d.approvedChanges.length} collapsible>
                  {d.approvedChanges.length ? (
                    <ul className="list">
                      {d.approvedChanges.map((c: any) => (
                        <li key={c.key}>
                          <Link className="key-link" to={`${b}/requests/${c.requestKey}`}>{c.requestKey}</Link> {c.title}
                          <div className="small muted num">
                            {c.key} · applied {fmtDate(c.effectiveAt)} · {c.versionChanges ?? 'Deliverables only'}
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">{d.scopeSummary ? 'No changes since the baseline.' : 'The approved baseline has not been recorded yet.'}</p>
                  )}
                </Section>

                <Section title="Recent activity" collapsible actions={<Link to={`${b}/activity`}>All activity</Link>}>
                  <ActivityList events={d.activity} base={b} />
                </Section>
              </div>
            </div>
          </>
        );
      }}
    </Gate>
  );
}

export function ActivityList({ events, base }: { events: any[]; base: string }) {
  if (!events.length) return <p className="muted">No activity yet.</p>;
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
            <div>{to ? <Link to={to} style={{ color: 'inherit' }}>{e.summary}</Link> : e.summary}</div>
            <div className="small muted num">{fmtDate(e.occurredAt)}</div>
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
    <Section
        id="risks"
        title="Unresolved risks"
        count={risks.length}
        collapsible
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
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Unresolved risks table">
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
          </div>
        ) : (
          <p className="muted">No unresolved risks.</p>
        )}
    </Section>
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
