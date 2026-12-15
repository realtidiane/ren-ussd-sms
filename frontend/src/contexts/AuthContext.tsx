import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, post, setUnauthorizedHandler, TOKEN_KEY } from '../services/api';
import type { User } from '../services/types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (perm: string) => boolean;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const clear = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(clear);
    if (!localStorage.getItem(TOKEN_KEY)) { setLoading(false); return; }
    get<User>('/auth/me').then(setUser).catch(clear).finally(() => setLoading(false));
  }, [clear]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await post<{ accessToken: string; user: User }>('/auth/login', { email, password });
    localStorage.setItem(TOKEN_KEY, r.accessToken);
    setUser(r.user);
  }, []);

  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } catch { /* session déjà expirée */ }
    clear();
  }, [clear]);

  const can = useCallback((perm: string) => !!user && (user.permissions.includes('*') || user.permissions.includes(perm)), [user]);
  const value = useMemo(() => ({ user, loading, login, logout, can }), [user, loading, login, logout, can]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth hors AuthProvider');
  return c;
}
