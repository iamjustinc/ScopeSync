import { useEffect, useState } from 'react';
import { api } from './api';
import { useAuth } from './auth';
import { ROLE_LABEL } from './ui';

interface DemoAccount {
  email: string;
  name: string;
  roles: string | null;
}

/**
 * Demo-only "View as" control. Picking a person performs a real sign-in as that fictional
 * demo account (server-side session, normal password check), so every screen and every
 * permission is exactly what that person gets. It appears only when the server runs with
 * DEMO_MODE=true and is not a role switcher: no identity changes without a sign-in.
 */
export function DemoSwitcher({ projectCode }: { projectCode?: string }) {
  const { user, demoMode, login } = useAuth();
  const [demo, setDemo] = useState<{ accounts: DemoAccount[]; password: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (demoMode) api('/auth/demo-accounts').then(setDemo).catch(() => setDemo(null));
  }, [demoMode]);

  if (!demoMode || !demo?.password || !demo.accounts.length || !user) return null;
  // People who are on this project first, so the useful choices are at the top.
  const accounts = [...demo.accounts].sort((a, b) => Number(!a.roles) - Number(!b.roles));

  async function switchTo(email: string) {
    if (email === user!.email) return;
    setBusy(true);
    setError('');
    try {
      await login(email, demo!.password!);
      // Land where the new person can actually work: this project if they are on it.
      let target = '/projects';
      if (projectCode) {
        const { projects } = await api<{ projects: Array<{ code: string }> }>('/projects');
        if (projects.some((p) => p.code === projectCode)) target = `/p/${projectCode}/dashboard`;
      }
      window.location.assign(target); // full reload: no data from the previous person stays on screen
    } catch {
      setError('Could not switch. Sign in on the login page instead.');
      setBusy(false);
    }
  }

  return (
    <div className="view-as" title="Demo only: signs in as the selected fictional account">
      <span aria-hidden="true">View as</span>
      <select aria-label="View as" value={user.email} disabled={busy} onChange={(e) => switchTo(e.target.value)} aria-describedby={error ? 'view-as-error' : undefined}>
        {accounts.map((a) => {
          const roles = [...new Set((a.roles ?? '').split(',').filter(Boolean))].map((r) => ROLE_LABEL[r]).join(', ');
          return (
            <option key={a.email} value={a.email}>
              {a.name}
              {roles ? ` (${roles})` : ''}
            </option>
          );
        })}
      </select>
      {error && <span id="view-as-error" role="alert" className="field-error">{error}</span>}
    </div>
  );
}
