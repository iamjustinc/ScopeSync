import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi } from '../hooks';
import { useBreadcrumbs, useProject } from '../layout';
import { ErrorBanner, Field, fmtDate, fmtDateTime, Loading, Pill, todayIso, useDocumentTitle } from '../ui';

const LEGEND: Array<[string, string]> = [
  ['pending', 'Submitted and awaiting assessment or decision.'],
  ['clarification_requested', 'The project manager is waiting for more information from the client.'],
  ['awaiting_client_approval', 'Accepted by the project manager. Required client approvals are outstanding, so approved scope is unchanged.'],
  ['approved', 'All required approvals are complete and the approved scope has been updated.'],
  ['rejected', 'Not accepted (by the manager or a required client approver). Approved scope is unchanged.'],
];

function monthBounds() {
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
  return { from: first.toISOString().slice(0, 10), to: last.toISOString().slice(0, 10) };
}

export function ReportPage() {
  const ctx = useProject();
  useDocumentTitle('Scope Change Report');
  useBreadcrumbs([['Projects', '/projects'], [ctx.project.name, `${ctx.base}/dashboard`], ['Report']]);
  const [sp, setSp] = useSearchParams();
  const def = monthBounds();
  const from = sp.get('from') ?? def.from;
  const to = sp.get('to') ?? def.to;
  const asOf = sp.get('asOf') ?? '';
  const [f, setF] = useState({ from, to, asOf });
  const state = useApi<any>(`${ctx.api}/report?${new URLSearchParams({ from, to, asOf })}`);

  function generate(e: FormEvent) {
    e.preventDefault();
    setSp(Object.fromEntries(Object.entries(f).filter(([, v]) => v)), { replace: true });
  }

  return (
    <div className="report-page">
      <form className="report-controls no-print" onSubmit={generate}>
        <Field label="Submitted from">{(p) => <input {...p} type="date" value={f.from} onChange={(e) => setF((x) => ({ ...x, from: e.target.value }))} />}</Field>
        <Field label="Submitted to">{(p) => <input {...p} type="date" value={f.to} onChange={(e) => setF((x) => ({ ...x, to: e.target.value }))} />}</Field>
        <Field label="Status as of" hint="End of day, UTC. Blank = now.">{(p) => <input {...p} type="date" max={todayIso()} value={f.asOf} onChange={(e) => setF((x) => ({ ...x, asOf: e.target.value }))} />}</Field>
        <button className="btn btn-primary">Generate</button>
        <button type="button" className="btn" onClick={() => window.print()} disabled={!state.data}>Print / Save as PDF</button>
      </form>
      <ErrorBanner error={state.error} />
      {state.loading && !state.data ? <Loading label="Building report…" /> : state.data && <ReportDoc r={state.data} />}
    </div>
  );
}

function ReportDoc({ r }: { r: any }) {
  const h = r.header;
  const period = `${fmtDate(h.period.from)} – ${fmtDate(h.period.to)}`;
  const runningHeader = (
    <div className="report-running">
      <strong>ScopeSync — Detailed Scope Change Request Report</strong>
      <span>
        Project: {h.project} · Project ID: {h.projectCode} · Reporting period: {period} · Status as of: {fmtDate(h.statusAsOf)}
      </span>
    </div>
  );
  return (
    <article className="report">
      <style>{`@page { @bottom-center { content: "ScopeSync — Detailed Scope Change Request Report · ${h.projectCode}"; } }`}</style>
      <header className="report-header">
        <div className="spread">
          <div>
            <h1>ScopeSync — Detailed Scope Change Request Report</h1>
            <p className="muted">Review of each client change request: its effect on approved requirements, assessment, decision, approval status, and resulting scope change.</p>
          </div>
        </div>
        <dl className="report-meta">
          <div><dt>Project</dt><dd>{h.project}</dd></div>
          <div><dt>Project ID</dt><dd>{h.projectCode}</dd></div>
          <div><dt>Client organization</dt><dd>{h.clientOrganization}</dd></div>
          <div><dt>Prepared by</dt><dd>{h.preparedBy}</dd></div>
          <div><dt>Reporting period</dt><dd>{period}</dd></div>
          <div><dt>Status as of</dt><dd>{fmtDate(h.statusAsOf)}{h.historical ? ' (end of day UTC, reconstructed from record history)' : ' (current)'}</dd></div>
          <div><dt>Generated on</dt><dd>{fmtDateTime(h.generatedOn)}</dd></div>
          <div><dt>Included records</dt><dd>Requests submitted during the reporting period ({h.includedRecords})</dd></div>
        </dl>
      </header>

      <section>
        <h2>Request register, grouped by current status</h2>
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Request register">
        <table className="table report-table">
          <thead>
            <tr><th>Request ID</th><th>Submission date</th><th>Requested change</th><th>Submitted by</th><th>Related requirement ID</th><th>Current status</th><th>Recorded decision</th><th>Client approval status</th></tr>
          </thead>
          {r.groups.map((g: any) => (
            <tbody key={g.status}>
              <tr className="group-row"><th colSpan={8}>{g.label} ({g.requests.length})</th></tr>
              {g.requests.map((x: any) => (
                <tr key={x.key}>
                  <td><strong>{x.key}</strong></td>
                  <td className="nowrap">{fmtDate(x.submittedAt)}</td>
                  <td>{x.title}</td>
                  <td>{x.submittedBy}</td>
                  <td>{x.relatedRequirements.map((q: any) => q.key).join(', ') || (x.isNewScope ? 'New scope' : '—')}</td>
                  <td><Pill status={x.status} /></td>
                  <td>
                    {x.decision ? <>{x.decision.label}, {fmtDate(x.decision.decidedAt)}</> : <>No decision recorded{!x.assessment && <div className="small muted">Not yet assessed</div>}</>}
                    {x.status === 'awaiting_client_approval' && <div className="warn-text">Approved scope not yet changed</div>}
                  </td>
                  <td>{x.approvalStatus}</td>
                </tr>
              ))}
              {!g.requests.length && <tr><td colSpan={8} className="muted">None</td></tr>}
            </tbody>
          ))}
        </table>
        </div>
        <div className="report-totals">
          <table className="table">
            <thead><tr><th>Current status</th><th className="right">Requests</th></tr></thead>
            <tbody>
              {r.totals.map((t: any) => <tr key={t.status}><td>{t.label}</td><td className="right">{t.count}</td></tr>)}
              <tr className="total-row"><th>Total requests in this report</th><th className="right">{r.totals.reduce((s: number, t: any) => s + t.count, 0)}</th></tr>
            </tbody>
          </table>
          <div>
            <h3>Status legend</h3>
            <dl className="legend">
              {LEGEND.map(([s, text]) => (<div key={s}><dt><Pill status={s} /></dt><dd>{text}</dd></div>))}
            </dl>
          </div>
        </div>
      </section>

      <section className="page-break">
        {runningHeader}
        <h2>Request details: changes accepted by the project manager ({r.accepted.length})</h2>
        {r.accepted.length ? r.accepted.map((x: any) => <RequestBlock key={x.key} x={x} accepted />) : <p className="muted">None in this period.</p>}
      </section>

      <section className="page-break">
        {runningHeader}
        <h2>Request details: requests with no accepted change ({r.notAccepted.length})</h2>
        {r.notAccepted.length ? r.notAccepted.map((x: any) => <RequestBlock key={x.key} x={x} />) : <p className="muted">None in this period.</p>}
      </section>
      <footer className="report-footer no-screen-hide">
        Pending proposals are excluded from approved scope. Estimated timeline impacts are not automatically cumulative. Internal team notes are never included in this report.
      </footer>
    </article>
  );
}

function RequestBlock({ x, accepted }: { x: any; accepted?: boolean }) {
  const a = x.assessment;
  const sc = x.scopeChange;
  const related = x.relatedRequirements;
  return (
    <div className="report-request">
      <div className="report-request-head">
        <strong>{x.key} · {x.title}</strong>
        <span>Submitted {fmtDate(x.submittedAt)} by {x.submittedBy} <Pill status={x.status} /></span>
      </div>
      {accepted && (
        <ol className="chain" aria-label="Traceability">
          <li><small>Request</small>{x.key}, {fmtDate(x.submittedAt)}</li>
          <li><small>Assessment</small>{a ? `${a.assessedBy}, ${fmtDate(a.assessedAt)}` : 'Not assessed'}</li>
          <li><small>Decision</small>{x.decision ? `${x.decision.label}, ${fmtDate(x.decision.decidedAt)}` : '—'}</li>
          <li><small>Client approvals</small>{x.approvalStatus}</li>
          <li><small>Scope change</small>{sc ? `${sc.key}, ${fmtDate(sc.effectiveAt)}` : 'None yet'}</li>
          <li><small>Requirement version</small>{sc?.versions?.length ? sc.versions.map((v: any) => `${v.requirementKey} ${v.from ?? ''}${v.from ? ' to ' : 'added '}${v.to}`).join('; ') : 'Unchanged'}</li>
        </ol>
      )}
      <div className="report-cols">
        <div>
          <h4>Business reason</h4>
          <p>{x.reason}</p>
          <h4>Related approved requirement</h4>
          <p>{related.length ? related.map((q: any) => `${q.key} ${q.title}. Approved version as of report: ${q.versionAsOf}.`).join(' ') : x.isNewScope ? 'New scope; no existing requirement.' : '—'}</p>
          {accepted && x.proposal.length > 0 && (
            <>
              <h4>Original scope</h4>
              {x.proposal.some((p: any) => p.before)
                ? x.proposal.filter((p: any) => p.before).map((p: any, i: number) => <p key={i}>{p.requirementKey} {p.beforeVersion}: {p.before}</p>)
                : <p>No existing requirement text is changed.</p>}
              <h4>Proposed change</h4>
              {x.proposal.map((p: any, i: number) => <p key={i}>{p.proposed ? <>{p.requirementKey && `${p.requirementKey}: `}{p.proposed}</> : p.changeSummary}</p>)}
            </>
          )}
        </div>
        <div>
          <h4>Scope impact</h4>
          <p>{a ? a.scopeImpact : 'Not yet assessed'}</p>
          <h4>Timeline impact</h4>
          <p>
            {a ? (
              <>
                <span className={`tag tag-${a.timelineBasis}`}>{a.timelineBasis === 'confirmed' ? 'Confirmed' : a.timelineBasis === 'none' ? 'No impact' : 'Estimate'}</span> {a.timelineImpact}
                {x.status === 'rejected' && ' Not applied, because the request was rejected.'}
              </>
            ) : (
              'Not yet assessed'
            )}
          </p>
          <h4>Effort</h4>
          <p>{a ? (a.effortHours === null ? 'Unknown (not estimated)' : `${a.effortHours} hours`) : 'Not yet assessed'}</p>
          <h4>Assessment author and date</h4>
          <p>{a ? `${a.assessedBy}, ${fmtDate(a.assessedAt)}` : 'Not yet assessed'}</p>
        </div>
        <div>
          <h4>Decision</h4>
          <p>{x.decision ? <><strong>{x.decision.label}</strong> · {fmtDate(x.decision.decidedAt)}. Reason: {x.decision.reason}</> : 'No decision recorded'}</p>
          <h4>Required client approvals</h4>
          <p>
            {x.approvalStatus}
            {x.approvals.map((ap: any) => (
              <span key={ap.name} className="block">
                {ap.name}, {ap.title}: {ap.response === 'pending' ? 'No response yet' : `${ap.response === 'approved' ? 'Approved' : 'Declined'} ${fmtDate(ap.respondedAt)}`}
              </span>
            ))}
          </p>
          <h4>Resulting scope change</h4>
          <p>
            {sc ? (
              <>{sc.key}: {sc.versions.map((v: any) => `${v.requirementKey} ${v.from ? `updated from ${v.from} to ${v.to}` : `added at ${v.to}`}`).join('; ') || 'deliverables updated'} on {fmtDate(sc.effectiveAt)}.</>
            ) : x.status === 'awaiting_client_approval' ? (
              <span className="warn-text">None yet. Approved scope remains unchanged.</span>
            ) : (
              'None. Approved scope is unchanged.'
            )}
          </p>
          <h4>Outstanding action</h4>
          <p>
            {x.outstanding.action}
            <span className="block muted">Responsible: {x.outstanding.owner}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
