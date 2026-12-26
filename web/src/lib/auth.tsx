import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getToken, setToken } from './api';
import { clearLocalLibrary, flushHistoryPush, syncLibrary } from './library';
import type { AuthResponse, User } from './types';

const LAST_USER_KEY = 'mocchi:lastUser';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, adminPassword?: string) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function adoptSession(res: AuthResponse): Promise<User> {
  setToken(res.token);
  const last = localStorage.getItem(LAST_USER_KEY);
  if (last && last !== String(res.user.id)) clearLocalLibrary();
  localStorage.setItem(LAST_USER_KEY, String(res.user.id));
  await syncLibrary().catch(() => {});
  return res.user;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api
      .me()
      .then(async (res) => {
        const last = localStorage.getItem(LAST_USER_KEY);
        if (last && last !== String(res.user.id)) clearLocalLibrary();
        localStorage.setItem(LAST_USER_KEY, String(res.user.id));
        await syncLibrary().catch(() => {});
        if (alive) setUser(res.user);
      })
      .catch(() => {
        setToken(null);
        localStorage.removeItem(LAST_USER_KEY);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username.trim(), password);
    const u = await adoptSession(res);
    setUser(u);
  }, []);

  const register = useCallback(async (username: string, password: string, adminPassword?: string) => {
    const res = await api.register(username.trim(), password, adminPassword || undefined);
    const u = await adoptSession(res);
    setUser(u);
  }, []);

  const logout = useCallback(async () => {
    flushHistoryPush();
    await api.logout().catch(() => {});
    setToken(null);
    localStorage.removeItem(LAST_USER_KEY);
    clearLocalLibrary();
    setUser(null);
  }, []);

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    await api.changePassword(currentPassword, newPassword);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, loading, login, register, logout, changePassword }),
    [user, loading, login, register, logout, changePassword],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside AuthProvider');
  return ctx;
}
