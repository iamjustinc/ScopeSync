import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { post, put } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, Field, FormError, fmtDate, Gate, PageHeader, Pill, useDocumentTitle, useToast, Icon } from '../ui';

interface DraftReq { title: string; description: string; ownerId: number | null }
interface DraftDel { name: string; ownerId: number | null; dueDate: string }
interface Draft { requirements: DraftReq[]; deliverables: DraftDel[]; approvedByName?: string; approvedOn?: string }

export function ScopePage() {
  const ctx = useProject();
  useDocumentTitle('Approved Scope');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Approved Scope']]);
  const state = useApi<any>(`${ctx.api}/scope`);
  return (
    <Gate state={state}>
      {(d) =>
        d.baselineRecorded ? (
          <RecordedScope d={d} />
        ) : ctx.permissions.recordBaseline ? (
          <BaselineEditor draft={d.draft} onRecorded={async () => { await Promise.all([state.reload(), ctx.refresh()]); }} />
        ) : (
          <>
            <PageHeader title="Approved Scope" />
            <Empty>The project manager has not recorded the approved baseline yet.</Empty>
          </>
        )
      }
    </Gate>
  );
}

function RecordedScope({ d }: { d: any }) {
  const ctx = useProject();
  const b = ctx.base;
  return (
    <>
      <PageHeader
        title="Approved Scope"
        subtitle={`The requirements and deliverables the client has approved for ${ctx.project.name}.`}
        actions={ctx.permissions.submitRequest && <Link className="btn btn-primary" to={`${b}/requests/new`}>Request a Change</Link>}
      />
      <div className="banner banner-info">
        <strong>Initial approved scope: Baseline v1.0.</strong> Approved by {d.baseline.approvedByName} on {fmtDate(d.baseline.approvedOn)} (recorded by {d.baseline.recordedBy}).
        Later changes are made only through approved change requests.
      </div>
      <Card title={`Requirements (${d.requirements.length})`} note="Current approved versions">
        <table className="table">
          <thead>
            <tr><th>ID</th><th>Title</th><th>Description</th><th>Owner</th><th>Version</th></tr>
          </thead>
          <tbody>
            {d.requirements.map((r: any) => (
              <tr key={r.key} className={r.status === 'retired' ? 'retired' : ''}>
                <td><Link className="key-link" to={`${b}/requirements/${r.key}`}>{r.key}</Link></td>
                <td>{r.title}{r.status === 'retired' && <> <Pill status="retired" /></>}</td>
                <td className="desc">{r.description}</td>
                <td>{r.ownerName}</td>
                <td className="nowrap">{r.version} · {fmtDate(r.versionDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={`Deliverables (${d.deliverables.length})`}>
        <table className="table">
          <thead>
            <tr><th>ID</th><th>Deliverable</th><th>Owner</th><th>Due date</th><th>Source</th></tr>
          </thead>
          <tbody>
            {d.deliverables.map((x: any) => (
              <tr key={x.key}>
                <td>{x.key}</td>
                <td>{x.name}</td>
                <td>{x.ownerName}</td>
                <td>{fmtDate(x.dueDate)}</td>
                <td>{x.source === 'baseline' ? 'Baseline' : 'Approved change'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <div className="grid-2">
        <Card title="Approved changes since the baseline">
          {d.approvedChanges.length ? (
            <ul className="list">
              {d.approvedChanges.map((c: any) => (
                <li key={c.key}>
                  <Link to={`${b}/requests/${c.requestKey}`}>{c.requestKey}</Link> {c.requestTitle}
                  <div className="small muted">{c.key} · approved {fmtDate(c.effectiveAt)}{c.requirementKeys ? ` · ${c.requirementKeys}` : ''}</div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No approved changes since the baseline.</Empty>
          )}
        </Card>
        <Card title="Pending proposals (not in approved scope)" className="card-amber">
          {d.pendingProposals.length ? (
            <ul className="list">
              {d.pendingProposals.map((r: any) => (
                <li key={r.key} className="spread">
                  <span><Link to={`${b}/requests/${r.key}`}>{r.key}</Link> {r.title}</span>
                  <Pill status={r.status} />
                </li>
              ))}
            </ul>
          ) : (
            <Empty>No pending proposals.</Empty>
          )}
        </Card>
      </div>
    </>
  );
}

function BaselineEditor({ draft: initial, onRecorded }: { draft: Draft | null; onRecorded: () => void }) {
  const ctx = useProject();
  const toast = useToast();
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  const [draft, setDraft] = useState<Draft>(() => ({
    requirements: initial?.requirements?.length ? initial.requirements : [{ title: '', description: '', ownerId: null }],
    deliverables: initial?.deliverables ?? [],
    approvedByName: initial?.approvedByName ?? '',
    approvedOn: initial?.approvedOn ?? '',
  }));
  const [completeness, setCompleteness] = useState<Record<string, string> | null>(null);
  const [dirty, setDirty] = useState(false);
  const save = useMutation();
  const record = useMutation();
  const staff = (lookups.data?.members ?? []).filter((m: any) => m.role !== 'client');

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const update = (fn: (d: Draft) => Draft) => {
    setDraft(fn);
    setDirty(true);
  };
  const setReq = (i: number, k: keyof DraftReq, v: any) => update((d) => ({ ...d, requirements: d.requirements.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  const setDel = (i: number, k: keyof DraftDel, v: any) => update((d) => ({ ...d, deliverables: d.deliverables.map((r, j) => (j === i ? { ...r, [k]: v } : r)) }));
  const fe = (k: string) => record.fieldError(k) ?? completeness?.[k];

  async function saveDraft() {
    let res: any;
    if (await save.run(async () => (res = await put(`${ctx.api}/scope/draft`, draft)))) {
      setDirty(false);
      setCompleteness(res.completeness);
      toast('Draft saved. It is not approved scope until recorded.');
    }
  }
  async function recordBaseline() {
    if (!window.confirm('Record this as the approved baseline v1.0? After recording, approved scope can only change through approved change requests.')) return;
    if (await record.run(() => post(`${ctx.api}/scope/record`, draft))) {
      setDirty(false);
      toast('Approved baseline v1.0 recorded.');
      onRecorded();
    }
  }
  const issues = Object.keys(completeness ?? {}).length;

  return (
    <>
      <PageHeader
        title="Record Approved Scope"
        subtitle="Enter the requirements and deliverables the client has already agreed. Recording freezes them as baseline v1.0."
        actions={
          <>
            <button className="btn" onClick={saveDraft} disabled={save.pending}>{save.pending ? 'Saving…' : 'Save Draft'}</button>
            <button className="btn btn-primary" onClick={recordBaseline} disabled={record.pending}>{record.pending ? 'Recording…' : 'Record Approved Scope'}</button>
          </>
        }
      />
      <div className="banner banner-warn">Draft — not yet approved scope. {dirty && <strong>Unsaved changes.</strong>}</div>
      <FormError error={record.error ?? save.error} />
      {completeness && (issues ? (
        <div className="banner banner-warn" role="status">Completeness check: {issues} item{issues === 1 ? '' : 's'} to fix before recording (highlighted below).</div>
      ) : (
        <div className="banner banner-ok" role="status">Completeness check passed.</div>
      ))}
      <Card title={`Requirements (${draft.requirements.length})`} actions={<button className="btn btn-small" onClick={() => update((d) => ({ ...d, requirements: [...d.requirements, { title: '', description: '', ownerId: null }] }))}>Add Requirement</button>}>
        {fe('requirements') && <p className="field-error">{fe('requirements')}</p>}
        <table className="table table-form">
          <thead><tr><th>ID</th><th>Title *</th><th>Description *</th><th>Owner *</th><th /></tr></thead>
          <tbody>
            {draft.requirements.map((r, i) => (
              <tr key={i}>
                <td className="nowrap">REQ-{String(i + 1).padStart(3, '0')}</td>
                <td>
                  <input aria-label={`Requirement ${i + 1} title`} aria-invalid={!!fe(`requirements.${i}.title`)} value={r.title} onChange={(e) => setReq(i, 'title', e.target.value)} />
                  {fe(`requirements.${i}.title`) && <p className="field-error">{fe(`requirements.${i}.title`)}</p>}
                </td>
                <td>
                  <textarea rows={2} aria-label={`Requirement ${i + 1} description`} aria-invalid={!!fe(`requirements.${i}.description`)} value={r.description} onChange={(e) => setReq(i, 'description', e.target.value)} />
                  {fe(`requirements.${i}.description`) && <p className="field-error">{fe(`requirements.${i}.description`)}</p>}
                </td>
                <td>
                  <select aria-label={`Requirement ${i + 1} owner`} aria-invalid={!!fe(`requirements.${i}.ownerId`)} value={r.ownerId ?? ''} onChange={(e) => setReq(i, 'ownerId', e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Select owner</option>
                    {staff.map((m: any) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                  </select>
                  {fe(`requirements.${i}.ownerId`) && <p className="field-error">{fe(`requirements.${i}.ownerId`)}</p>}
                </td>
                <td><button className="btn btn-small btn-icon" aria-label={`Remove requirement ${i + 1}`} onClick={() => update((d) => ({ ...d, requirements: d.requirements.filter((_, j) => j !== i) }))}><Icon name="x" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card title={`Deliverables (${draft.deliverables.length})`} actions={<button className="btn btn-small" onClick={() => update((d) => ({ ...d, deliverables: [...d.deliverables, { name: '', ownerId: null, dueDate: '' }] }))}>Add Deliverable</button>}>
        <table className="table table-form">
          <thead><tr><th>ID</th><th>Deliverable name *</th><th>Owner *</th><th>Due date *</th><th /></tr></thead>
          <tbody>
            {draft.deliverables.map((x, i) => (
              <tr key={i}>
                <td>D-{String(i + 1).padStart(2, '0')}</td>
                <td>
                  <input aria-label={`Deliverable ${i + 1} name`} value={x.name} onChange={(e) => setDel(i, 'name', e.target.value)} />
                  {fe(`deliverables.${i}.name`) && <p className="field-error">{fe(`deliverables.${i}.name`)}</p>}
                </td>
                <td>
                  <select aria-label={`Deliverable ${i + 1} owner`} value={x.ownerId ?? ''} onChange={(e) => setDel(i, 'ownerId', e.target.value ? Number(e.target.value) : null)}>
                    <option value="">Select owner</option>
                    {staff.map((m: any) => <option key={m.userId} value={m.userId}>{m.name}</option>)}
                  </select>
                  {fe(`deliverables.${i}.ownerId`) && <p className="field-error">{fe(`deliverables.${i}.ownerId`)}</p>}
                </td>
                <td>
                  <input type="date" aria-label={`Deliverable ${i + 1} due date`} value={x.dueDate ?? ''} onChange={(e) => setDel(i, 'dueDate', e.target.value)} />
                  {fe(`deliverables.${i}.dueDate`) && <p className="field-error">{fe(`deliverables.${i}.dueDate`)}</p>}
                </td>
                <td><button className="btn btn-small btn-icon" aria-label={`Remove deliverable ${i + 1}`} onClick={() => update((d) => ({ ...d, deliverables: d.deliverables.filter((_, j) => j !== i) }))}><Icon name="x" /></button></td>
              </tr>
            ))}
            {!draft.deliverables.length && <tr><td colSpan={5} className="muted">No deliverables yet.</td></tr>}
          </tbody>
        </table>
      </Card>
      <Card title="Baseline approval">
        <p className="hint">Record who at the client approved this scope and when. This records an already agreed scope; it is not a separate e-signature.</p>
        <div className="row">
          <Field label="Approved by" required error={fe('approvedByName')}>
            {(p) => <input {...p} value={draft.approvedByName ?? ''} placeholder="Name, title, organization" onChange={(e) => update((d) => ({ ...d, approvedByName: e.target.value }))} />}
          </Field>
          <Field label="Approval date" required error={fe('approvedOn')}>
            {(p) => <input {...p} type="date" value={draft.approvedOn ?? ''} onChange={(e) => update((d) => ({ ...d, approvedOn: e.target.value }))} />}
          </Field>
        </div>
      </Card>
    </>
  );
}
