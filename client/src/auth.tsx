import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, post } from './api';

export interface User {
  id: number;
  email: string;
  name: string;
  title: string | null;
  orgRole: 'provider_manager' | 'provider_staff' | 'client';
  organizationName: string;
  organizationKind: 'provider' | 'client';
}

interface AuthState {
  user: User | null;
  demoMode: boolean;
  ready: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthCtx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api<{ user: User | null; demoMode: boolean }>('/auth/me')
      .then((r) => {
        setUser(r.user);
        setDemoMode(r.demoMode);
      })
      .catch(() => setUser(null))
      .finally(() => setReady(true));
    const onUnauth = () => setUser(null);
    window.addEventListener('scopesync:unauthenticated', onUnauth);
    return () => window.removeEventListener('scopesync:unauthenticated', onUnauth);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const r = await post<{ user: User }>('/auth/login', { email, password });
    setUser(r.user);
  }, []);
  const logout = useCallback(async () => {
    await post('/auth/logout');
    setUser(null);
  }, []);

  return <AuthCtx.Provider value={{ user, demoMode, ready, login, logout }}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
