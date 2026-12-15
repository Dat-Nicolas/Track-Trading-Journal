'use client';

import * as React from 'react';
import { api, authToken, type AuthUserDto } from '@/lib/api';

interface AuthContextValue {
  user: AuthUserDto | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUserDto>;
  register: (params: { name: string; email: string; password: string }) => Promise<AuthUserDto>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  rotateWebhookKey: () => Promise<AuthUserDto>;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<AuthUserDto | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refreshUser = React.useCallback(async () => {
    try {
      const me = await api.authMe();
      setUser(me);
    } catch {
      authToken.clear();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash.includes('oauthToken=')) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const oauthToken = hashParams.get('oauthToken');
      if (oauthToken) {
        authToken.set(oauthToken);
      }
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    void refreshUser();
  }, [refreshUser]);

  const login = React.useCallback(async (email: string, password: string) => {
    const res = await api.authLogin({ email, password });
    authToken.set(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = React.useCallback(
    async (params: { name: string; email: string; password: string }) => {
      const res = await api.authRegister(params);
      authToken.set(res.token);
      setUser(res.user);
      return res.user;
    },
    [],
  );

  const logout = React.useCallback(async () => {
    try {
      await api.authLogout();
    } catch {
      // ignore network error on logout
    } finally {
      authToken.clear();
      setUser(null);
    }
  }, []);

  const rotateWebhookKey = React.useCallback(async () => {
    const updated = await api.authRotateWebhookKey();
    setUser(updated);
    return updated;
  }, []);

  const value = React.useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      login,
      register,
      logout,
      refreshUser,
      rotateWebhookKey,
    }),
    [user, loading, login, register, logout, refreshUser, rotateWebhookKey],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
