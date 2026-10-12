import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { patch, post } from '../api';
import { useAuth } from '../auth';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, Field, FormError, fmtDate, fmtDateTime, Gate, Message, PageHeader, Pill, useDocumentTitle, useToast } from '../ui';
import { FlagIssueForm } from './RequirementDetail';

export function IssuesWorkPage() {
  const ctx = useProject();
  useDocumentTitle('Issues & Work');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Issues & Work']]);
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'work' && ctx.permissions.viewTasks ? 'work' : 'issues';
  const setTab = (t: string) => setSp(t === 'work' ? { tab: 'work' } : {}, { replace: true });
  return (
    <>
      <PageHeader title="Issues & Work Progress" subtitle="Resolve questions about requirements and keep assigned work up to date." />
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'issues'} className={tab === 'issues' ? 'active' : ''} onClick={() => setTab('issues')}>
          Requirement Issues ({ctx.counts.openIssues} open)
        </button>
        {ctx.permissions.viewTasks && (
          <button role="tab" aria-selected={tab === 'work'} className={tab === 'work' ? 'active' : ''} onClick={() => setTab('work')}>
            Assigned Work
          </button>
        )}
      </div>
      {tab === 'issues' ? <IssuesTab /> : <WorkTab />}
    </>
  );
}

/* ---------------- UC8 ---------------- */

function IssuesTab() {
  const ctx = useProject();
  const [sp, setSp] = useSearchParams();
  const list = useApi<{ issues: any[] }>(`${ctx.api}/issues`);
  const [flagging, setFlagging] = useState(false);
  const selected = sp.get('issue') ?? list.data?.issues[0]?.key ?? null;
  return (
    <>
      {flagging && <FlagIssueForm onDone={() => setFlagging(false)} />}
      <div className="grid-2 grid-issues">
        <Card
          title={`Requirement issues (${list.data?.issues.length ?? 0})`}
          actions={ctx.permissions.flagIssue && <button className="btn btn-small" onClick={() => setFlagging((f) => !f)}>Flag Issue</button>}
        >
          <Gate state={list}>
            {(d) =>
              d.issues.length ? (
                <table className="table table-select">
                  <thead><tr><th>Issue</th><th>Requirement</th><th>Description</th><th>Status</th></tr></thead>
                  <tbody>
                    {d.issues.map((i) => (
                      <tr key={i.key} className={i.key === selected ? 'selected' : ''} onClick={() => setSp({ issue: i.key }, { replace: true })}>
                        <td><button className="link-btn" onClick={() => setSp({ issue: i.key }, { replace: true })}>{i.key}</button></td>
                        <td>{i.requirementKey}</td>
                        <td className="small">{i.description}</td>
                        <td><Pill status={i.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <Empty>No requirement issues have been flagged.</Empty>
              )
            }
          </Gate>
        </Card>
        {selected ? <IssueDetail key={selected} issueKey={selected} onChange={async () => { await Promise.all([list.reload(), ctx.refresh()]); }} /> : <Card title="Issue details"><Empty>Select an issue.</Empty></Card>}
      </div>
    </>
  );
}

function IssueDetail({ issueKey, onChange }: { issueKey: string; onChange: () => Promise<void> }) {
  const ctx = useProject();
  const toast = useToast();
  const state = useApi<any>(`${ctx.api}/issues/${issueKey}`);
  const post1 = useMutation();
  const save = useMutation();
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [resolution, setResolution] = useState<string | null>(null);
  return (
    <Gate state={state}>
      {(d) => {
        const st = status ?? d.status;
        const res = resolution ?? d.resolution ?? '';
        async function postMsg(e: FormEvent) {
          e.preventDefault();
          if (await post1.run(() => post(`${ctx.api}/issues/${issueKey}/messages`, { body }))) {
            setBody('');
            toast('Message posted.');
            await Promise.all([state.reload(), onChange()]);
          }
        }
        async function saveIssue(e: FormEvent) {
          e.preventDefault();
          if (await save.run(() => patch(`${ctx.api}/issues/${issueKey}`, { status: st, resolution: res }))) {
            toast(`${issueKey} saved.`);
            setStatus(null);
            setResolution(null);
            await Promise.all([state.reload(), onChange()]);
          }
        }
        return (
          <Card title={`${d.key} details`} actions={<Pill status={d.status} />}>
            <dl className="kv">
              <dt>Related requirement</dt><dd><Link to={`${ctx.base}/requirements/${d.requirementKey}`}>{d.requirementKey}</Link> {d.requirementTitle}</dd>
              <dt>Issue</dt><dd>{d.description}</dd>
              <dt>Flagged by</dt><dd>{d.flaggedBy} on {fmtDate(d.flaggedAt)}</dd>
              {d.status === 'resolved' && (<><dt>Resolution</dt><dd>{d.resolution}<div className="small muted">{d.resolvedBy}, {fmtDate(d.resolvedAt)}</div></dd></>)}
            </dl>
            <h3>Clarification discussion</h3>
            {d.messages.length ? d.messages.map((m: any) => <Message key={m.id} m={m} />) : <p className="muted">No discussion yet.</p>}
            {d.viewer.canPost && d.status !== 'resolved' && (
              <form onSubmit={postMsg} noValidate className="inline-form">
                <FormError error={post1.error} />
                <Field label="Add to the discussion" error={post1.fieldError('body')}>
                  {(p) => <textarea {...p} rows={2} value={body} placeholder="Ask a question or record what was agreed" onChange={(e) => setBody(e.target.value)} />}
                </Field>
                <button className="btn btn-small" disabled={post1.pending}>{post1.pending ? 'Posting…' : 'Post Message'}</button>
              </form>
            )}
            {d.viewer.canUpdateStatus && (
              <form onSubmit={saveIssue} noValidate className="inline-form">
                <FormError error={save.error} />
                <div className="row">
                  <Field label="Status">
                    {(p) => (
                      <select {...p} value={st} onChange={(e) => setStatus(e.target.value)}>
                        <option value="open">Open</option>
                        <option value="in_discussion">In Discussion</option>
                        <option value="resolved">Resolved</option>
                      </select>
                    )}
                  </Field>
                  <Field label="Resolution" required={st === 'resolved'} error={save.fieldError('resolution')} hint="What was decided and who confirmed it.">
                    {(p) => <textarea {...p} rows={2} value={res} disabled={st !== 'resolved'} onChange={(e) => setResolution(e.target.value)} />}
                  </Field>
                </div>
                <p className="small muted">Resolving an issue does not edit approved requirements. If the requirement must change, submit a change request.</p>
                <button className="btn btn-primary btn-small" disabled={save.pending}>{save.pending ? 'Saving…' : 'Save Issue'}</button>
              </form>
            )}
          </Card>
        );
      }}
    </Gate>
  );
}

/* ---------------- UC9 ---------------- */

function WorkTab() {
  const ctx = useProject();
  const { user } = useAuth();
  const [mine, setMine] = useState(ctx.role === 'specialist');
  const [status, setStatus] = useState('');
  const [assignee, setAssignee] = useState('');
  const qs = new URLSearchParams({ ...(mine ? { mine: 'true' } : { assigneeId: assignee }), status }).toString();
  const list = useApi<{ tasks: any[] }>(`${ctx.api}/tasks?${qs}`);
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  const [editing, setEditing] = useState<string | null>(null);
  const staff = (lookups.data?.members ?? []).filter((m: any) => m.role !== 'client');
  const reload = async () => {
    setEditing(null);
    await list.reload();
  };
  return (
    <Card
      title="Assigned work"
      actions={
        <div className="filters">
          <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> My tasks</label>
          {!mine && (
            <select aria-label="Filter by assignee" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">All assignees</option>
              {staff.map((m: any) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
            </select>
          )}
          <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="not_started">Not Started</option>
            <option value="in_progress">In Progress</option>
            <option value="blocked">Blocked</option>
            <option value="done">Done</option>
          </select>
          {ctx.permissions.manageTasks && <button className="btn btn-small btn-primary" onClick={() => setEditing(editing === 'new' ? null : 'new')}>New Task</button>}
        </div>
      }
    >
      {editing === 'new' && <TaskForm lookups={lookups.data} onDone={reload} />}
      <Gate state={list}>
        {(d) =>
          d.tasks.length ? (
            <table className="table table-wide">
              <thead><tr><th>Task</th><th>Requirement</th><th>Assignee</th><th>Due</th><th>Status</th><th>Blocker / progress</th><th>Last update</th><th /></tr></thead>
              <tbody>
                {d.tasks.map((t) => {
                  const canEdit = ctx.permissions.manageTasks || (ctx.permissions.updateTaskProgress && t.assigneeId === user!.id);
                  return [
                    <tr key={t.key}>
                      <td>
                        <strong>{t.key}</strong> {t.title}
                        {t.deliverableKey && <div className="small muted">{t.deliverableKey}</div>}
                        {t.affectedBy.map((a: any) => (
                          <div key={a.requestKey} className="small">
                            {a.state === 'applied' ? (
                              <>Affected by approved change <Link to={`${ctx.base}/requests/${a.requestKey}`}>{a.scopeChangeKey} ({a.requestKey})</Link>, applied {fmtDate(a.effectiveAt)}</>
                            ) : (
                              <span className="muted">Would be affected by <Link to={`${ctx.base}/requests/${a.requestKey}`}>{a.requestKey}</Link> (proposed, not approved)</span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td>
                        {t.requirementKey ? (
                          <>
                            <Link to={`${ctx.base}/requirements/${t.requirementKey}`}>{t.requirementKey}</Link> <span className="muted nowrap">{t.requirementStatus === 'retired' ? 'retired' : t.requirementVersion}</span>
                            {t.requirementChangedSinceUpdate && <div className="warn-text">Requirement changed since last update</div>}
                          </>
                        ) : '—'}
                      </td>
                      <td>{t.assigneeName ?? 'Unassigned'}</td>
                      <td className="nowrap">{fmtDate(t.dueDate)}</td>
                      <td><Pill status={t.status} /></td>
                      <td className="small">{t.status === 'blocked' ? <span className="blocker">{t.blocker}</span> : t.progressNote ?? <span className="muted">—</span>}</td>
                      <td className="small nowrap">{fmtDate(t.updatedAt)}<div className="muted">{t.updatedBy}</div></td>
                      <td>{canEdit && <button className="btn btn-small" onClick={() => setEditing(editing === t.key ? null : t.key)}>{editing === t.key ? 'Close' : 'Update'}</button>}</td>
                    </tr>,
                    editing === t.key && (
                      <tr key={`${t.key}-edit`} className="edit-row">
                        <td colSpan={8}><TaskForm task={t} lookups={lookups.data} onDone={reload} /></td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
          ) : (
            <Empty>{mine ? 'No tasks are assigned to you.' : 'No work recorded.'}</Empty>
          )
        }
      </Gate>
    </Card>
  );
}

function TaskForm({ task, lookups, onDone }: { task?: any; lookups: any; onDone: () => void }) {
  const ctx = useProject();
  const toast = useToast();
  const m = useMutation();
  const manager = ctx.permissions.manageTasks;
  const [f, setF] = useState({
    title: task?.title ?? '',
    requirementId: task?.requirementId ? String(task.requirementId) : '',
    deliverableId: task?.deliverableId ? String(task.deliverableId) : '',
    assigneeId: task?.assigneeId ? String(task.assigneeId) : '',
    dueDate: task?.dueDate ?? '',
    status: task?.status ?? 'not_started',
    blocker: task?.blocker ?? '',
    progressNote: task?.progressNote ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const num = (v: string) => (v ? Number(v) : null);
  const staff = (lookups?.members ?? []).filter((x: any) => x.role !== 'client');
  async function save(e: FormEvent) {
    e.preventDefault();
    const assignment = { title: f.title, requirementId: num(f.requirementId), deliverableId: num(f.deliverableId), assigneeId: num(f.assigneeId), dueDate: f.dueDate || null };
    const progress = { status: f.status, blocker: f.status === 'blocked' ? f.blocker : null, progressNote: f.progressNote || null };
    const ok = await m.run(() =>
      task
        ? patch(`${ctx.api}/tasks/${task.key}`, { rowVersion: task.rowVersion, ...(manager ? assignment : {}), ...progress })
        : post(`${ctx.api}/tasks`, assignment),
    );
    if (ok) {
      toast(task ? `${task.key} updated.` : 'Task created.');
      onDone();
    }
  }
  return (
    <form className="inline-form" onSubmit={save} noValidate>
      <FormError error={m.error} />
      {m.error?.code === 'stale_edit' && <button type="button" className="btn btn-small" onClick={onDone}>Reload tasks</button>}
      {manager && (
        <div className="row">
          <Field label="Title" required error={m.fieldError('title')}>{(p) => <input {...p} value={f.title} onChange={set('title')} />}</Field>
          <Field label="Assignee" error={m.fieldError('assigneeId')}>
            {(p) => (
              <select {...p} value={f.assigneeId} onChange={set('assigneeId')}>
                <option value="">Unassigned</option>
                {staff.map((x: any) => <option key={x.userId} value={x.userId}>{x.name}</option>)}
              </select>
            )}
          </Field>
          <Field label="Requirement" error={m.fieldError('requirementId')}>
            {(p) => (
              <select {...p} value={f.requirementId} onChange={set('requirementId')}>
                <option value="">None</option>
                {(lookups?.requirements ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.key} {r.title}</option>)}
              </select>
            )}
          </Field>
          <Field label="Deliverable" error={m.fieldError('deliverableId')}>
            {(p) => (
              <select {...p} value={f.deliverableId} onChange={set('deliverableId')}>
                <option value="">None</option>
                {(lookups?.deliverables ?? []).map((r: any) => <option key={r.id} value={r.id}>{r.key} {r.name}</option>)}
              </select>
            )}
          </Field>
          <Field label="Due date" error={m.fieldError('dueDate')}>{(p) => <input {...p} type="date" value={f.dueDate} onChange={set('dueDate')} />}</Field>
        </div>
      )}
      {task && (
        <div className="row">
          <Field label="Progress status">
            {(p) => (
              <select {...p} value={f.status} onChange={set('status')}>
                <option value="not_started">Not Started</option>
                <option value="in_progress">In Progress</option>
                <option value="blocked">Blocked</option>
                <option value="done">Done</option>
              </select>
            )}
          </Field>
          {f.status === 'blocked' && <Field label="Blocker" required error={m.fieldError('blocker')}>{(p) => <input {...p} value={f.blocker} onChange={set('blocker')} placeholder="What is blocking this task?" />}</Field>}
          <Field label="Progress note">{(p) => <input {...p} value={f.progressNote} onChange={set('progressNote')} />}</Field>
        </div>
      )}
      {task && <p className="small muted">Last updated {fmtDateTime(task.updatedAt)} by {task.updatedBy ?? '—'}.</p>}
      <button className="btn btn-primary btn-small" disabled={m.pending}>{m.pending ? 'Saving…' : task ? 'Save Update' : 'Create Task'}</button>
    </form>
  );
}
