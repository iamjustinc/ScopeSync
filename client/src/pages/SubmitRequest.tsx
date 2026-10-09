import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, Field, FormError, fmtDateTime, Gate, PageHeader, useDocumentTitle, useToast } from '../ui';

const SAMPLE = {
  title: 'Add a renewal date field to accounts',
  requestedChange: "Add a field on the account page for the customer's contract renewal date, and show accounts renewing in the next 90 days on the account list.",
  reason: 'The renewals team tracks dates in a spreadsheet today and misses renewals.',
};

export function SubmitRequestPage() {
  const ctx = useProject();
  useDocumentTitle('Submit Client Request');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Submit Request']]);
  const navigate = useNavigate();
  const toast = useToast();
  const projects = useApi<{ projects: any[] }>('/projects');
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  const closed = useApi<any>(`${ctx.api}/requests`);
  const [followsRequestId, setFollows] = useState('');
  const m = useMutation();
  const [f, setF] = useState({ title: '', requestedChange: '', reason: '', onBehalfOf: '', isNewScope: false });
  const [reqIds, setReqIds] = useState<number[]>([]);
  const isManager = ctx.role === 'manager';

  if (!ctx.permissions.submitRequest)
    return <Empty>Your role on this project cannot submit change requests. Client stakeholders and the project manager can.</Empty>;

  const set = (k: 'title' | 'requestedChange' | 'reason' | 'onBehalfOf') => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    let res: any;
    const ok = await m.run(async () => {
      res = await post(`${ctx.api}/requests`, {
        title: f.title,
        requestedChange: f.requestedChange,
        reason: f.reason,
        onBehalfOf: f.onBehalfOf ? Number(f.onBehalfOf) : null,
        requirementIds: f.isNewScope ? [] : reqIds,
        isNewScope: f.isNewScope,
        followsRequestId: followsRequestId ? Number(followsRequestId) : null,
      });
    });
    if (ok) {
      toast(`${res.key} submitted ${fmtDateTime(res.submittedAt)}. Status: Pending.`);
      await ctx.refresh();
      navigate(`${ctx.base}/requests/${res.key}`);
    }
  }

  const clients = (lookups.data?.members ?? []).filter((x: any) => x.role === 'client');
  return (
    <>
      <PageHeader title="Submit Client Request" subtitle="Ask for a change to the approved scope. The project manager will assess the impact before any decision is made." />
      {isManager && <div className="banner banner-info">You are submitting this request for the client. It will be recorded under your name.</div>}
      <Card title="New request" actions={<button type="button" className="link-btn" onClick={() => setF((x) => ({ ...x, ...SAMPLE }))}>Fill with sample text</button>}>
        <form onSubmit={submit} noValidate>
          <FormError error={m.error} />
          <Field label="Project" required>
            {(p) => (
              <Gate state={projects}>
                {(d) => (
                  <select {...p} value={ctx.project.code} onChange={(e) => navigate(`/p/${e.target.value}/requests/new`)}>
                    {d.projects.filter((x) => x.myRole === 'manager' || x.myRole === 'client').map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}
                  </select>
                )}
              </Gate>
            )}
          </Field>
          {isManager && (
            <Field label="On behalf of (optional)" hint="The client stakeholder who asked for this change. You remain the recorded submitter." error={m.fieldError('onBehalfOf')}>
              {(p) => (
                <select {...p} value={f.onBehalfOf} onChange={set('onBehalfOf')}>
                  <option value="">Not on behalf of a specific client</option>
                  {clients.map((c: any) => <option key={c.userId} value={c.userId}>{c.name}, {c.organizationName}</option>)}
                </select>
              )}
            </Field>
          )}
          <Field label="Summary" hint="A short title. Leave blank to use the first sentence of the requested change." error={m.fieldError('title')}>
            {(p) => <input {...p} value={f.title} onChange={set('title')} maxLength={200} />}
          </Field>
          <Field label="Requested change" required hint="Describe what you want added, changed, or removed." error={m.fieldError('requestedChange')}>
            {(p) => <textarea {...p} rows={4} value={f.requestedChange} onChange={set('requestedChange')} placeholder="Example: Add a field on the account page for the customer's renewal date." />}
          </Field>
          <Field label="Reason for the change" required hint="What problem does this solve, and for whom?" error={m.fieldError('reason')}>
            {(p) => <textarea {...p} rows={3} value={f.reason} onChange={set('reason')} />}
          </Field>
          <Field label="Follow-up to a closed request (optional)" hint="Approved and rejected requests are closed. To correct or revisit one, submit a new request that references it." error={m.fieldError('followsRequestId')}>
            {(p) => (
              <select {...p} value={followsRequestId} onChange={(e) => setFollows(e.target.value)}>
                <option value="">Not a follow-up</option>
                {(closed.data?.requests ?? [])
                  .filter((r: any) => r.status === 'approved' || r.status === 'rejected')
                  .map((r: any) => <option key={r.id} value={r.id}>{r.key} {r.title} ({r.status})</option>)}
              </select>
            )}
          </Field>
          <fieldset className="field">
            <legend>Related approved requirements (optional)</legend>
            <label className="check">
              <input type="checkbox" checked={f.isNewScope} onChange={(e) => setF((x) => ({ ...x, isNewScope: e.target.checked }))} /> This is new scope — no existing requirement covers it
            </label>
            {!f.isNewScope && (
              <div className="check-grid">
                {(lookups.data?.requirements ?? []).filter((r: any) => r.status === 'active').map((r: any) => (
                  <label key={r.id} className="check">
                    <input type="checkbox" checked={reqIds.includes(r.id)} onChange={(e) => setReqIds((ids) => (e.target.checked ? [...ids, r.id] : ids.filter((x) => x !== r.id)))} />
                    {r.key} {r.title} <span className="muted">({r.version})</span>
                  </label>
                ))}
              </div>
            )}
            {m.fieldError('requirementIds') && <p className="field-error">{m.fieldError('requirementIds')}</p>}
          </fieldset>
          <div className="form-actions">
            <button className="btn btn-primary" disabled={m.pending}>{m.pending ? 'Submitting…' : 'Submit Request'}</button>
            <button type="button" className="btn" onClick={() => navigate(`${ctx.base}/requests`)}>Cancel</button>
          </div>
        </form>
      </Card>
    </>
  );
}
