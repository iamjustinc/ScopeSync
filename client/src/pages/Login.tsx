import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Field, ROLE_LABEL, useDocumentTitle } from '../ui';

interface DemoAccount {
  email: string;
  name: string;
  title: string;
  org: string;
  roles: string | null;
}

export function LoginPage() {
  useDocumentTitle('Sign in');
  const { user, login, demoMode } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation() as { state?: { from?: string } };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);
  const [demo, setDemo] = useState<{ accounts: DemoAccount[]; password: string | null } | null>(null);
  const [showDemo, setShowDemo] = useState(false);

  useEffect(() => {
    if (demoMode) api('/auth/demo-accounts').then(setDemo).catch(() => setDemo(null));
  }, [demoMode]);

  if (user) return <Navigate to={loc.state?.from ?? '/projects'} replace />;

  async function signIn(e?: FormEvent, creds?: { email: string; password: string }) {
    e?.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(creds?.email ?? email, creds?.password ?? password);
      navigate(loc.state?.from ?? '/projects', { replace: true });
    } catch (err) {
      setError(err as ApiError);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="login">
      <div className="login-intro">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" /> ScopeSync
        </div>
        <h1>
          Keep every project
          <br />
          change agreed
          <br />
          and on record.
        </h1>
        <p>ScopeSync keeps the approved scope, client requests, impact assessments, decisions, and approvals for each implementation project in one place.</p>
        <ul>
          <li>Record approved requirements and deliverables</li>
          <li>Review client requests and their scope and timeline impact</li>
          <li>Collect client approvals before scope changes</li>
          <li>Track requirement versions, issues, and work progress</li>
        </ul>
      </div>
      <div className="login-form">
        <form onSubmit={signIn} noValidate>
          <h2>Sign in to ScopeSync</h2>
          <p className="muted">Use your work email and password.</p>
          {error && (
            <div className="banner banner-error" role="alert">
              {error.message}
            </div>
          )}
          <Field label="Email" required error={error?.fields?.email}>
            {(p) => <input {...p} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" />}
          </Field>
          <Field label="Password" required error={error?.fields?.password}>
            {(p) => <input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <button className="btn btn-primary btn-block" disabled={pending}>
            {pending ? 'Signing in…' : 'Sign In'}
          </button>
          {demoMode && demo && demo.accounts.length > 0 && (
            <>
              <div className="or">or</div>
              <button type="button" className="btn btn-block" aria-expanded={showDemo} onClick={() => setShowDemo((s) => !s)}>
                Continue with demo access
              </button>
              {showDemo && (
                <div className="demo-accounts">
                  <p className="small muted">
                    Demo access signs in to a fictional sample account (Acme CRM Implementation) using the shared demo password
                    {demo.password ? <> <code>{demo.password}</code></> : null}. It is a normal sign-in: each account sees only its own projects and
                    permissions.
                  </p>
                  <ul>
                    {demo.accounts.map((a) => (
                      <li key={a.email}>
                        <button
                          type="button"
                          className="demo-account"
                          disabled={pending || !demo.password}
                          onClick={() => {
                            setEmail(a.email);
                            setPassword(demo.password!);
                            void signIn(undefined, { email: a.email, password: demo.password! });
                          }}
                        >
                          <strong>{a.name}</strong>
                          <span>
                            {a.title}, {a.org}
                          </span>
                          <span className="muted small">{(a.roles ?? '').split(',').filter(Boolean).map((r) => ROLE_LABEL[r]).join(' · ') || 'No projects'}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </form>
      </div>
    </div>
  );
}
