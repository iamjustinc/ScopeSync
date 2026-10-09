import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ApiError } from './api';

/* ---------------- formatting ---------------- */

const DATE_FMT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const DATETIME_FMT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});

/** Dates are shown in UTC so every viewer and the report cutoff agree on the calendar day. */
export function fmtDate(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T00:00:00Z') : new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : DATE_FMT.format(d);
}
export function fmtDateTime(v: string | Date | null | undefined): string {
  if (!v) return '—';
  return `${DATETIME_FMT.format(new Date(v))} UTC`;
}
export const todayIso = () => new Date().toISOString().slice(0, 10);
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

/* ---------------- status pills ---------------- */

type Tone = 'amber' | 'blue' | 'purple' | 'green' | 'red' | 'gray';
const STATUS: Record<string, [string, Tone]> = {
  // requests
  pending: ['Pending', 'amber'],
  clarification_requested: ['Clarification Requested', 'blue'],
  awaiting_client_approval: ['Awaiting Client Approval', 'purple'],
  approved: ['Approved', 'green'],
  rejected: ['Rejected', 'red'],
  // projects
  planning: ['Planning', 'gray'],
  active: ['Active', 'green'],
  on_hold: ['On Hold', 'amber'],
  completed: ['Completed', 'gray'],
  // requirements (display overlays)
  change_pending: ['Change Pending', 'amber'],
  issue_open: ['Issue Open', 'red'],
  retired: ['Retired', 'gray'],
  current: ['Current approved', 'green'],
  superseded: ['Superseded', 'gray'],
  proposed: ['Proposed, not approved', 'amber'],
  // issues
  open: ['Open', 'amber'],
  in_discussion: ['In Discussion', 'blue'],
  resolved: ['Resolved', 'green'],
  // tasks
  not_started: ['Not Started', 'gray'],
  in_progress: ['In Progress', 'blue'],
  blocked: ['Blocked', 'red'],
  done: ['Done', 'green'],
  // risks
  mitigating: ['Mitigating', 'blue'],
  high: ['High', 'red'],
  medium: ['Medium', 'amber'],
  low: ['Low', 'gray'],
  // approvals / cycles
  approved_response: ['Approved', 'green'],
  declined: ['Declined', 'red'],
  void: ['Voided', 'gray'],
  awaiting: ['Awaiting', 'purple'],
  applied: ['Applied', 'green'],
  invalidated: ['Invalidated', 'gray'],
  stale: ['Stale', 'gray'],
};

export function statusLabel(s: string) {
  return STATUS[s]?.[0] ?? s;
}

export function Pill({ status, label, tone }: { status?: string; label?: string; tone?: Tone }) {
  const [l, t] = status ? (STATUS[status] ?? [status, 'gray']) : [label ?? '', tone ?? 'gray'];
  return (
    <span className={`pill pill-${tone ?? t}`}>
      <span className="dot" aria-hidden="true" />
      {label ?? l}
    </span>
  );
}

export const REQUEST_STATUS_OPTIONS = ['pending', 'clarification_requested', 'awaiting_client_approval', 'approved', 'rejected'];
export const ROLE_LABEL: Record<string, string> = {
  manager: 'Project Manager',
  specialist: 'Implementation Specialist',
  client: 'Client Stakeholder',
  account_manager: 'Account Manager',
};

/* ---------------- layout pieces ---------------- */

export function PageHeader({ title, subtitle, actions, status }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; status?: ReactNode }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      <div className="page-actions">
        {status}
        {actions}
      </div>
    </div>
  );
}

export function Card({ title, actions, children, className = '', note }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; note?: ReactNode }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions || note) && (
        <header className="card-header">
          {title && <h2>{title}</h2>}
          {note && <span className="muted small">{note}</span>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      <div className="card-body">{children}</div>
    </section>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <span className="spinner" aria-hidden="true" /> {label}
    </div>
  );
}

export function ErrorBanner({ error, onRetry }: { error: ApiError | Error | null | undefined; onRetry?: () => void }) {
  if (!error) return null;
  return (
    <div className="banner banner-error" role="alert">
      <span>{error.message}</span>
      {onRetry && (
        <button className="btn btn-small" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

/** Standard loading/error gate for pages. */
export function Gate<T>({ state, children }: { state: { data: T | null; error: ApiError | null; loading: boolean; reload: () => void }; children: (d: T) => ReactNode }) {
  if (state.error && !state.data)
    return state.error.status === 404 ? (
      <Empty>
        <h2>Not found</h2>
        <p>This record does not exist or you do not have access to it.</p>
      </Empty>
    ) : (
      <ErrorBanner error={state.error} onRetry={state.reload} />
    );
  if (!state.data) return <Loading />;
  return <>{children(state.data)}</>;
}

/* ---------------- forms ---------------- */

export function Field({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: ReactNode;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-err` : hint ? `${id}-hint` : undefined;
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
      </label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {error ? (
        <p className="field-error" id={`${id}-err`}>
          {error}
        </p>
      ) : hint ? (
        <p className="hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormError({ error }: { error: ApiError | null }) {
  if (!error) return null;
  const n = Object.keys(error.fields ?? {}).length;
  return (
    <div className="banner banner-error" role="alert">
      {error.message}
      {n > 1 && <span className="muted"> ({n} fields)</span>}
    </div>
  );
}

/* ---------------- toasts (shown only after a confirmed save) ---------------- */

const ToastCtx = createContext<(msg: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msgs, setMsgs] = useState<Array<{ id: number; text: string }>>([]);
  const push = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setMsgs((m) => [...m, { id, text }]);
    setTimeout(() => setMsgs((m) => m.filter((x) => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {msgs.map((m) => (
          <div key={m.id} className="toast">
            {m.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- misc ---------------- */

export function KeyLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link className="key-link" to={to}>
      {children}
    </Link>
  );
}

export function Message({ m }: { m: { authorName: string; authorRole?: string; createdAt: string; body: string; kind?: string } }) {
  return (
    <div className={`message ${m.authorRole === 'client' ? 'message-client' : ''}`}>
      <div className="message-meta">
        <strong>{m.authorName}</strong> · {fmtDate(m.createdAt)}
        {m.kind === 'question' && <span className="tag">Clarification question</span>}
        {m.kind === 'response' && <span className="tag">Client answer</span>}
      </div>
      <p>{m.body}</p>
    </div>
  );
}

/**
 * Word-level diff for proposed requirement text: highlights words inserted relative to
 * the approved version and strikes removed ones.
 */
export function TextDiff({ before, after }: { before: string; after: string }) {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  const n = a.length;
  const m = b.length;
  if (n * m > 400000) return <>{after}</>;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: ReactNode[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push(b[j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      if (a[i].trim()) out.push(<del key={`d${i}`}>{a[i]}</del>);
      i++;
    } else {
      out.push(b[j].trim() ? <ins key={`i${j}`}>{b[j]}</ins> : b[j]);
      j++;
    }
  }
  while (i < n) {
    if (a[i].trim()) out.push(<del key={`d${i}`}>{a[i]}</del>);
    i++;
  }
  while (j < m) {
    out.push(b[j].trim() ? <ins key={`i${j}`}>{b[j]}</ins> : b[j]);
    j++;
  }
  return <>{out}</>;
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ScopeSync` : 'ScopeSync';
  }, [title]);
}

export function Confirm({ text, onConfirm, children, className = 'btn', disabled }: { text: string; onConfirm: () => void; children: ReactNode; className?: string; disabled?: boolean }) {
  return (
    <button type="button" className={className} disabled={disabled} onClick={() => window.confirm(text) && onConfirm()}>
      {children}
    </button>
  );
}
