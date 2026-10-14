import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { post } from '../api';
import { useApi, useMutation } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { Card, Field, FormError, fmtDate, fmtDateTime, Gate, Icon, Message, PageHeader, Pill, TextDiff, useDocumentTitle, useToast } from '../ui';

export function RequestDetailPage() {
  const ctx = useProject();
  const { key = '' } = useParams();
  useDocumentTitle(key);
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Requests', `${ctx.base}/requests`], [key]]);
  const state = useApi<any>(`${ctx.api}/requests/${key}`);
  const reload = async () => {
    await Promise.all([state.reload(), ctx.refresh()]);
  };
  return <Gate state={state}>{(d) => <RequestView d={d} reload={reload} />}</Gate>;
}

const OUTCOME_SHORT: Record<string, string> = { accept: 'Accepted', reject: 'Rejected', clarify: 'Clarification requested' };

function RequestView({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const ctx = useProject();
  const b = ctx.base;
  const v = d.viewer;
  const a = d.assessment;
  const binding = [...d.decisions].reverse().find((x: any) => x.outcome !== 'clarify');
  const lastDecision = d.decisions[d.decisions.length - 1];
  const approvals: any[] = (d.openCycle ?? binding)?.approvals ?? [];
  const received = approvals.filter((x) => x.response === 'approved').length;
  return (
    <>
      <PageHeader
        recordKey={d.key}
        title={d.title}
        status={<Pill status={d.status} />}
        subtitle={
          <>
            Submitted by {d.submittedBy.name}
            {d.onBehalfOf && <> for {d.onBehalfOf.name}</>} on {fmtDate(d.submittedAt)}
          </>
        }
        actions={
          <>
            <Link className="btn" to={`${b}/requests`}>Back to Requests</Link>
            {d.openCycle && <Link className={`btn ${v.canRespond ? 'btn-primary' : ''}`} to={`${b}/approvals/${d.key}`}>{v.canRespond ? 'Respond to Approval' : 'View Approval'}</Link>}
            {v.canDecide && <Link className="btn btn-primary" to={`${b}/requests/${d.key}/decision`}>Record Decision</Link>}
          </>
        }
      />
      <Stages d={d} />

      <dl className="facts" aria-label="Request trace">
        <div>
          <dt>Requested by</dt>
          <dd>{d.submittedBy.name} <small>{d.submittedBy.org}</small></dd>
        </div>
        <div>
          <dt>Assessment</dt>
          <dd>{a ? <>Revision {a.revision} <small>{a.assessedBy}, {fmtDate(a.assessedAt)}</small></> : <>Not assessed <small>No estimate recorded</small></>}</dd>
        </div>
        <div>
          <dt>Manager decision</dt>
          <dd>{lastDecision ? <>{OUTCOME_SHORT[lastDecision.outcome]} <small>{lastDecision.decidedBy}, {fmtDate(lastDecision.decidedAt)}</small></> : <>None recorded <small>Awaiting review</small></>}</dd>
        </div>
        <div>
          <dt>Client approval</dt>
          <dd>
            {approvals.length ? <>{received} of {approvals.length} approved <small>{approvals.map((x) => x.approverName).join(', ')}</small></> : binding?.outcome === 'accept' ? <>Not required <small>Applied on acceptance</small></> : <>Not requested <small>Follows manager acceptance</small></>}
          </dd>
        </div>
        <div>
          <dt>Scope change</dt>
          <dd>{d.scopeChange ? <>{d.scopeChange.key} <small>Applied {fmtDate(d.scopeChange.effectiveAt)}</small></> : <>None applied <small>Approved scope unchanged</small></>}</dd>
        </div>
      </dl>

      <ReviewWorkspace d={d} approvals={approvals} received={received} />

      <div className="grid-2">
        <div className="stack">
          <Clarification d={d} reload={reload} />
          <DecisionHistory d={d} />
        </div>
        <div className="stack">
          {v.seesInternal && <SpecialistInput d={d} reload={reload} />}
          {v.canAssess && <AssessmentPanel d={d} reload={reload} />}
        </div>
      </div>
    </>
  );
}

function StateLabel({ tone, children }: { tone: 'approved' | 'proposed' | 'awaiting' | 'closed'; children: ReactNode }) {
  return <span className={`state-label st-${tone}`}>{children}</span>;
}

/**
 * Signature screen: the original request and the approved requirements it touches on the left,
 * the proposed change and its impact on the right, and the approval state underneath.
 */
function ReviewWorkspace({ d, approvals, received }: { d: any; approvals: any[]; received: number }) {
  const ctx = useProject();
  const b = ctx.base;
  const a = d.proposal ?? d.assessment;
  const items: any[] = a?.items ?? [];
  const applied = d.status === 'approved';
  const rejected = d.status === 'rejected';
  const left = applied ? { tone: 'closed' as const, label: 'Before this change', note: 'Superseded when this request was applied' } : { tone: 'approved' as const, label: 'Approved now', note: 'In scope today' };
  const right = applied
    ? { tone: 'approved' as const, label: 'Approved now', note: `Applied ${fmtDate(d.scopeChange?.effectiveAt)}` }
    : rejected
      ? { tone: 'closed' as const, label: 'Proposed', note: 'Rejected. Not applied.' }
      : { tone: 'proposed' as const, label: 'Proposed', note: 'Not approved scope' };
  const L = ({ children }: { children?: ReactNode }) => <div className="cell-label"><StateLabel tone={left.tone}>{left.label}</StateLabel></div>;
  const R = () => <div className="cell-label"><StateLabel tone={right.tone}>{right.label}</StateLabel></div>;
  const reqLink = (k: string) => <Link to={`${b}/requirements/${k}`}>{k}</Link>;
  const covered = new Set(items.map((i) => i.requirementKey).filter(Boolean));
  const unassessed = d.linkedRequirements.filter((l: any) => !covered.has(l.key));
  const proposedCell = rejected || applied ? '' : 'cell-proposed';
  // Approved-now content gets the seafoam treatment; once applied, the right column is the approved one.
  const leftCell = applied ? '' : 'cell-approved';

  return (
    <div className="review">
      <div>
        <h2>Original request</h2>
        <h4>Requested change</h4>
        <p className="pre">{d.requestedChange}</p>
        <h4>Reason</h4>
        <p className="pre">{d.reason}</p>
        {d.isNewScope && <p className="small muted">Classified as new scope: no existing requirement is linked.</p>}
      </div>
      <div>
        <div className="spread">
          <h2>Impact assessment</h2>
          {a && <span className="small muted num">Revision {a.revision} · {a.assessedBy}, {fmtDate(a.assessedAt)}</span>}
        </div>
        {a ? (
          <>
            <h4>Scope impact</h4>
            <p className="pre">{a.scopeImpact}</p>
            <h4>Timeline impact</h4>
            <p className="pre"><span className={`tag tag-${a.timelineBasis}`}>{a.timelineBasis === 'confirmed' ? 'Confirmed' : a.timelineBasis === 'none' ? 'No impact' : 'Estimate'}</span> {a.timelineImpact}</p>
            <dl className="kv" style={{ marginTop: 12 }}>
              <dt>Estimated effort</dt><dd>{a.effortHours === null ? 'Unknown (not estimated)' : `${a.effortHours} hours`}</dd>
              {a.estimateBasis && (<><dt>Estimate basis</dt><dd>{a.estimateBasis}</dd></>)}
              {a.dependencies && (<><dt>Dependencies</dt><dd>{a.dependencies}</dd></>)}
              {a.openRisks && (<><dt>Open risks</dt><dd>{a.openRisks}</dd></>)}
              {a.internalNotes && (<><dt>Internal notes</dt><dd className="internal">{a.internalNotes}</dd></>)}
              {a.affected.length > 0 && (<><dt>Affected</dt><dd><ul className="tags">{a.affected.map((x: any) => <li key={`${x.type}${x.id}`} className="tag">{x.label}</li>)}</ul></dd></>)}
            </dl>
          </>
        ) : (
          <p className="muted" style={{ marginTop: 8 }}>
            Not yet assessed. Scope, timeline and effort are unknown, which is different from no impact.
            {d.viewer.canAssess && <> <a href="#assessment">Start the assessment</a></>}
          </p>
        )}
      </div>

      <div className={`review-head st-${left.tone}`}><StateLabel tone={left.tone}>{left.label}</StateLabel><span>{left.note}</span></div>
      <div className={`review-head st-${right.tone}`}><StateLabel tone={right.tone}>{right.label}</StateLabel><span>{right.note}</span></div>

      {items.map((i) => {
        const key = i.id ?? i.position;
        const stale = i.stale && !applied && <p className="small field-error">Stale: approved scope moved to {i.currentVersion} after this proposal was written. It must be reassessed.</p>;
        if (i.kind === 'add_requirement')
          return (
            <Fragment key={key}>
              <div className={leftCell}><L /><p className="muted">No existing requirement. This would be new scope.</p></div>
              <div className={proposedCell}>
                <R />
                <div className="cell-kicker"><strong>New requirement</strong><span>v1.0</span><span>Owner: {i.proposedOwnerName ?? 'Unassigned'}</span></div>
                <p><strong>{i.proposedTitle}</strong></p>
                <p className="req-text">{i.proposedDescription}</p>
                <p className="small muted">{i.changeSummary}</p>
              </div>
            </Fragment>
          );
        if (i.kind === 'add_deliverable')
          return (
            <Fragment key={key}>
              <div className={leftCell}><L /><p className="muted">No such deliverable in approved scope.</p></div>
              <div className={proposedCell}>
                <R />
                <div className="cell-kicker"><strong>New deliverable</strong><span>Owner: {i.proposedOwnerName ?? 'Unassigned'}</span><span>Due {fmtDate(i.proposedDueDate)}</span></div>
                <p>{i.proposedName}</p>
                <p className="small muted">{i.changeSummary}</p>
              </div>
            </Fragment>
          );
        if (i.kind === 'change_deliverable_date')
          return (
            <Fragment key={key}>
              <div className={leftCell}>
                <L />
                <div className="cell-kicker"><strong>{i.deliverableKey}</strong><span>Deliverable</span></div>
                <p>{i.deliverableName} · due <strong className="num">{fmtDate(i.baseDueDate)}</strong></p>
              </div>
              <div className={proposedCell}>
                <R />
                <div className="cell-kicker"><strong>{i.deliverableKey}</strong><span>Due date change</span></div>
                <p>Due <strong className="num">{fmtDate(i.proposedDueDate)}</strong> <span className="muted">(was {fmtDate(i.baseDueDate)})</span></p>
                <p className="small muted">{i.changeSummary}</p>
              </div>
            </Fragment>
          );
        return (
          <Fragment key={key}>
            <div className={leftCell}>
              <L />
              <div className="cell-kicker">{reqLink(i.requirementKey)}<span>{i.baseTitle ?? i.currentTitle}</span><span>{i.baseVersion}</span></div>
              <p className="req-text">{i.baseDescription}</p>
            </div>
            <div className={proposedCell}>
              <R />
              {i.kind === 'modify_requirement' ? (
                <>
                  <div className="cell-kicker"><strong>{i.requirementKey}</strong><span>{i.baseVersion} to {i.proposedVersion}</span>{i.proposedOwnerName && <span>Owner: {i.proposedOwnerName}</span>}</div>
                  <p className="req-text diff"><TextDiff before={i.baseDescription ?? ''} after={i.proposedDescription ?? ''} /></p>
                </>
              ) : i.kind === 'retire_requirement' ? (
                <>
                  <div className="cell-kicker"><strong>{i.requirementKey}</strong><span>Retire</span></div>
                  <p>This requirement would be retired. Its version history is preserved.</p>
                </>
              ) : (
                <>
                  <div className="cell-kicker"><strong>{i.requirementKey}</strong><span>Referenced only</span></div>
                  <p className="muted">No change proposed. Stays at {i.baseVersion}.</p>
                </>
              )}
              <p className="small muted">{i.changeSummary}</p>
              {stale}
            </div>
          </Fragment>
        );
      })}
      {unassessed.map((l: any) => (
        <Fragment key={l.key}>
          <div className={leftCell}>
            <L />
            <div className="cell-kicker">{reqLink(l.key)}<span>{l.title}</span><span>{l.currentVersion}</span></div>
            <p className="small muted">Linked by the requester. Open the requirement for its approved text.</p>
          </div>
          <div className={proposedCell}><R /><p className="muted">No proposed change recorded yet.</p></div>
        </Fragment>
      ))}
      {items.length + unassessed.length === 0 && (
        <div className="review-full">
          <p className="muted">{d.isNewScope ? 'New scope: no existing requirement is linked, and no proposed change has been recorded yet.' : 'No related requirements are linked and no proposed change has been recorded yet.'}</p>
        </div>
      )}

      {d.status === 'awaiting_client_approval' ? (
        <div className="review-full review-awaiting st-awaiting">
          <StateLabel tone="awaiting">Awaiting approval</StateLabel>
          <div className="approver-grid">
            <div>
              <p><strong className="num">{received} of {approvals.length}</strong> required client approvals received. Approved scope does not change until every listed approver has approved.</p>
              {d.nextAction && <p className="small">Next: {d.nextAction.text} Responsible: <strong>{d.nextAction.owner}</strong></p>}
            </div>
            <ul className="approver-list">
              {approvals.map((x) => (
                <li key={x.id}>
                  <span><strong>{x.approverName}</strong><small>{x.approverTitle}, {x.approverOrg}</small></span>
                  <ApprovalPill a={x} />
                  {x.comment && <span className="comment">“{x.comment}”</span>}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : applied && d.scopeChange ? (
        <div className="review-full review-awaiting st-approved">
          <StateLabel tone="approved">Approved and applied</StateLabel>
          <p style={{ marginTop: 8 }}>
            <strong>{d.scopeChange.key}</strong> was applied on {fmtDateTime(d.scopeChange.effectiveAt)}:{' '}
            {d.scopeChange.items.map((i: any, n: number) => (
              <span key={n}>
                {n > 0 && '; '}
                {i.requirementKey && <>{reqLink(i.requirementKey)} {i.fromVersion ? `${i.fromVersion} to ${i.toVersion}` : `added at ${i.toVersion}`}{i.kind === 'retire_requirement' && ' (retired)'}</>}
                {i.deliverableKey && <>{i.deliverableKey} {i.kind === 'add_deliverable' ? `added, due ${fmtDate(i.after?.dueDate)}` : `due ${fmtDate(i.before?.dueDate)} to ${fmtDate(i.after?.dueDate)}`}</>}
              </span>
            ))}
            .
          </p>
        </div>
      ) : (
        <div className="review-full review-awaiting st-closed">
          <StateLabel tone="closed">{rejected ? 'Rejected' : 'Decision'}</StateLabel>
          <p style={{ marginTop: 8 }}>
            {rejected ? <>Approved scope is unchanged. {d.statusReason}</> : d.statusReason ? d.statusReason : 'No decision recorded yet. Approved scope is unchanged.'}
          </p>
          {d.nextAction && <p className="small">Next: {d.nextAction.text} Responsible: <strong>{d.nextAction.owner}</strong></p>}
        </div>
      )}
    </div>
  );
}

function ApprovalPill({ a }: { a: any }) {
  if (a.response === 'pending') return <Pill label="Not yet responded" tone="gray" />;
  return <span className="nowrap"><Pill status={a.response === 'approved' ? 'approved_response' : a.response} /> <span className="small muted num">{fmtDate(a.respondedAt)}</span></span>;
}

function Stages({ d }: { d: any }) {
  const accepted = d.decisions.some((x: any) => x.outcome === 'accept' || x.outcome === 'reject');
  const lastAccept = [...d.decisions].reverse().find((x: any) => x.outcome === 'accept');
  const steps: Array<[string, 'done' | 'current' | 'todo' | 'stopped']> = [
    ['Submitted', 'done'],
    ['Impact assessed', d.assessment ? 'done' : d.status === 'pending' ? 'current' : 'todo'],
    [
      d.status === 'clarification_requested' ? 'Clarification requested' : 'Decision recorded',
      d.status === 'clarification_requested' ? 'current' : accepted && d.status !== 'pending' ? 'done' : d.assessment && d.status === 'pending' ? 'current' : 'todo',
    ],
    [
      'Client approval',
      d.status === 'awaiting_client_approval' ? 'current' : d.status === 'approved' ? 'done' : d.status === 'rejected' && lastAccept?.cycleStatus === 'declined' ? 'stopped' : 'todo',
    ],
    [d.status === 'rejected' ? 'Rejected, scope unchanged' : 'Approved scope updated', d.status === 'approved' ? 'done' : d.status === 'rejected' ? 'stopped' : 'todo'],
  ];
  return (
    <ol className="stages" aria-label="Request progress">
      {steps.map(([label, s]) => (
        <li key={label} className={`stage stage-${s}`} aria-current={s === 'current' ? 'step' : undefined}>
          <span className="stage-icon" aria-hidden="true">{s === 'done' ? <Icon name="check" /> : s === 'stopped' ? <Icon name="x" /> : null}</span>
          {label}
          <span className="sr-only"> ({s === 'done' ? 'complete' : s === 'current' ? 'in progress' : s === 'stopped' ? 'stopped' : 'not started'})</span>
        </li>
      ))}
    </ol>
  );
}

function Clarification({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const ctx = useProject();
  const toast = useToast();
  const m = useMutation();
  const [body, setBody] = useState('');
  const answering = ctx.role === 'client' && d.status === 'clarification_requested';
  async function send(e: FormEvent) {
    e.preventDefault();
    if (await m.run(() => post(`${ctx.api}/requests/${d.key}/messages`, { body }))) {
      setBody('');
      toast(answering ? 'Answer sent. The request is back with the project manager.' : 'Message posted.');
      await reload();
    }
  }
  return (
    <Card title="Clarification with the client" note="Visible to the client">
      {d.messages.length ? d.messages.map((x: any) => <Message key={x.id} m={x} />) : <p className="muted">No clarification messages.</p>}
      {d.viewer.canMessage && (
        <form onSubmit={send} noValidate className="inline-form">
          <FormError error={m.error} />
          <Field label={answering ? 'Answer the clarification question' : 'Add to the discussion'} error={m.fieldError('body')} hint={answering ? 'Sending your answer returns the request to the project manager for review.' : undefined}>
            {(p) => <textarea {...p} rows={2} value={body} onChange={(e) => setBody(e.target.value)} />}
          </Field>
          <button className="btn btn-small" disabled={m.pending}>{m.pending ? 'Posting…' : answering ? 'Send Answer' : 'Post Message'}</button>
        </form>
      )}
    </Card>
  );
}

function SpecialistInput({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const ctx = useProject();
  const toast = useToast();
  const m = useMutation();
  const [body, setBody] = useState('');
  async function send(e: FormEvent) {
    e.preventDefault();
    if (await m.run(() => post(`${ctx.api}/requests/${d.key}/specialist-input`, { body }))) {
      setBody('');
      toast('Specialist input saved (internal).');
      await reload();
    }
  }
  return (
    <Card title="Specialist input" note="Internal, not shown to the client" className="card-internal">
      {d.specialistInputs.length ? (
        d.specialistInputs.map((s: any) => (
          <div key={s.id} className="message">
            <div className="message-meta"><strong>{s.authorName}</strong> · {fmtDate(s.createdAt)}</div>
            <p>{s.body}</p>
          </div>
        ))
      ) : (
        <p className="muted">No technical input yet.</p>
      )}
      {d.viewer.canAddSpecialistInput && (
        <form onSubmit={send} noValidate className="inline-form">
          <FormError error={m.error} />
          <Field label="Technical input from the implementation team" error={m.fieldError('body')}>
            {(p) => <textarea {...p} rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Feasibility, approach, dependencies, estimate…" />}
          </Field>
          <button className="btn btn-small" disabled={m.pending}>{m.pending ? 'Saving…' : 'Add Input'}</button>
        </form>
      )}
    </Card>
  );
}

/**
 * While a proposal awaits client approval the manager sees the frozen assessment; revising
 * it is an explicit step because saving cancels the approval cycle.
 */
function AssessmentPanel({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const [editing, setEditing] = useState(!d.assessment);
  if (editing) return <AssessmentEditor d={d} reload={reload} />;
  const frozen = d.status === 'awaiting_client_approval';
  return (
    <div className={`banner ${frozen ? 'banner-warn' : 'banner-neutral'}`}>
      <span style={{ flex: 1, minWidth: 220 }}>
        {frozen
          ? 'This assessment is frozen while clients review it. Revising it cancels the current approval cycle and needs a new decision and new approvals.'
          : 'The saved assessment is shown above. Revising it saves a new revision and never changes approved scope.'}
      </span>
      <button className="btn btn-small" onClick={() => setEditing(true)}>Revise assessment</button>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  modify_requirement: 'Modify requirement',
  add_requirement: 'Add requirement',
  retire_requirement: 'Retire requirement',
  reference_requirement: 'Reference only (no change)',
  add_deliverable: 'Add deliverable',
  change_deliverable_date: 'Change deliverable due date',
};

interface ItemDraft {
  kind: string;
  requirementId: string;
  proposedTitle: string;
  proposedDescription: string;
  proposedOwnerId: string;
  deliverableId: string;
  proposedName: string;
  proposedDueDate: string;
  changeSummary: string;
}
const blankItem = (kind = 'modify_requirement'): ItemDraft => ({ kind, requirementId: '', proposedTitle: '', proposedDescription: '', proposedOwnerId: '', deliverableId: '', proposedName: '', proposedDueDate: '', changeSummary: '' });

function AssessmentEditor({ d, reload }: { d: any; reload: () => Promise<void> }) {
  const ctx = useProject();
  const toast = useToast();
  const lookups = useApi<any>(`${ctx.api}/lookups`);
  const a = d.assessment;
  const m = useMutation();
  const [f, setF] = useState({
    scopeImpact: a?.scopeImpact ?? '',
    timelineImpact: a?.timelineImpact ?? '',
    timelineBasis: a?.timelineBasis ?? 'estimate',
    effortHours: a?.effortHours === null || a?.effortHours === undefined ? '' : String(a.effortHours),
    estimateBasis: a?.estimateBasis ?? '',
    dependencies: a?.dependencies ?? '',
    openRisks: a?.openRisks ?? '',
    internalNotes: a?.internalNotes ?? '',
  });
  const [items, setItems] = useState<ItemDraft[]>(() =>
    (a?.items ?? []).map((i: any) => ({
      kind: i.kind,
      requirementId: i.requirementId ? String(i.requirementId) : '',
      proposedTitle: i.proposedTitle ?? '',
      proposedDescription: i.proposedDescription ?? '',
      proposedOwnerId: i.proposedOwnerId ? String(i.proposedOwnerId) : '',
      deliverableId: i.deliverableId ? String(i.deliverableId) : '',
      proposedName: i.proposedName ?? '',
      proposedDueDate: i.proposedDueDate ?? '',
      changeSummary: i.changeSummary ?? '',
    })),
  );
  const [affected, setAffected] = useState(() => ({
    task: new Set<number>((a?.affected ?? []).filter((x: any) => x.type === 'task').map((x: any) => x.id)),
    deliverable: new Set<number>((a?.affected ?? []).filter((x: any) => x.type === 'deliverable').map((x: any) => x.id)),
    stakeholder: new Set<number>((a?.affected ?? []).filter((x: any) => x.type === 'stakeholder').map((x: any) => x.id)),
  }));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const L = lookups.data;
  const staff = (L?.members ?? []).filter((x: any) => x.role !== 'client');

  const setItem = (i: number, patch: Partial<ItemDraft>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const toggle = (type: 'task' | 'deliverable' | 'stakeholder', id: number) =>
    setAffected((s) => {
      const n = new Set(s[type]);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return { ...s, [type]: n };
    });

  async function save(e: FormEvent) {
    e.preventDefault();
    if (d.status === 'awaiting_client_approval' && !window.confirm('This request is awaiting client approval. Saving a revised assessment cancels the current approval cycle; the request returns to Pending and needs a new decision and new approvals. Continue?')) return;
    const effort = f.effortHours.trim();
    const num = (v: string) => (v ? Number(v) : null);
    let res: any;
    const ok = await m.run(async () => {
      res = await post(`${ctx.api}/requests/${d.key}/assessment`, {
        expectedRevision: a?.revision ?? 0,
        ...f,
        effortHours: effort === '' ? null : Number(effort),
        items: items.map((i) => ({
          kind: i.kind,
          requirementId: num(i.requirementId),
          proposedTitle: i.proposedTitle,
          proposedDescription: i.proposedDescription,
          proposedOwnerId: num(i.proposedOwnerId),
          deliverableId: num(i.deliverableId),
          proposedName: i.proposedName,
          proposedDueDate: i.proposedDueDate,
          changeSummary: i.changeSummary,
        })),
        affected: { taskIds: [...affected.task], deliverableIds: [...affected.deliverable], stakeholderIds: [...affected.stakeholder] },
      });
    });
    if (ok) {
      toast(`Assessment saved (revision ${res.revision}). Approved scope was not changed.${res.invalidatedCycle ? ' The previous approval cycle was cancelled.' : ''}`);
      await reload();
    }
  }
  const fe = m.fieldError;

  return (
    <Card id="assessment" title={a ? 'Revise impact assessment' : 'Impact assessment'} note={a ? `Last saved ${fmtDate(a.assessedAt)} by ${a.assessedBy} · revision ${a.revision}` : 'Not yet assessed'}>
      <form onSubmit={save} noValidate>
        <FormError error={m.error} />
        {m.error?.code === 'stale_edit' && <button type="button" className="btn btn-small" onClick={() => reload()}>Reload latest assessment</button>}
        <Field label="Scope impact" required error={fe('scopeImpact')}>{(p) => <textarea {...p} rows={3} value={f.scopeImpact} onChange={set('scopeImpact')} />}</Field>
        <Field label="Timeline impact" required error={fe('timelineImpact')}>{(p) => <textarea {...p} rows={2} value={f.timelineImpact} onChange={set('timelineImpact')} />}</Field>
        <div className="row">
          <Field label="Timeline basis">
            {(p) => (
              <select {...p} value={f.timelineBasis} onChange={set('timelineBasis')}>
                <option value="estimate">Estimate</option>
                <option value="confirmed">Confirmed</option>
                <option value="none">No timeline impact</option>
              </select>
            )}
          </Field>
          <Field label="Estimated effort (hours)" hint="Leave blank if unknown. 0 means no effort." error={fe('effortHours')}>
            {(p) => <input {...p} type="number" min={0} step={0.5} inputMode="decimal" value={f.effortHours} onChange={set('effortHours')} />}
          </Field>
        </div>
        <Field label="Estimate basis">{(p) => <input {...p} value={f.estimateBasis} onChange={set('estimateBasis')} />}</Field>
        <div className="row">
          <Field label="Dependencies">{(p) => <input {...p} value={f.dependencies} onChange={set('dependencies')} />}</Field>
          <Field label="Open risks">{(p) => <input {...p} value={f.openRisks} onChange={set('openRisks')} />}</Field>
        </div>
        <Field label="Internal notes" hint="Internal — never shown to the client.">{(p) => <textarea {...p} rows={2} className="internal" value={f.internalNotes} onChange={set('internalNotes')} />}</Field>

        <fieldset className="field">
          <legend>Proposed scope changes</legend>
          <p className="hint">These exact changes are what the manager accepts and the client approves. They are applied to approved scope only after every required approval.</p>
          {items.map((it, i) => {
            const req = L?.requirements.find((r: any) => String(r.id) === it.requirementId);
            const del = L?.deliverables.find((x: any) => String(x.id) === it.deliverableId);
            const err = (k: string) => fe(`items.${i}.${k}`);
            return (
              <div key={i} className="item-editor">
                <div className="row">
                  <Field label={`Change ${i + 1}`}>
                    {(p) => (
                      <select {...p} value={it.kind} onChange={(e) => setItem(i, { ...blankItem(e.target.value), changeSummary: it.changeSummary })}>
                        {Object.entries(KIND_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    )}
                  </Field>
                  {['modify_requirement', 'retire_requirement', 'reference_requirement'].includes(it.kind) && (
                    <Field label="Requirement" required error={err('requirementId')}>
                      {(p) => (
                        <select
                          {...p}
                          value={it.requirementId}
                          onChange={(e) => {
                            const r = L?.requirements.find((x: any) => String(x.id) === e.target.value);
                            setItem(i, { requirementId: e.target.value, ...(it.kind === 'modify_requirement' && r ? { proposedTitle: r.title, proposedDescription: r.description } : {}) });
                          }}
                        >
                          <option value="">Select</option>
                          {(L?.requirements ?? []).filter((r: any) => r.status === 'active').map((r: any) => <option key={r.id} value={r.id}>{r.key} {r.title} ({r.version})</option>)}
                        </select>
                      )}
                    </Field>
                  )}
                  {it.kind === 'change_deliverable_date' && (
                    <>
                      <Field label="Deliverable" required error={err('deliverableId')}>
                        {(p) => (
                          <select {...p} value={it.deliverableId} onChange={(e) => setItem(i, { deliverableId: e.target.value })}>
                            <option value="">Select</option>
                            {(L?.deliverables ?? []).map((x: any) => <option key={x.id} value={x.id}>{x.key} {x.name}</option>)}
                          </select>
                        )}
                      </Field>
                      <Field label={`New due date${del ? ` (now ${fmtDate(del.dueDate)})` : ''}`} required error={err('proposedDueDate')}>
                        {(p) => <input {...p} type="date" value={it.proposedDueDate} onChange={(e) => setItem(i, { proposedDueDate: e.target.value })} />}
                      </Field>
                    </>
                  )}
                </div>
                {(it.kind === 'modify_requirement' || it.kind === 'add_requirement') && (
                  <>
                    {it.kind === 'modify_requirement' && req && <p className="small muted">Approved now: {req.version}. The proposal becomes the next version only after approval.</p>}
                    <div className="row">
                      <Field label="Proposed title" required error={err('proposedTitle')}>{(p) => <input {...p} value={it.proposedTitle} onChange={(e) => setItem(i, { proposedTitle: e.target.value })} />}</Field>
                      <Field label={it.kind === 'add_requirement' ? 'Owner' : 'Owner (blank keeps current)'} required={it.kind === 'add_requirement'} error={err('proposedOwnerId')}>
                        {(p) => (
                          <select {...p} value={it.proposedOwnerId} onChange={(e) => setItem(i, { proposedOwnerId: e.target.value })}>
                            <option value="">{it.kind === 'add_requirement' ? 'Select' : 'Keep current owner'}</option>
                            {staff.map((x: any) => <option key={x.userId} value={x.userId}>{x.name}</option>)}
                          </select>
                        )}
                      </Field>
                    </div>
                    <Field label="Proposed description" required error={err('proposedDescription')}>{(p) => <textarea {...p} rows={3} value={it.proposedDescription} onChange={(e) => setItem(i, { proposedDescription: e.target.value })} />}</Field>
                  </>
                )}
                {it.kind === 'add_deliverable' && (
                  <div className="row">
                    <Field label="Deliverable name" required error={err('proposedName')}>{(p) => <input {...p} value={it.proposedName} onChange={(e) => setItem(i, { proposedName: e.target.value })} />}</Field>
                    <Field label="Owner" required error={err('proposedOwnerId')}>
                      {(p) => (
                        <select {...p} value={it.proposedOwnerId} onChange={(e) => setItem(i, { proposedOwnerId: e.target.value })}>
                          <option value="">Select</option>
                          {staff.map((x: any) => <option key={x.userId} value={x.userId}>{x.name}</option>)}
                        </select>
                      )}
                    </Field>
                    <Field label="Due date" required error={err('proposedDueDate')}>{(p) => <input {...p} type="date" value={it.proposedDueDate} onChange={(e) => setItem(i, { proposedDueDate: e.target.value })} />}</Field>
                  </div>
                )}
                <div className="row row-end">
                  <Field label="Change summary" required error={err('changeSummary')}>{(p) => <input {...p} value={it.changeSummary} onChange={(e) => setItem(i, { changeSummary: e.target.value })} placeholder="What changes, in one line" />}</Field>
                  <button type="button" className="btn btn-small" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}>Remove</button>
                </div>
              </div>
            );
          })}
          <button type="button" className="btn btn-small" onClick={() => setItems((xs) => [...xs, blankItem()])}>Add proposed change</button>
        </fieldset>

        <details className="field" open={affected.task.size + affected.deliverable.size + affected.stakeholder.size > 0}>
          <summary>Affected work and stakeholders</summary>
          <div className="grid-3 compact">
            <fieldset>
              <legend>Tasks</legend>
              {(L?.tasks ?? []).map((t: any) => <label key={t.id} className="check"><input type="checkbox" checked={affected.task.has(t.id)} onChange={() => toggle('task', t.id)} /> {t.key} {t.title}</label>)}
            </fieldset>
            <fieldset>
              <legend>Deliverables</legend>
              {(L?.deliverables ?? []).map((x: any) => <label key={x.id} className="check"><input type="checkbox" checked={affected.deliverable.has(x.id)} onChange={() => toggle('deliverable', x.id)} /> {x.key} {x.name}</label>)}
            </fieldset>
            <fieldset>
              <legend>Stakeholders</legend>
              {(L?.members ?? []).map((x: any) => <label key={x.userId} className="check"><input type="checkbox" checked={affected.stakeholder.has(x.userId)} onChange={() => toggle('stakeholder', x.userId)} /> {x.name}</label>)}
            </fieldset>
          </div>
        </details>

        <div className="form-actions">
          <button className="btn btn-primary" disabled={m.pending}>{m.pending ? 'Saving…' : 'Save Assessment'}</button>
          <span className="small muted">Saving does not change approved scope.</span>
        </div>
      </form>
      {d.assessmentHistory.length > 1 && (
        <details className="small">
          <summary>Assessment revisions ({d.assessmentHistory.length})</summary>
          <ul>{d.assessmentHistory.map((h: any) => <li key={h.revision}>Revision {h.revision} · {fmtDateTime(h.assessedAt)} · {h.assessedBy}</li>)}</ul>
        </details>
      )}
    </Card>
  );
}

const OUTCOME: Record<string, string> = { accept: 'Accept Proposed Change', reject: 'Reject', clarify: 'Request Clarification' };

function DecisionHistory({ d }: { d: any }) {
  if (!d.decisions.length) return null;
  return (
    <Card title="Decisions and approvals">
      <ul className="list">
        {[...d.decisions].reverse().map((x: any) => (
          <li key={x.id}>
            <div className="spread">
              <strong>{OUTCOME[x.outcome]}</strong>
              {x.cycleStatus && <Pill status={x.cycleStatus} />}
            </div>
            <div className="small muted">{x.decidedBy} · {fmtDateTime(x.decidedAt)}{x.assessmentRevision ? ` · assessment revision ${x.assessmentRevision}` : ''}</div>
            <div>{x.reason}</div>
            {x.cycleNote && <div className="small">{x.cycleNote}</div>}
            {x.approvals.length > 0 && (
              <ul className="approvals">
                {x.approvals.map((a: any) => (
                  <li key={a.id}>
                    {a.approverName}: <ApprovalPill a={a} />
                    {a.comment && <span className="small"> “{a.comment}”</span>}
                  </li>
                ))}
              </ul>
            )}
            {x.outcome === 'accept' && x.approvals.length === 0 && <div className="small muted">No client approval required.</div>}
          </li>
        ))}
      </ul>
    </Card>
  );
}
