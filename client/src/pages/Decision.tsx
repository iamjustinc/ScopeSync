import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, ErrorBanner, Field, Loading, FormError, fmtDate, Gate, PageHeader, Pill, useDocumentTitle, useToast } from '../ui';

export function DecisionPage() {
  const ctx = useProject();
  const { key = '' } = useParams();
  useDocumentTitle(`${key} decision`);
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Requests', `${ctx.base}/requests`], [key, `${ctx.base}/requests/${key}`], ['Decision']]);
  const state = useApi<any>(`${ctx.api}/requests/${key}`);
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  if (!ctx.permissions.recordDecision) return <Empty>Only the project manager can record a decision.</Empty>;
  // Wait for the member list so the requester can be preselected as an approver.
  return (
    <Gate state={state}>
      {(d) => (lookups.data ? <DecisionForm d={d} clients={lookups.data.members.filter((m: any) => m.role === 'client')} /> : lookups.error ? <ErrorBanner error={lookups.error} /> : <Loading />)}
    </Gate>
  );
}

function DecisionForm({ d, clients }: { d: any; clients: any[] }) {
  const ctx = useProject();
  const navigate = useNavigate();
  const toast = useToast();
  const m = useMutation();
  const a = d.assessment;
  const [outcome, setOutcome] = useState<'accept' | 'reject' | 'clarify' | ''>('');
  const [reason, setReason] = useState('');
  const [needsApproval, setNeedsApproval] = useState(true);
  const [approvers, setApprovers] = useState<number[]>(() => (d.onBehalfOf ? [d.onBehalfOf.id] : clients.some((c) => c.userId === d.submittedBy.id) ? [d.submittedBy.id] : []));
  const changeItems = (a?.items ?? []).filter((i: any) => i.kind !== 'reference_requirement');
  const stale = (a?.items ?? []).some((i: any) => i.stale);
  const canDecide = d.viewer.canDecide;

  const approverNames = clients.filter((c) => approvers.includes(c.userId)).map((c) => c.name);
  const preview =
    outcome === 'accept'
      ? needsApproval && approvers.length
        ? { status: 'awaiting_client_approval', text: `The scope change is not final. Approved scope stays as it is until ${approverNames.join(' and ')} approve${approverNames.length === 1 ? 's' : ''}.` }
        : { status: 'approved', text: 'No client approval is required, so the proposed changes are applied to approved scope immediately when you save.' }
      : outcome === 'reject'
        ? { status: 'rejected', text: 'The request is closed. Approved scope stays as it is.' }
        : outcome === 'clarify'
          ? { status: 'clarification_requested', text: 'Your reason is sent to the client as the clarification question. Approved scope stays as it is.' }
          : null;

  async function save(e: FormEvent) {
    e.preventDefault();
    let res: any;
    const ok = await m.run(async () => {
      res = await post(`${ctx.api}/requests/${d.key}/decision`, {
        outcome,
        reason,
        approverIds: outcome === 'accept' && needsApproval ? approvers : [],
        assessmentRevision: a?.revision ?? null,
      });
    });
    if (ok) {
      toast(res.applied ? `${d.key} accepted and applied to approved scope.` : `Decision recorded. ${d.key} is now ${res.status.replace(/_/g, ' ')}.`);
      await ctx.refresh();
      navigate(`${ctx.base}/requests/${d.key}`);
    }
  }

  return (
    <>
      <PageHeader title="Record Change Decision" subtitle={`${d.key} · ${d.title}`} status={<Pill status={d.status} />} actions={<Link className="btn" to={`${ctx.base}/requests/${d.key}`}>Back to Request</Link>} />
      {!canDecide && <div className="banner banner-warn">A decision can only be recorded while the request is Pending or Clarification Requested. Current status: {d.status.replace(/_/g, ' ')}.</div>}
      <div className="grid-2">
        <div className="stack">
          <Card title="Request summary">
            <dl className="kv">
              <dt>Request</dt><dd>{d.key} {d.title}</dd>
              <dt>Submitted by</dt><dd>{d.submittedBy.name} on {fmtDate(d.submittedAt)}</dd>
              <dt>Reason</dt><dd>{d.reason}</dd>
              <dt>Affects</dt><dd>{(a?.items ?? []).filter((i: any) => i.requirementKey).map((i: any) => `${i.requirementKey} (approved ${i.currentVersion})`).join(', ') || d.linkedRequirements.map((l: any) => `${l.key} (approved ${l.currentVersion})`).join(', ') || '—'}</dd>
            </dl>
          </Card>
          <Card title="Assessment summary" note={a ? `Saved ${fmtDate(a.assessedAt)} · revision ${a.revision}` : undefined}>
            {a ? (
              <dl className="kv">
                <dt>Scope impact</dt><dd>{a.scopeImpact}</dd>
                <dt>Timeline impact</dt><dd>{a.timelineImpact}</dd>
                <dt>Effort</dt><dd>{a.effortHours === null ? 'Unknown' : `${a.effortHours} hours`}</dd>
                <dt>Proposed changes</dt><dd>{changeItems.length ? changeItems.map((i: any) => <div key={i.id}>{i.changeSummary}</div>) : 'None'}</dd>
                {d.specialistInputs?.length > 0 && (<><dt>Specialist input</dt><dd className="internal">{d.specialistInputs[d.specialistInputs.length - 1].body}</dd></>)}
              </dl>
            ) : (
              <Empty>Not yet assessed. You can request clarification now; accepting or rejecting requires a saved assessment.</Empty>
            )}
            {stale && <p className="banner banner-warn">The assessment refers to a requirement version that is no longer current. Reassess before accepting.</p>}
          </Card>
        </div>
        <Card title="Decision">
          <form onSubmit={save} noValidate>
            <FormError error={m.error} />
            <fieldset className="field radio-cards" aria-describedby="decision-err">
              <legend>Decision <span className="req">*</span></legend>
              {(
                [
                  ['accept', 'Accept Proposed Change', 'Add the change to approved scope, after any required client approval.', !a || !changeItems.length],
                  ['reject', 'Reject', 'Keep the approved scope as it is.', !a],
                  ['clarify', 'Request Clarification', 'Ask the client for more information before deciding.', false],
                ] as const
              ).map(([v, label, help, disabled]) => (
                <label key={v} className={`radio-card ${outcome === v ? 'selected' : ''} ${disabled ? 'disabled' : ''}`}>
                  <input type="radio" name="outcome" value={v} checked={outcome === v} disabled={disabled || !canDecide} onChange={() => setOutcome(v)} />
                  <span>
                    <strong>{label}</strong>
                    <small>{help}{disabled && v === 'accept' && a && !changeItems.length ? ' (the assessment proposes no scope change)' : disabled ? ' (requires a saved assessment)' : ''}</small>
                  </span>
                </label>
              ))}
              {m.fieldError('outcome') && <p className="field-error" id="decision-err">{m.fieldError('outcome')}</p>}
            </fieldset>
            <Field label={outcome === 'clarify' ? 'Question for the client' : 'Reason for the decision'} required error={m.fieldError('reason')}>
              {(p) => <textarea {...p} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
            {outcome === 'accept' && (
              <fieldset className="field">
                <label className="check">
                  <input type="checkbox" checked={needsApproval} onChange={(e) => setNeedsApproval(e.target.checked)} /> <strong>Client approval is required</strong>
                </label>
                {needsApproval && (
                  <>
                    <p className="hint">Choose every client stakeholder who must approve. All of them must approve before scope changes.</p>
                    {clients.map((c) => (
                      <label key={c.userId} className="check">
                        <input type="checkbox" checked={approvers.includes(c.userId)} onChange={(e) => setApprovers((xs) => (e.target.checked ? [...xs, c.userId] : xs.filter((x) => x !== c.userId)))} />
                        {c.name} <span className="muted">({c.title ?? 'Client'}, {c.organizationName})</span>
                      </label>
                    ))}
                    {m.fieldError('approverIds') && <p className="field-error">{m.fieldError('approverIds')}</p>}
                    {needsApproval && !approvers.length && <p className="small field-error">Select at least one approver, or untick “Client approval is required”.</p>}
                  </>
                )}
              </fieldset>
            )}
            {preview && (
              <div className="banner banner-warn" role="status">
                <strong>Resulting request status:</strong> <Pill status={preview.status} />
                <div>{preview.text}</div>
              </div>
            )}
            <div className="form-actions">
              <button className="btn btn-primary" disabled={m.pending || !outcome || !canDecide || (outcome === 'accept' && needsApproval && !approvers.length)}>
                {m.pending ? 'Saving…' : 'Save Decision'}
              </button>
              <Link className="btn" to={`${ctx.base}/requests/${d.key}`}>Cancel</Link>
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
