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

type Tone = 'amber' | 'blue' | 'purple' | 'green' | 'red' | 'gray' | 'cobalt';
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
  proposed: ['Proposed, not approved', 'cobalt'],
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

/* ---------------- icons (one restrained line set) ---------------- */

const ICONS = {
  projects: 'M2.5 4.5h4l1.5 2h5.5v6.5h-11z',
  dashboard: 'M2.5 2.5h4.5v6h-4.5zM9 2.5h4.5v3.5H9zM9 8.5h4.5v5H9zM2.5 11h4.5v2.5h-4.5z',
  scope: 'M8 1.8l5 2v3.7c0 3-2.1 5.2-5 6.7-2.9-1.5-5-3.700-5-6.700V3.800zM5.800 8l1.600 1.600 2.900-3.200',
  requirements: 'M5.500 4h8M5.500 8h8M5.500 12h8M2.500 4h.01M2.500 8h.01M2.500 12h.01',
  requests: 'M2.500 9.500l1.800-6h7.400l1.800 6v3.500h-11zM2.500 9.500h3.200l.8 1.500h3l.8-1.500h3.200',
  plus: 'M8 3v10M3 8h10',
  approvals: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM5.400 8.200l1.800 1.800 3.400-3.800',
  issues: 'M3.500 14V2.500M3.500 3h8.500l-1.800 2.800 1.800 2.700h-8.500',
  report: 'M4 1.800h5.500l2.500 2.500v9.900h-8zM9.500 1.800v2.500h2.500M6 8h4M6 10.500h4',
  activity: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.800V8l2.200 1.400',
  team: 'M6 7.500a2.300 2.300 0 1 0 0-4.600 2.300 2.300 0 0 0 0 4.600zM1.800 13c.3-2.200 2-3.500 4.200-3.500s3.900 1.300 4.200 3.500M10.500 3.200a2.200 2.200 0 0 1 0 4.200M12 9.800c1.200.5 2 1.600 2.200 3.200',
  check: 'M3 8.500l3.200 3.200L13 4.500',
  x: 'M4 4l8 8M12 4l-8 8',
  menu: 'M2.500 4.500h11M2.500 8h11M2.500 11.500h11',
  info: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.300v3.700M8 5h.01',
  arrow: 'M3 8h10M9.500 4.500L13 8l-3.500 3.500',
  chevron: 'M4 6l4 4 4-4',
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect width="24" height="24" rx="6" fill="currentColor" />
      <path d="M7 9.500h7.500M7 14.500h10" stroke="#fff" strokeWidth="2" strokeLinecap="round" fill="none" />
      <circle cx="17" cy="9.500" r="1.500" fill="#fff" />
    </svg>
  );
}

/* ---------------- layout pieces ---------------- */

/** The shell provides the current project name so every page header identifies its project. */
export const ProjectNameCtx = createContext<string | null>(null);

export function PageHeader({
  title,
  recordKey,
  subtitle,
  actions,
  status,
  eyebrow,
}: {
  title: ReactNode;
  /** Record identifier shown before the title, e.g. CR-005. */
  recordKey?: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  status?: ReactNode;
  eyebrow?: ReactNode;
}) {
  const project = useContext(ProjectNameCtx);
  const brow = eyebrow ?? project;
  return (
    <div className="page-header">
      <div>
        {brow && brow !== title && <div className="eyebrow">{brow}</div>}
        <div className="page-title">
          <h1>
            {recordKey && <span className="key">{recordKey} </span>}
            {title}
          </h1>
          {status}
        </div>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      <div className="page-actions">{actions}</div>
    </div>
  );
}

/** Unboxed section: heading on a hairline. Use instead of Card when content needs no container. */
export function Section({
  title,
  count,
  actions,
  children,
  id,
  note,
  collapsible,
  defaultOpen = false,
}: {
  title: ReactNode;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
  id?: string;
  note?: ReactNode;
  /** Secondary detail: renders as a native disclosure (keyboard and screen-reader operable). */
  collapsible?: boolean;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  // A link to #id elsewhere on the page opens the section it points at.
  useEffect(() => {
    if (!collapsible || !id) return;
    const sync = () => window.location.hash === `#${id}` && setOpen(true);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [collapsible, id]);

  const heading = (
    <h2>
      {title}
      {count !== undefined && <span className="count">{count}</span>}
    </h2>
  );
  if (collapsible)
    return (
      <details className="section section-collapsible" id={id} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="section-head">
          {heading}
          {note && <span className="muted small">{note}</span>}
          <Icon name="chevron" />
        </summary>
        {actions && <div className="section-actions card-actions">{actions}</div>}
        {children}
      </details>
    );
  return (
    <section className="section" id={id}>
      <header className="section-head">
        {heading}
        {note && <span className="muted small">{note}</span>}
        {actions && <div className="card-actions">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

export function Card({ title, actions, children, className = '', note, id }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; note?: ReactNode; id?: string }) {
  return (
    <section className={`card ${className}`} id={id}>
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
            <Icon name="check" />
            <span>{m.text}</span>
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
