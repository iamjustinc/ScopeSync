import { useState, type CSSProperties, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { patch, post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Field, FormError, fmtDate, Gate, Icon, initials, Pill, Section, todayIso, useDocumentTitle, useToast } from '../ui';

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
        return (
          <>
            <section className="overview-hero rise" aria-labelledby="project-title">
              <div className="overview-top">
                <div>
                  <div className="eyebrow">
                    {p.code ?? ctx.project.code} · {p.clientName}
                  </div>
                  <div className="overview-title">
                    <h1 id="project-title">{p.name}</h1>
                    <Pill status={p.status} />
                  </div>
                  {p.description && <p className="overview-desc">{p.description}</p>}
                </div>
                <div>
                  <dl className="milestone">
                    <dt>Next milestone</dt>
                    <dd>
                      {p.nextMilestone ?? 'Not set'}
                      {p.nextMilestoneDate && <small>{fmtDate(p.nextMilestoneDate)}{daysUntil(p.nextMilestoneDate)}</small>}
                    </dd>
                  </dl>
                  <div className="overview-actions">
                    {ctx.permissions.manageProject && (
                      <button className="btn" onClick={() => setEditing((e) => !e)} aria-expanded={editing}>
                        {editing ? 'Close' : 'Edit details'}
                      </button>
                    )}
                    <Link className="btn btn-primary" to={`${b}/requests`}>
                      Review requests
                    </Link>
                  </div>
                </div>
              </div>
              <dl className="overview-facts" aria-label="Project facts">
                <div><dt>Manager</dt><dd>{p.managerName ?? 'Unassigned'}</dd></div>
                <div><dt>Phase</dt><dd>{p.phase ?? 'Not set'}</dd></div>
                <div><dt>Started</dt><dd>{fmtDate(p.startDate)}</dd></div>
                <div><dt>Go-live</dt><dd>{fmtDate(p.goLiveDate)}</dd></div>
                <div>
                  <dt>Baseline</dt>
                  <dd>{d.scopeSummary ? <>v1.0, recorded {fmtDate(d.scopeSummary.approvedOn)}</> : <Link to={`${b}/scope`}>Not recorded</Link>}</dd>
                </div>
              </dl>
            </section>
            {editing && <ProjectEditor p={p} onSaved={async () => { setEditing(false); await reload(); }} />}

            <ChangePipeline base={b} api={ctx.api} />

            <div className="grid-main-side">
              <div className="stack">
                <Section title="Requests needing action" count={d.pendingRequests.length} note="Not part of approved scope yet" actions={<Link to={`${b}/requests`}>All requests</Link>}>
                  {d.pendingRequests.length ? (
                    <ul className="attention-card">
                      {d.pendingRequests.map((r: any, i: number) => (
                        <li key={r.key} className={`rise acc-${r.status}`} style={{ '--i': i + 2 } as CSSProperties}>
                          <div>
                            <div className="ac-key">{r.key} · submitted {fmtDate(r.submittedAt)}</div>
                            <Link className="ac-title" to={`${b}/requests/${r.key}`}>{r.title}</Link>
                          </div>
                          <span className="ac-status"><Pill status={r.status} /></span>
                          <div className="ac-meta">
                            <span className="ac-next"><Icon name="arrow" /><span><span className="sr-only">Next: </span>{r.nextStep}</span></span>
                            <span className="ac-owner">
                              <span aria-hidden="true">{String(r.responsible).split(', ').map((n: string) => <span key={n} className="mini-avatar">{initials(n)}</span>)}</span>
                              <span><span className="sr-only">Owner: </span>{r.responsible}</span>
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">No open requests. New client requests appear here until they are approved or rejected.</p>
                  )}
                </Section>

                {d.blockedTasks && d.blockedTasks.length > 0 && (
                  <Section title="Blocked work" count={d.blockedTasks.length} actions={<Link to={`${b}/issues?tab=work`}>Assigned work</Link>}>
                    <ul className="attention-card">
                      {d.blockedTasks.map((t: any) => (
                        <li key={t.key} className="acc-blocked">
                          <div>
                            <div className="ac-key">{t.key}</div>
                            <span className="ac-title">{t.title}</span>
                          </div>
                          <span className="ac-status"><Pill status="blocked" /></span>
                          <div className="ac-meta">
                            <span className="ac-next"><span className="sr-only">Blocker: </span>{t.blocker}</span>
                            <span className="ac-owner">
                              <span className="mini-avatar" aria-hidden="true">{initials(t.assigneeName ?? '?')}</span>
                              <span><span className="sr-only">Owner: </span>{t.assigneeName}</span>
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </Section>
                )}

                {d.risks && <RisksSection risks={d.risks} canManage={ctx.permissions.manageRisks} onChange={reload} />}
              </div>

              <div className="stack">
                <div className="side-panel">
                  <Section title="Work progress" actions={<Link to={`${b}/issues?tab=work`}>Assigned work</Link>}>
                    {w.percent === null ? (
                      <p className="muted">No work recorded.</p>
                    ) : (
                      <div className="work-ring">
                        <WorkRing w={w} todo={todo} />
                        <div>
                          <p className="num" style={{ fontWeight: 600 }}>{w.done} of {w.total} tasks done</p>
                          <ul className="work-legend">
                            <li><i style={{ background: 'var(--teal)' }} />Done<b>{w.done}</b></li>
                            <li><i style={{ background: '#7fb8b4' }} />In progress<b>{w.inProgress}</b></li>
                            <li><i style={{ background: 'var(--danger)' }} />Blocked<b>{w.blocked}</b></li>
                            <li><i style={{ background: 'var(--neutral-edge)' }} />Not started<b>{todo}</b></li>
                          </ul>
                        </div>
                      </div>
                    )}
                  </Section>
                </div>

                <div className="side-panel">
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
                </div>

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

/** "in 12 days" for a future date, nothing otherwise. */
function daysUntil(iso: string) {
  const days = Math.round((Date.parse(iso + 'T00:00:00Z') - Date.parse(todayIso() + 'T00:00:00Z')) / 86400000);
  if (days > 1) return ` · in ${days} days`;
  if (days === 1) return ' · tomorrow';
  if (days === 0) return ' · today';
  return '';
}

const PIPELINE: Array<{ status: string; cls: string; label: string; hint: string }> = [
  { status: 'pending', cls: 'sn-pending', label: 'Pending', hint: 'Waiting for assessment or a decision' },
  { status: 'awaiting_client_approval', cls: 'sn-awaiting', label: 'Awaiting client approval', hint: 'Accepted; scope unchanged until every approver signs' },
  { status: 'approved', cls: 'sn-approved', label: 'Approved', hint: 'Applied to approved scope' },
  { status: 'clarification_requested', cls: 'sn-clarify', label: 'Clarification requested', hint: 'Waiting for the client to answer' },
  { status: 'rejected', cls: 'sn-rejected', label: 'Rejected', hint: 'Closed; approved scope unchanged' },
];

/**
 * Requests by their CURRENT status, from the same request list the Requests page shows. Each
 * stage opens that list filtered to the stage. It is a snapshot of where requests are now, not
 * a funnel: a request can be clarified more than once, and rejection can happen at any point.
 */
function ChangePipeline({ base, api }: { base: string; api: string }) {
  const state = useApi<{ total: number; requests: Array<{ status: string }> }>(`${api}/requests`);
  const counts: Record<string, number> = {};
  for (const r of state.data?.requests ?? []) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const total = state.data?.total ?? 0;
  return (
    <section className="pipeline-card rise" style={{ '--i': 1 } as CSSProperties} aria-labelledby="pipeline-title">
      <div className="pipeline-head">
        <div>
          <h2 id="pipeline-title">Change pipeline</h2>
          <p>Every request by its current status{state.data ? <> · <span className="num">{total}</span> in total</> : null}. Select a stage to see its requests.</p>
        </div>
      </div>
      {state.error ? (
        <p className="muted">The pipeline could not be loaded. The request list is still available under Requests.</p>
      ) : (
        <div className="pipeline">
          {PIPELINE.map((s) => {
            const n = counts[s.status] ?? 0;
            return (
              <Link key={s.status} to={`${base}/requests?status=${s.status}`} className={`stage-node ${s.cls} ${n ? '' : 'is-empty'}`} aria-label={`${s.label}: ${state.data ? n : 'loading'} request${n === 1 ? '' : 's'}. Open the filtered request list.`}>
                {(s.status === 'awaiting_client_approval' || s.status === 'approved') && <span className="pipe-link" aria-hidden="true" />}
                <span className="count">{state.data ? n : '–'}</span>
                <span className="label">{s.label}</span>
                <span className="hint">{s.hint}</span>
              </Link>
            );
          })}
          <p className="pipeline-off">Rejection can happen at any stage. It closes the request and leaves approved scope unchanged.</p>
        </div>
      )}
      <ul className="pipeline-legend" aria-hidden="true">
        <li><i />Approval path</li>
        <li><i className="dash" />Side outcomes: clarification returns to Pending; rejection closes the request</li>
      </ul>
    </section>
  );
}

function WorkRing({ w, todo }: { w: { total: number; done: number; inProgress: number; blocked: number; percent: number | null }; todo: number }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const segs = [
    [w.done, 'var(--teal)'],
    [w.inProgress, '#7fb8b4'],
    [w.blocked, 'var(--danger)'],
    [todo, 'var(--neutral-edge)'],
  ] as const;
  let offset = 0;
  return (
    <div className="work-ring-center">
      <svg viewBox="0 0 108 108" role="img" aria-label={`${w.done} done, ${w.inProgress} in progress, ${w.blocked} blocked, ${todo} not started, of ${w.total} tasks`}>
        <circle cx="54" cy="54" r={r} stroke="var(--subtle)" />
        {segs.map(([n, color], i) => {
          const len = (n / Math.max(w.total, 1)) * c;
          const el = n ? <circle key={i} className="seg" cx="54" cy="54" r={r} stroke={color} strokeDasharray={`${Math.max(len - 2, 0)} ${c}`} strokeDashoffset={-offset} /> : null;
          offset += len;
          return el;
        })}
      </svg>
      <span className="work-ring-label" aria-hidden="true">
        <span>{w.percent}%</span>
        <small>done</small>
      </span>
    </div>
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
