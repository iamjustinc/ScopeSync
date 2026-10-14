import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Empty, Field, FormError, fmtDate, Gate, Message, PageHeader, Pill, TextDiff, useDocumentTitle, useToast } from '../ui';

export function ApprovalsPage() {
  const ctx = useProject();
  useDocumentTitle('Client Approvals');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Client Approvals']]);
  const state = useApi<{ approvals: any[] }>(`${ctx.api}/approvals`);
  return (
    <>
      <PageHeader title="Client Approvals" subtitle="Proposed changes the project manager has accepted. Approved scope does not change until every required approver has approved." />
      <Gate state={state}>
        {(d) =>
          d.approvals.length ? (
            <Card>
              <table className="table">
                <thead><tr><th>Request</th><th>Proposed change</th><th>Accepted</th><th>Required approvers</th><th>Received</th><th /></tr></thead>
                <tbody>
                  {d.approvals.map((a) => (
                    <tr key={a.key}>
                      <td><Link className="key-link" to={`${ctx.base}/approvals/${a.key}`}>{a.key}</Link></td>
                      <td>{a.title}{a.awaitingMe && <span className="tag tag-purple">Awaiting your response</span>}</td>
                      <td className="nowrap">{fmtDate(a.decidedAt)} by {a.decidedBy}</td>
                      <td>{a.approvers}</td>
                      <td>{a.received} of {a.required}</td>
                      <td className="right"><Link className="btn btn-small" to={`${ctx.base}/approvals/${a.key}`}>{a.awaitingMe ? 'Review and respond' : 'View'}</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : (
            <Empty>No proposals are awaiting client approval.</Empty>
          )
        }
      </Gate>
    </>
  );
}

export function ApprovalDetailPage() {
  const ctx = useProject();
  const { key = '' } = useParams();
  useDocumentTitle(`${key} approval`);
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Client Approvals', `${ctx.base}/approvals`], [key]]);
  const state = useApi<any>(`${ctx.api}/requests/${key}`);
  const reload = async () => {
    await Promise.all([state.reload(), ctx.refresh()]);
  };
  return <Gate state={state}>{(d) => <ApprovalView d={d} reload={reload} />}</Gate>;
}

function ApprovalView({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const ctx = useProject();
  const b = ctx.base;
  // Show the open cycle, or the most recent accepted cycle for history.
  const cycle = d.openCycle ?? [...d.decisions].reverse().find((x: any) => x.outcome === 'accept') ?? null;
  const proposal = d.proposal ?? (cycle && d.assessment?.revision === cycle.assessmentRevision ? d.assessment : null);
  if (!cycle)
    return (
      <>
        <PageHeader title="Client Approval" subtitle={`${d.key} · ${d.title}`} status={<Pill status={d.status} />} actions={<Link className="btn" to={`${b}/requests/${d.key}`}>View Request</Link>} />
        <Empty>This request has not been accepted by the project manager, so there is nothing to approve yet.</Empty>
      </>
    );
  const received = cycle.approvals.filter((a: any) => a.response === 'approved').length;
  const total = cycle.approvals.length;
  const open = cycle.cycleStatus === 'awaiting';
  const items = proposal?.items ?? [];
  return (
    <>
      <PageHeader
        title="Client Approval"
        subtitle={`${d.key} · ${d.title}`}
        status={<Pill status={d.status} />}
        actions={<Link className="btn" to={`${b}/requests/${d.key}`}>View Request</Link>}
      />
      {open ? (
        <div className="banner banner-await">
          <strong>Awaiting client approval ({received} of {total} received).</strong> The approved scope does not change until every required approver has approved.
        </div>
      ) : (
        <div className={`banner ${cycle.cycleStatus === 'applied' ? 'banner-ok' : 'banner-neutral'}`}>
          This approval cycle is closed: <Pill status={cycle.cycleStatus} />{' '}
          {cycle.cycleStatus === 'applied' && d.scopeChange ? <>Applied to approved scope as {d.scopeChange.key}.</> : cycle.cycleNote}
        </div>
      )}
      <div className="grid-2">
        <div className="stack">
          <Card title="Proposed change">
            <dl className="kv">
              <dt>Change</dt><dd className="pre">{d.requestedChange}</dd>
              <dt>Reason</dt><dd className="pre">{d.reason}</dd>
              <dt>Requested by</dt><dd>{(d.onBehalfOf ?? d.submittedBy).name} on {fmtDate(d.submittedAt)}</dd>
              <dt>Decision</dt><dd>Accepted by {cycle.decidedBy} on {fmtDate(cycle.decidedAt)}{total ? ', subject to client approval' : ''}</dd>
            </dl>
            <p className="small">{cycle.reason}</p>
          </Card>
          <Card title="Affected requirements">
            {items.length ? (
              <table className="table">
                <thead><tr><th>Requirement</th><th>Approved now</th><th>After approval</th><th>Change</th></tr></thead>
                <tbody>
                  {items.map((i: any) => (
                    <tr key={i.id}>
                      <td>
                        {i.requirementKey ? <Link to={`${b}/requirements/${i.requirementKey}`}>{i.requirementKey}</Link> : i.deliverableKey ?? (i.kind === 'add_requirement' ? 'New requirement' : 'New deliverable')}{' '}
                        {i.currentTitle ?? i.deliverableName ?? i.proposedTitle ?? i.proposedName}
                      </td>
                      <td>{i.kind === 'change_deliverable_date' ? `Due ${fmtDate(i.baseDueDate)}` : i.baseVersion ?? '—'}</td>
                      <td>
                        {i.kind === 'change_deliverable_date' ? `Due ${fmtDate(i.proposedDueDate)}` : i.kind === 'add_deliverable' ? `Due ${fmtDate(i.proposedDueDate)}` : i.kind === 'retire_requirement' ? `${i.proposedVersion} (retired)` : i.proposedVersion}
                      </td>
                      <td className="small">{i.changeSummary}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty>No proposal details available.</Empty>
            )}
            {items
              .filter((i: any) => i.kind === 'modify_requirement')
              .map((i: any) => (
                <details key={`t${i.id}`} className="small" open={open}>
                  <summary>{i.requirementKey}: text {i.baseVersion} → {i.proposedVersion}</summary>
                  <p className="req-text diff"><TextDiff before={i.baseDescription ?? ''} after={i.proposedDescription ?? ''} /></p>
                </details>
              ))}
          </Card>
          {proposal && (
            <Card title="Scope and timeline impact">
              <dl className="kv">
                <dt>Scope impact</dt><dd>{proposal.scopeImpact}</dd>
                <dt>Timeline impact</dt><dd><span className={`tag tag-${proposal.timelineBasis}`}>{proposal.timelineBasis === 'confirmed' ? 'Confirmed' : proposal.timelineBasis === 'none' ? 'No impact' : 'Estimate'}</span> {proposal.timelineImpact}</dd>
                <dt>Effort</dt><dd>{proposal.effortHours === null ? 'Unknown' : `${proposal.effortHours} hours`}</dd>
              </dl>
            </Card>
          )}
        </div>
        <div className="stack">
          <Card title="Required approvals" note={`${received} of ${total} received`}>
            {total ? (
              <table className="table">
                <thead><tr><th>Approver</th><th>Response</th><th>Date</th><th>Comments</th></tr></thead>
                <tbody>
                  {cycle.approvals.map((a: any) => (
                    <tr key={a.id}>
                      <td>{a.approverName}<div className="small muted">{a.approverTitle}, {a.approverOrg}</div></td>
                      <td>{a.response === 'pending' ? <Pill label="Not yet responded" tone="gray" /> : <Pill status={a.response === 'approved' ? 'approved_response' : a.response} />}</td>
                      <td className="nowrap">{fmtDate(a.respondedAt)}</td>
                      <td className="small">{a.comment ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p>No client approval was required.</p>
            )}
          </Card>
          <Card title="Your response">
            {d.viewer.canRespond ? <ResponseForm d={d} decisionId={cycle.id} reload={reload} /> : <p className="muted">{d.viewer.myApproval ? `You responded: ${d.viewer.myApproval.response}.` : 'Only the client approvers listed above can respond. You can follow the responses here.'}</p>}
          </Card>
          <Card title="Clarification requests">
            {d.messages.length ? d.messages.map((x: any) => <Message key={x.id} m={x} />) : <p className="muted">None.</p>}
          </Card>
        </div>
      </div>
    </>
  );
}

function ResponseForm({ d, decisionId, reload }: { d: any; decisionId: number; reload: () => Promise<void> }) {
  const ctx = useProject();
  const toast = useToast();
  const m = useMutation();
  const [comment, setComment] = useState('');
  async function respond(response: 'approved' | 'declined', e?: FormEvent) {
    e?.preventDefault();
    if (response === 'declined' && !window.confirm('Decline this proposed change? The request will be rejected and approved scope stays unchanged.')) return;
    let res: any;
    if (await m.run(async () => (res = await post(`${ctx.api}/requests/${d.key}/approval`, { decisionId, response, comment })))) {
      toast(
        response === 'declined'
          ? 'You declined the change. Approved scope is unchanged.'
          : res.applied
            ? 'All approvals received. The change has been applied to approved scope.'
            : res.stale
              ? 'Your approval was recorded, but approved scope changed since this proposal; it returns to the project manager for reassessment.'
              : `Your approval was recorded (${res.received ?? '?'} of ${res.required ?? '?'}). Approved scope changes only after every required approval.`,
      );
      await reload();
    }
  }
  return (
    <form onSubmit={(e) => respond('approved', e)} noValidate>
      <p className="small">You are a required approver. You are approving exactly the proposal shown on this page.</p>
      <FormError error={m.error} />
      <Field label="Comments" hint="Required if you decline." error={m.fieldError('comment')}>
        {(p) => <textarea {...p} rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />}
      </Field>
      <div className="form-actions">
        <button className="btn btn-primary" disabled={m.pending}>{m.pending ? 'Saving…' : 'Approve'}</button>
        <button type="button" className="btn btn-danger" disabled={m.pending} onClick={() => respond('declined')}>Decline</button>
      </div>
    </form>
  );
}
